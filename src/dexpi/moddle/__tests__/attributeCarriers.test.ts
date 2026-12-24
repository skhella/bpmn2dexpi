/**
 * The way of a "Required in generated Profile" tick: written into the BPMN
 * file, read back by the panel, and taken into the generated Profile, for
 * plain values and measurements, with and without a value.
 */

import { describe, it, expect } from 'vitest';
import BpmnModdle from 'bpmn-moddle';
import dexpiDescriptor from '../dexpi.json';
import { modelRegistry, modelSources } from '../../modelSources';
import { BpmnToDexpiTransformer } from '../../../transformer/BpmnToDexpiTransformer';
import { attrsToCanonicalCarriers, readAttributesFromDexpiElement } from '../attributeCarriers';

const registry = modelRegistry('2.0');

async function save(attributes: object[], dexpiType = 'Pumping') {
  const moddle = new BpmnModdle({ dexpi: dexpiDescriptor });
  const element = moddle.create('dexpi:Element', {
    dexpiType, identifier: 'A', ...attrsToCanonicalCarriers(attributes, moddle, registry, dexpiType),
  });
  const task = moddle.create('bpmn:Task', {
    id: 'A', name: 'Feed pump', extensionElements: moddle.create('bpmn:ExtensionElements', { values: [element] }),
  });
  const definitions = moddle.create('bpmn:Definitions', {
    targetNamespace: 'https://t/', rootElements: [moddle.create('bpmn:Process', { id: 'p1', flowElements: [task] })],
  });
  const { xml } = await moddle.toXML(definitions);
  const { rootElement } = await new BpmnModdle({ dexpi: dexpiDescriptor }).fromXML(xml);
  return { xml, attributes: readAttributesFromDexpiElement(rootElement.rootElements[0].flowElements[0].extensionElements.values[0]) };
}

describe('required tick', () => {
  it.each([
    ['a plain value', { name: 'Method', value: 'CentrifugalPumping' }, 'DataProperty'],
    ['a plain attribute without a value', { name: 'Method', value: '' }, 'DataProperty'],
    ['a measurement', { name: 'Temperature', value: '300', unit: 'Kelvin', scope: 'Design' }, 'CompositionProperty'],
    ['a measurement without a value', { name: 'Temperature', value: '' }, 'CompositionProperty'],
    ['an own attribute without a value', { name: 'SealType', value: '' }, 'DataProperty'],
  ])('survives saving and reaches the Profile: %s', async (_, attribute, tag) => {
    const saved = await save([{ ...attribute, required: true }]);
    expect(saved.attributes).toEqual([expect.objectContaining({ ...attribute, required: true })]);

    const t = new BpmnToDexpiTransformer();
    const out = await t.transform(saved.xml, { ...modelSources('2.0'), generateProfile: { source: 'a.xml' } });
    expect(t.lastGeneratedProfile!.xml).toMatch(new RegExp(`<${tag} name="${attribute.name}" lower="1"`));
    expect(t.lastGeneratedProfile!.declarations).toBe(1);
    // Without a value there is nothing to export.
    expect(out.includes(`property="${attribute.name}"`)).toBe(attribute.value !== '');
  });

  it('saves neither a mark nor an empty row where nothing is ticked', async () => {
    const { xml, attributes } = await save([{ name: 'Method', value: 'CentrifugalPumping' }, { name: 'Temperature', value: '' }]);
    expect(xml).not.toContain('required');
    expect(attributes).toEqual([{ name: 'Method', value: 'CentrifugalPumping' }]);
  });
});
