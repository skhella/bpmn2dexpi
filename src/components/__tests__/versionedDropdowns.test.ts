/**
 * The property dropdowns are built from the DEXPI models of the chosen
 * version and the loaded profiles, not from lists in the code: changing
 * either changes what the panels offer.
 */

import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttributeNameValueRow, DexpiPropertiesPanel } from '../DexpiPropertiesPanel';
import { DataObjectPropertiesPanel } from '../DataObjectPropertiesPanel';
import { MaterialEditorPanel } from '../MaterialEditorPanel';
import { modelRegistry } from '../../dexpi/modelSources';
import type { DexpiVersion } from '../../transformer/dexpiVersions';

const PROFILE = [{
  name: 'project.xml',
  xml: `<Model name="project" uri="urn:project">
    <Enumeration name="Grade"><EnumerationLiteral name="Food"/><EnumerationLiteral name="Technical"/></Enumeration>
    <ConcreteClass name="Fermenting" superTypes="Process/Process.ProcessStep"/>
    <ConcreteClass name="BlendComponent" superTypes="Process/Process.MaterialComponent"/>
    <ClassExtension name="PumpingExtension" baseType="Process/Process.Pumping">
      <CompositionProperty name="SealFlow" lower="0" upper="1" isOrdered="false">
        <ClassReference type="Core/QualifiedValue"/>
      </CompositionProperty>
      <DataProperty name="ProductGrade" lower="0" upper="1" isOrdered="false" isUnique="false">
        <DataTypeReference type="/Grade"/>
      </DataProperty>
    </ClassExtension>
  </Model>`,
}];

const options = (html: string) => [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(m => m[1]);
const stepOf = (dexpiType: string) => ({
  type: 'bpmn:Task',
  businessObject: { id: 't', extensionElements: { values: [{ $type: 'dexpi:Element', dexpiType }] } },
});
const noop = () => {};

const stepTypes = (dexpiVersion?: DexpiVersion, loadedProfiles?: typeof PROFILE) => options(
  renderToStaticMarkup(createElement(DexpiPropertiesPanel, {
    element: stepOf('Pumping'), modeler: null, dexpiVersion, loadedProfiles,
  })));
const attributeNames = (className: string, version: DexpiVersion, profiles?: typeof PROFILE, name = '') => options(
  renderToStaticMarkup(createElement(AttributeNameValueRow, {
    attr: { name, value: '' }, className, registry: modelRegistry(version, profiles), onChange: noop,
  })));

describe('step type dropdown', () => {
  it('offers the classes of the chosen version', () => {
    expect(stepTypes()).toContain('Pumping');
    expect(stepTypes('2.0')).toEqual(stepTypes());
    expect(stepTypes('2.0')).not.toContain('SupplyingMaterial');
    expect(stepTypes('2.0.1')).toEqual(expect.arrayContaining(['Pumping', 'SupplyingMaterial', 'TransportingThermalEnergy']));
  });

  it.each(['2.0', '2.0.1'] as const)('adds the classes of a loaded profile (%s)', version => {
    expect(stepTypes(version)).not.toContain('Fermenting');
    expect(stepTypes(version, PROFILE)).toContain('Fermenting');
  });
});

describe('attribute dropdowns', () => {
  it('offers the plain values a class declares, with the literals of an enumeration', () => {
    expect(attributeNames('Compressing', '2.0.1')).toContain('Method');
    const literals = modelRegistry('2.0.1').getEnumLiteralsForProperty('Compressing', 'Method')!;
    expect(attributeNames('Compressing', '2.0.1', undefined, 'Method')).toEqual(expect.arrayContaining(literals));
  });

  it.each(['2.0', '2.0.1'] as const)('follows a loaded profile for names and values (%s)', version => {
    expect(attributeNames('Pumping', version)).not.toContain('ProductGrade');
    expect(attributeNames('Pumping', version, PROFILE)).toContain('ProductGrade');
    expect(attributeNames('Pumping', version, PROFILE, 'ProductGrade'))
      .toEqual(expect.arrayContaining(['Food', 'Technical']));
  });
});

describe('measured variable dropdown', () => {
  const variables = (dexpiType: string, dexpiVersion?: DexpiVersion, loadedProfiles?: typeof PROFILE) => {
    const element: Record<string, unknown> = { type: 'bpmn:DataObjectReference', businessObject: { name: '' }, outgoing: [] };
    element.incoming = [{ source: stepOf(dexpiType), target: element }];
    return options(renderToStaticMarkup(createElement(DataObjectPropertiesPanel, {
      element, modeler: null, dexpiVersion, loadedProfiles,
    })));
  };

  it('offers what the connected step declares in the chosen version', () => {
    expect(variables('StoringThermalEnergy')).toContain('Capacity');
    expect(variables('StoringThermalEnergy', '2.0.1')).toContain('ChargeCapacity');
    expect(variables('StoringThermalEnergy', '2.0.1')).not.toContain('Capacity');
  });

  it('adds what a loaded profile declares', () => {
    expect(variables('Pumping', '2.0.1')).not.toContain('SealFlow');
    expect(variables('Pumping', '2.0.1', PROFILE)).toContain('SealFlow');
  });
});

it('material types include those of a loaded profile', () => {
  const types = (loadedProfiles?: typeof PROFILE) => options(renderToStaticMarkup(createElement(MaterialEditorPanel, {
    item: { type: 'component', data: { uid: 'c', type: 'PureMaterialComponent', identifier: 'C', label: 'C', properties: [] } },
    modeler: null, onClose: noop, dexpiVersion: '2.0.1', loadedProfiles,
  })));
  expect(types()).toContain('PureMaterialComponent');
  expect(types()).not.toContain('BlendComponent');
  expect(types(PROFILE)).toContain('BlendComponent');
});

describe('modelRegistry', () => {
  it('parses each version and profile list once', () => {
    expect(modelRegistry('2.0.1')).toBe(modelRegistry('2.0.1'));
    expect(modelRegistry('2.0.1', PROFILE)).toBe(modelRegistry('2.0.1', PROFILE));
    expect(modelRegistry('2.0', PROFILE)).not.toBe(modelRegistry('2.0.1', PROFILE));
    expect(modelRegistry('2.0', [])).toBe(modelRegistry('2.0'));
  });

  it('keeps the standard classes when a profile does not fit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(noop);
    const broken = [{ name: 'broken.xml', xml: '<Model name="b" uri="urn:b"><ConcreteClass name="Pumping" superTypes="Process/Process.Mixing"/></Model>' }];
    expect(modelRegistry('2.0.1', broken)).toBe(modelRegistry('2.0.1'));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
