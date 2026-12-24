import { describe, it, expect } from 'vitest';
import { isAmbiguousDecimal, parseDecimal } from '../parseDecimal';
import { BpmnToDexpiTransformer } from '../BpmnToDexpiTransformer';

describe('parseDecimal', () => {
  it.each([
    ['14.5', 14.5], ['14,5', 14.5], [' 14,5 ', 14.5], ['-0,25', -0.25], ['\u22123', -3],
    ['1,5e3', 1500], ['2E-3', 0.002], [',5', 0.5], ['.5', 0.5], ['7.', 7], ['007', 7],
    ['1.476,0', 1476], ['1,476.0', 1476], ['1.234.567', 1234567], ['1,234,567.5', 1234567.5],
    ['1 476,5', 1476.5], ['1\u00a0476', 1476], ['1,234', 1.234], ['1.234', 1.234],
  ])('reads %j as %d', (text, expected) => {
    expect(parseDecimal(text)).toBe(expected);
  });

  it.each(['', '10-20', '14.5 bar', '14,5,3', '1.47,60.0', '<0.01', 'n/a', '1 2'])(
    'does not cut %j down to a number', (text) => {
      expect(parseDecimal(text)).toBeNaN();
    });

  it('marks only a lone comma before three digits as ambiguous', () => {
    expect(['1,234', '-12,500', '14,5', '0,125', '1.234', '1,234.5'].map(isAmbiguousDecimal))
      .toEqual([true, true, false, false, false, false]);
  });
});

describe('BpmnToDexpiTransformer: typed numbers', () => {
  const exportMassFlow = async (value: string) => {
    const transformer = new BpmnToDexpiTransformer();
    const xml = await transformer.transform(`<?xml version="1.0"?>
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:dexpi="http://dexpi.org/schema/bpmn-extension">
      <bpmn:process id="P">
        <bpmn:task id="A"><bpmn:extensionElements><dexpi:element dexpiType="ReactingChemicals" uid="uA">
          <dexpi:port portId="A_MO1" name="MO1" portType="MaterialPort" direction="Outlet"/></dexpi:element></bpmn:extensionElements></bpmn:task>
        <bpmn:task id="B"><bpmn:extensionElements><dexpi:element dexpiType="Mixing" uid="uB">
          <dexpi:port portId="B_MI1" name="MI1" portType="MaterialPort" direction="Inlet"/></dexpi:element></bpmn:extensionElements></bpmn:task>
        <bpmn:sequenceFlow id="S" sourceRef="A" targetRef="B"><bpmn:extensionElements>
          <dexpi:stream streamType="MaterialFlow" sourcePortId="A_MO1" targetPortId="B_MI1">
            <dexpi:components property="MassFlow"><dexpi:object type="Core/QualifiedValue"><dexpi:data property="Value">${value}</dexpi:data></dexpi:object></dexpi:components>
          </dexpi:stream></bpmn:extensionElements></bpmn:sequenceFlow>
      </bpmn:process></bpmn:definitions>`);
    const carrier = xml.slice(xml.indexOf('property="MassFlow"'));
    return { carrier: carrier.slice(0, carrier.indexOf('</Components>')), warnings: transformer.logger.warnings.join('\n') };
  };

  it('exports a decimal comma as the number that was typed', async () => {
    const { carrier } = await exportMassFlow('14,5');
    expect(carrier).toMatch(/<Double>14\.5<\/Double>/);
  });

  it('keeps a range as text and says so', async () => {
    const { carrier, warnings } = await exportMassFlow('10-20');
    expect(carrier).not.toContain('<Double>');
    expect(carrier).toContain('10-20');
    expect(warnings).toContain('"10-20" is not a single number');
  });

  it('says how it read a comma that could separate thousands', async () => {
    const { warnings } = await exportMassFlow('1,234');
    expect(warnings).toContain('"1,234" is read as 1.234');
  });
});
