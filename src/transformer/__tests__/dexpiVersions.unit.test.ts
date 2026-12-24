/**
 * The version table and the correspondence between versions, checked against
 * the bundled model files: whatever dexpiVersions.ts states by hand has to be
 * what the published models say.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html>');
Object.assign(globalThis, {
  DOMParser: dom.window.DOMParser,
  XMLSerializer: dom.window.XMLSerializer,
  Document: dom.window.Document,
  Element: dom.window.Element,
});

import { DexpiProcessClassRegistry } from '../DexpiProcessClassRegistry';
import {
  CLASSES_ADDED_IN_2_0_1,
  DEFAULT_DEXPI_VERSION,
  DEXPI_VERSIONS,
  RENAMED_PROPERTIES,
  RENAMED_UNIT_ENUMS,
  adaptBpmnXml,
  detectDexpiVersion,
  dexpiVersionInfo,
  isDexpiVersion,
  publishedModelVersion,
} from '../dexpiVersions';

const SCHEMA_DIR = join(__dirname, '../../../dexpi-schema-files');
const read = (folder: string, file: string) => readFileSync(join(SCHEMA_DIR, folder, file), 'utf-8');
const registryOf = (folder: string) => DexpiProcessClassRegistry.fromXmlSources([
  { name: 'Process.xml', xml: read(folder, 'Process.xml') },
  { name: 'Core.xml', xml: read(folder, 'Core.xml') },
]);
const v20 = registryOf('.');
const v201 = registryOf('2.0.1');

const propertyNames = (registry: DexpiProcessClassRegistry, className: string) =>
  registry.getProperties(className).map(p => p.name);

describe('DEXPI versions', () => {
  it('keeps 2.0 as the default and offers 2.0.1', () => {
    expect(DEFAULT_DEXPI_VERSION).toBe('2.0');
    expect(DEXPI_VERSIONS.map(v => v.id)).toEqual(['2.0', '2.0.1']);
    expect(isDexpiVersion('2.0.1')).toBe(true);
    expect(isDexpiVersion('2.0.0')).toBe(false);
    expect(isDexpiVersion(undefined)).toBe(false);
  });

  it.each(DEXPI_VERSIONS.map(v => [v.id, v] as const))(
    'bundles the published %s model files it names as import sources',
    (id, info) => {
      for (const file of ['Core.xml', 'Process.xml', 'Plant.xml']) {
        expect(detectDexpiVersion(read(info.schemaFolder, file))).toBe(id);
      }
      expect(read(info.schemaFolder, 'Core.xml')).toContain(`uri="${info.coreSource}"`);
      expect(read(info.schemaFolder, 'Process.xml')).toContain(`uri="${info.processSource}"`);
    },
  );

  it('reads the version from the imports of a document', () => {
    const doc = (source: string) =>
      `<Model name="m" uri="urn:x"><Import prefix="Core" source="${source}"/></Model>`;
    expect(detectDexpiVersion(doc(dexpiVersionInfo('2.0').coreSource))).toBe('2.0');
    expect(detectDexpiVersion(doc(dexpiVersionInfo('2.0.1').coreSource))).toBe('2.0.1');
    expect(detectDexpiVersion(doc('Core.xml'))).toBeNull();
    // A later release is recognised as such, not mistaken for a bundled one.
    const later = doc('https://data.dexpi.org/models/2.0.2/Core.xml');
    expect(detectDexpiVersion(later)).toBeNull();
    expect(publishedModelVersion(later)).toBe('2.0.2');
  });
});

describe('correspondence between 2.0 and 2.0.1', () => {
  it('lists exactly the process classes that 2.0.1 added', () => {
    const added = v201.allClasses()
      .filter(c => v201.getClass(c)?.packageName === 'Process' && !v20.isValidClass(c));
    expect(added.sort()).toEqual(Object.keys(CLASSES_ADDED_IN_2_0_1).sort());
    // Nothing was removed, so every 2.0 class exports to 2.0.1 as it is.
    expect(v20.allClasses().filter(c => !v201.isValidClass(c))).toEqual([]);
  });

  it('names an ancestor of each added class as the closest one', () => {
    for (const [added, closest] of Object.entries(CLASSES_ADDED_IN_2_0_1)) {
      expect(v20.getClass(closest)?.kind, closest).toBe('abstract');
      expect(v201.hasAncestor(added, closest), `${added} → ${closest}`).toBe(true);
    }
  });

  it('pairs renamed properties and unit enumerations', () => {
    for (const { className, names: [before, after] } of RENAMED_PROPERTIES) {
      expect(propertyNames(v20, className)).toContain(before);
      expect(propertyNames(v20, className)).not.toContain(after);
      expect(propertyNames(v201, className)).toContain(after);
      expect(propertyNames(v201, className)).not.toContain(before);
    }
    for (const [before, after] of RENAMED_UNIT_ENUMS) {
      const literals = v20.getUnitEnumLiterals(v20.unitEnumPath(before)!)!;
      expect(v20.unitEnumPath(after)).toBeNull();
      expect(v201.unitEnumPath(before)).toBeNull();
      expect(v201.getUnitEnumLiterals(v201.unitEnumPath(after)!)).toEqual(expect.arrayContaining(literals));
    }
  });
});

describe('adaptBpmnXml', () => {
  const bpmn = (element: string) =>
    `<definitions xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"><process><task id="t" name="T">` +
    `<extensionElements>${element}</extensionElements></task></process></definitions>`;

  it('renames in both directions and leaves everything else byte for byte', () => {
    const old = bpmn('<dexpi:element dexpiType="StoringThermalEnergy"><dexpi:components property="Capacity"/></dexpi:element>');
    const renamed = adaptBpmnXml(old, v201);
    expect(renamed).toContain('property="ChargeCapacity"');
    expect(adaptBpmnXml(renamed, v20)).toContain('property="Capacity"');
    expect(adaptBpmnXml(old, v20)).toBe(old);
  });

  it('does not touch a property of the same name on an unrelated class', () => {
    const pump = bpmn('<dexpi:element dexpiType="Pumping"><dexpi:components property="Capacity"/></dexpi:element>');
    expect(adaptBpmnXml(pump, v201)).toBe(pump);
  });

  it('keeps an added class that a loaded profile declares or the author gave a supertype', () => {
    const withProfile = v20.cloneAndMergeXml(
      'p.xml',
      '<Model name="p" uri="urn:p"><ConcreteClass name="SupplyingMaterial" superTypes="Process/Process.ProcessStep"/></Model>',
    );
    const plain = bpmn('<dexpi:element dexpiType="SupplyingMaterial"/>');
    expect(adaptBpmnXml(plain, withProfile)).toBe(plain);
    expect(adaptBpmnXml(plain, v20)).toContain('dexpiType="SupplyingMaterial" customSuperType="ProcessStep"');
    const custom = bpmn('<dexpi:element dexpiType="SupplyingMaterial" customSuperType="Pumping"/>');
    expect(adaptBpmnXml(custom, v20)).toBe(custom);
  });
});
