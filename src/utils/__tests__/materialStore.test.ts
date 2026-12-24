/**
 * The panels' tests cover the shape the app writes itself. These cover the
 * older shape without the dexpi prefix, Cases, and entries shared by states.
 */
import { describe, it, expect } from 'vitest';
import { createModeler } from '../../test/createModeler';
import {
  addMaterialState, materialEntries, isMaterialState, readScalars, removeMaterialState, updateMaterialState,
} from '../materialStore';

/* eslint-disable @typescript-eslint/no-explicit-any */
const open = async (content: string) => {
  const modeler = await createModeler(`<?xml version="1.0" encoding="UTF-8"?>
    <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
      xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:dexpi="http://dexpi.org/schema/bpmn-extension" id="D" targetNamespace="t">
    <bpmn:process id="P"><bpmn:dataObjectReference id="R" dataObjectRef="O"><bpmn:extensionElements>${content}</bpmn:extensionElements></bpmn:dataObjectReference>
      <bpmn:dataObject id="O"/></bpmn:process>
    <bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">
      <bpmndi:BPMNShape id="RS" bpmnElement="R"><dc:Bounds x="100" y="100" width="36" height="50"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
    </bpmn:definitions>`);
  const elements = modeler.get('elementRegistry').getAll();
  const extension = modeler.get('elementRegistry').get('R').businessObject.extensionElements;
  const saved = async () => {
    const { xml } = await modeler.saveXML();
    return xml.match(/<bpmn:extensionElements>([\s\S]*)<\/bpmn:extensionElements>/)![1];
  };
  return { moddle: modeler.get('moddle'), elements, extension, saved };
};
const state = (uid: string, more: object = {}): any => ({ uid, identifier: '1', label: 'New', description: '', ...more });
const states = (extension: any) => materialEntries(extension.values).filter(isMaterialState).map(s => s.uid);

describe('materialStore', () => {
  it('edits a state in a file without the dexpi prefix, and the edit survives saving', async () => {
    const { moddle, elements, saved } = await open(
      '<Case><CaseName>Base</CaseName><MaterialState uid="a"><Identifier>1</Identifier><Label>Old</Label><Flow><MoleFlow/></Flow></MaterialState></Case>');
    updateMaterialState(moddle, elements, state('a', { flow: { scalars: [{ property: 'MassFlow', value: '2' }] } }));
    const reopened = await open(await saved());
    const entries = materialEntries(reopened.extension.values);
    expect(await reopened.saved()).toContain('New');
    expect(await reopened.saved()).not.toContain('Old');
    expect(await reopened.saved()).toContain('<Flow><MoleFlow');
    const stateType = entries.find(e => /MaterialStateType$/i.test(e.$type));
    expect(readScalars(stateType)).toEqual([expect.objectContaining({ property: 'MassFlow', value: '2' })]);
  });

  it('keeps what the form does not show when a value changes', async () => {
    const { moddle, elements, saved } = await open(`
      <dexpi:MaterialState uid="a"><dexpi:data property="Label">New</dexpi:data><dexpi:references property="State" uidRef="t"/></dexpi:MaterialState>
      <dexpi:MaterialStateType uid="t"><dexpi:components property="MassFlow"><dexpi:object type="Core/QualifiedValue">
        <dexpi:data property="Provenance">Observed</dexpi:data><dexpi:data property="Value">1</dexpi:data></dexpi:object></dexpi:components></dexpi:MaterialStateType>`);
    updateMaterialState(moddle, elements, state('a', { flow: { scalars: [{ property: 'MassFlow', value: '2' }] } }));
    expect(await saved()).toContain('property="Provenance">Observed<');
    expect(await saved()).toContain('property="Value">2<');
    updateMaterialState(moddle, elements, state('a', { flow: { scalars: [] } }));
    expect(await saved()).not.toContain('MassFlow');
  });

  it('adds to the last case', async () => {
    const { moddle, extension, saved } = await open(
      '<dexpi:Case><dexpi:CaseName>A</dexpi:CaseName></dexpi:Case><dexpi:Case><dexpi:CaseName>B</dexpi:CaseName></dexpi:Case>');
    addMaterialState(moddle, extension, state('a'));
    expect((await saved()).replace(/\s+/g, ' ')).toMatch(/caseName>B<\/dexpi:caseName> ?<dexpi:materialState uid="a"/);
  });

  it('keeps a state type that another state still uses', async () => {
    const one = (uid: string) => `<dexpi:MaterialState uid="${uid}"><dexpi:references property="State" uidRef="t"/></dexpi:MaterialState>`;
    const { elements, extension } = await open(`${one('a')}${one('b')}<dexpi:MaterialStateType uid="t"/>`);
    removeMaterialState(elements, 'a');
    expect(states(extension)).toEqual(['b']);
    expect(extension.values).toHaveLength(2);
    removeMaterialState(elements, 'b');
    expect(extension.values).toHaveLength(0);
    expect(removeMaterialState(elements, 'b')).toBeUndefined();
  });
});
