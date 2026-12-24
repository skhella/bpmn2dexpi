/**
 * Export as DEXPI 2.0.1 next to the 2.0 export: one BPMN model, two
 * documents, each valid against the models it imports. Pins what 2.0.1
 * writes differently (contained state types and compositions, renamed
 * properties and units, enumeration values as references) and that the
 * 2.0 export writes none of it.
 */

import { describe, it, expect, beforeAll } from 'vitest';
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

import { BpmnToDexpiTransformer } from '../BpmnToDexpiTransformer';
import { DexpiToBpmnTransformer } from '../DexpiToBpmnTransformer';
import { DexpiProcessClassRegistry } from '../DexpiProcessClassRegistry';
import { validateDexpiOutputXsd } from '../DexpiOutputValidator';
import { validateDexpiXml } from '../validateDexpiXml';
import type { DexpiVersion } from '../dexpiVersions';
import { parseDexpiXml } from '../../utils/neo4jExporter';

const SCHEMA_DIR = join(__dirname, '../../../dexpi-schema-files');
const XSD = join(SCHEMA_DIR, 'DEXPI_XML_Schema.xsd');
const TEP = readFileSync(join(__dirname, '../../../examples/Tennessee_Eastman_Process.bpmn'), 'utf-8');

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const objects = (xml: string, type: string) =>
  Array.from(parse(xml).getElementsByTagName('Object')).filter(o => o.getAttribute('type') === type);
const child = (el: Element | undefined, tag: string, property: string) =>
  Array.from(el?.children ?? []).find(c => c.tagName === tag && c.getAttribute('property') === property);
const idOf = (carrier: Element | undefined) => carrier?.children[0]?.getAttribute('id');

const bpmn = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"
                  id="defs" targetNamespace="https://example.org/test">
  <bpmn:process id="proc">${body}</bpmn:process>
</bpmn:definitions>`;
const task = (attributes: string, body = '') => bpmn(`
  <bpmn:task id="t1" name="Step"><bpmn:extensionElements>
    <dexpi:element identifier="S-1" uid="s1" ${attributes}>${body}</dexpi:element>
  </bpmn:extensionElements></bpmn:task>`);
const quantity = (property: string, unit: string) => `
  <dexpi:components property="${property}"><dexpi:object type="Core/QualifiedValue">
    <dexpi:data property="Value">
      <dexpi:aggregatedDataValue type="Core/PhysicalQuantities.PhysicalQuantity">
        <dexpi:data property="Unit">${unit}</dexpi:data><dexpi:data property="Value">5</dexpi:data>
      </dexpi:aggregatedDataValue>
    </dexpi:data>
  </dexpi:object></dexpi:components>`;

async function run(xml: string, dexpiVersion: DexpiVersion) {
  const transformer = new BpmnToDexpiTransformer();
  const out = await transformer.transform(xml, {
    dexpiVersion,
    strict: true,
    generateProfile: { source: 'model.profile.xml' },
  });
  return { out, transformer, profile: transformer.lastGeneratedProfile! };
}

function strictFindings(t: BpmnToDexpiTransformer): string[] {
  return [
    t.lastPropertyNameValidation, t.lastDataTypeValidation, t.lastReferenceValidation,
    t.lastCardinalityValidation, t.lastClassExistenceValidation,
  ].flatMap(r => r?.errors ?? ['not run']);
}

describe('Tennessee Eastman example in both versions', () => {
  let v20: Awaited<ReturnType<typeof run>>;
  let v201: Awaited<ReturnType<typeof run>>;
  beforeAll(async () => {
    [v20, v201] = await Promise.all([run(TEP, '2.0'), run(TEP, '2.0.1')]);
  }, 60_000);

  it('imports the models of the chosen version, and so does the profile', () => {
    for (const xml of [v201.out, v201.profile.xml]) {
      expect(xml).toContain('https://data.dexpi.org/models/2.0.1/Core.xml');
      expect(xml).toContain('https://data.dexpi.org/models/2.0.1/Process.xml');
      expect(xml).not.toContain('models/2.0.0/');
    }
    for (const xml of [v20.out, v20.profile.xml]) {
      expect(xml).toContain('https://data.dexpi.org/models/2.0.0/Core.xml');
      expect(xml).not.toContain('models/2.0.1/');
    }
    expect(v201.profile.declarations).toBe(v20.profile.declarations);
  });

  it('passes the XML Schema and the strict checks in 2.0.1', async () => {
    expect(await validateDexpiOutputXsd(v201.out, XSD)).toMatchObject({ valid: true });
    expect(strictFindings(v201.transformer)).toEqual([]);
  });

  it('contains each state type and composition where 2.0 refers to them', () => {
    const states = objects(v201.out, 'Process/Process.MaterialState');
    expect(states).toHaveLength(objects(v20.out, 'Process/Process.MaterialState').length);
    for (const state of states) {
      const type = child(state, 'Components', 'State')?.children[0];
      expect(type?.getAttribute('type')).toBe('Process/Process.MaterialStateType');
      expect(child(type, 'Components', 'Composition')?.children[0]?.getAttribute('type'))
        .toBe('Process/Process.Composition');
    }
    expect(v201.out).not.toMatch(/property="(MaterialStateTypes|Compositions)"/);
    expect(v20.out).toMatch(/<References property="State"/);
    expect(v20.out).toContain('property="MaterialStateTypes"');
    expect(v20.out).toContain('property="Compositions"');
  });

  it('uses the names of 2.0.1 for fractions and their unit', () => {
    expect(v201.out).toContain('property="MoleFractions"');
    expect(v201.out).toContain('Core/PhysicalQuantities.RatioUnit.Percent');
    expect(v201.out).not.toMatch(/MoleFractiona|PercentageUnit/);
    expect(v20.out).toContain('property="MoleFractiona"');
    expect(v20.out).toContain('Core/PhysicalQuantities.PercentageUnit.Percent');
  });

  it('writes enumeration values as references in 2.0.1 only', () => {
    expect(v201.out).toContain('data="Process/Enumerations.HeatExchangeMethod.Generic"');
    expect(v201.out).toContain('data="Process/Enumerations.CompositionDisplay.Percent"');
    expect(v20.out).not.toMatch(/HeatExchangeMethod|CompositionDisplay/);
  });

  it('is rejected by the 2.0 models, so the two are really told apart', async () => {
    const registry = await DexpiProcessClassRegistry.loadDefault({ version: '2.0' });
    expect(validateDexpiXml(v201.out, registry).totalFindings).toBeGreaterThan(0);
  });

  it('comes back from an import with the same content', async () => {
    const importer = new DexpiToBpmnTransformer();
    const again = await run(await importer.transform(v201.out), '2.0.1');
    expect(importer.lastImportNotices).toEqual([]);
    // Per object: type and own values, without ids and the export time stamp.
    const content = (xml: string) => Array.from(parse(xml).getElementsByTagName('Object'))
      .map(o => `${o.getAttribute('type')}|` + Array.from(o.children)
        .filter(c => c.tagName === 'Data' && c.getAttribute('property') !== 'ExportDateTime')
        .map(c => `${c.getAttribute('property')}=${(c.textContent ?? '').replace(/\s+/g, ' ').trim()}` +
          Array.from(c.getElementsByTagName('DataReference')).map(r => r.getAttribute('data')).join())
        .sort().join(';'))
      .sort();
    expect(content(again.out)).toEqual(content(v201.out));
  }, 60_000);

  it('can be imported in 2.0.1 and exported as 2.0', async () => {
    const back = await run(await new DexpiToBpmnTransformer().transform(v201.out), '2.0');
    expect(strictFindings(back.transformer)).toEqual([]);
    expect(back.out).toContain('property="MoleFractiona"');
    expect(objects(back.out, 'Process/Process.Composition'))
      .toHaveLength(objects(v20.out, 'Process/Process.Composition').length);
  }, 60_000);

  it('import says when separately described phases are left out', async () => {
    const withPhases = v201.out.replace(
      /<Components property="State">/,
      '<Components property="Phases"><Object id="ph1" type="Process/Process.MaterialStateType"/></Components>$&',
    );
    const importer = new DexpiToBpmnTransformer();
    await importer.transform(withPhases);
    expect(importer.lastImportNotices).toEqual([expect.stringMatching(/describes its phases separately/)]);
  }, 60_000);

  it('gives the same graph from both documents', () => {
    const graph = (xml: string) => {
      const g = parseDexpiXml(xml);
      return {
        states: g.materialStates.map(s => [s.id, s.typeRef, s.templateRef]),
        types: g.materialStateTypes.map(t => [t.id, t.compositionRef, t.fractions]),
        steps: g.processSteps.length,
        streams: g.streams.length,
      };
    };
    expect(graph(v201.out)).toEqual(graph(v20.out));
  });
});

describe('one model, either version', () => {
  it('writes a shared state type once per state, with unique ids', async () => {
    const shared = bpmn(`
      <bpmn:dataObjectReference id="d1" name="Case"><bpmn:extensionElements>
        ${['ms1', 'ms2'].map(id => `<dexpi:MaterialState uid="${id}">
          <dexpi:data property="Identifier">${id}</dexpi:data>
          <dexpi:references property="State" uidRef="mst"/></dexpi:MaterialState>`).join('')}
        <dexpi:MaterialStateType uid="mst"><dexpi:data property="Identifier">T</dexpi:data>
          ${quantity('MassFlow', 'KilogramPerHour')}
          <dexpi:references property="Composition" uidRef="comp"/></dexpi:MaterialStateType>
        <dexpi:Composition uid="comp"><dexpi:data property="Display">Fraction</dexpi:data></dexpi:Composition>
      </bpmn:extensionElements></bpmn:dataObjectReference>`);
    const { out, transformer } = await run(shared, '2.0.1');
    const types = objects(out, 'Process/Process.MaterialState').map(s => idOf(child(s, 'Components', 'State')));
    expect(types).toEqual(['mst', 'ms2_mst']);
    const ids = Array.from(parse(out).getElementsByTagName('Object')).map(o => o.getAttribute('id')).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(strictFindings(transformer)).toEqual([]);
    expect(await validateDexpiOutputXsd(out, XSD)).toMatchObject({ valid: true });

    const { out: old } = await run(shared, '2.0');
    expect(objects(old, 'Process/Process.MaterialStateType')).toHaveLength(1);
  });

  it('follows the renamed storage capacity both ways, without a profile', async () => {
    for (const authored of ['Capacity', 'ChargeCapacity']) {
      const model = task('dexpiType="StoringThermalEnergy"', quantity(authored, 'Kilojoule'));
      for (const [version, name] of [['2.0', 'Capacity'], ['2.0.1', 'ChargeCapacity']] as const) {
        const { out, profile } = await run(model, version);
        expect(child(objects(out, 'Process/Process.StoringThermalEnergy')[0], 'Components', name)).toBeDefined();
        expect(profile.declarations, `${authored} in ${version}`).toBe(0);
      }
    }
  });

  it('keeps a class new in 2.0.1, and declares it in the profile when exporting as 2.0', async () => {
    const model = task('dexpiType="SupplyingMaterial"');
    const now = await run(model, '2.0.1');
    expect(objects(now.out, 'Process/Process.SupplyingMaterial')).toHaveLength(1);
    expect(now.transformer.logger.warnings).toEqual([]);

    const old = await run(model, '2.0');
    expect(objects(old.out, 'Process/Process.SupplyingMaterial')).toHaveLength(1);
    expect(old.profile.xml).toContain('<ConcreteClass name="SupplyingMaterial" superTypes="Process/Process.ProcessStep">');
    expect(old.out).toContain('<Import prefix="Profile" source="model.profile.xml"/>');
    expect(strictFindings(old.transformer)).toEqual([]);
    expect(old.transformer.logger.warnings.join('\n'))
      .toMatch(/"Step": SupplyingMaterial only exists from DEXPI 2\.0\.1 on.*custom class below ProcessStep/);
  });

  it('treats a new instrumentation class as instrumentation in the 2.0 export too', async () => {
    for (const version of ['2.0', '2.0.1'] as const) {
      const { out, transformer } = await run(task('dexpiType="SelectingProcessVariable"'), version);
      const activity = objects(out, 'Process/Process.SelectingProcessVariable')[0];
      expect(activity.parentElement?.parentElement?.getAttribute('type'), version)
        .toBe('Process/Process.InstrumentationSystemActivity');
      expect(strictFindings(transformer).filter(f => !f.includes('ProcessStepReference')), version).toEqual([]);
    }
  });

  it('leaves a value that is no literal of the enumeration as text for the strict check', async () => {
    const { out, transformer } = await run(
      task('dexpiType="Compressing"', '<dexpi:data property="Method">Magic</dexpi:data>'), '2.0.1');
    expect(child(objects(out, 'Process/Process.Compressing')[0], 'Data', 'Method')?.textContent?.trim()).toBe('Magic');
    expect(strictFindings(transformer).join('\n')).toMatch(/Compressing\.Method/);
  });
});

describe('choosing the version', () => {
  const model = task('dexpiType="Pumping"');
  const files = (folder: string) => ({
    processXml: readFileSync(join(SCHEMA_DIR, folder, 'Process.xml'), 'utf-8'),
    coreXml: readFileSync(join(SCHEMA_DIR, folder, 'Core.xml'), 'utf-8'),
  });

  it('exports 2.0 unless told otherwise', async () => {
    expect(await new BpmnToDexpiTransformer().transform(model)).toContain('models/2.0.0/Process.xml');
  });

  it('takes the version of supplied model files, and refuses a contradiction', async () => {
    const t = new BpmnToDexpiTransformer();
    expect(await t.transform(model, files('2.0.1'))).toContain('models/2.0.1/Process.xml');
    await expect(t.transform(model, { dexpiVersion: '2.0.1', ...files('.') }))
      .rejects.toThrow(/model files are DEXPI 2\.0, but the export asks for DEXPI 2\.0\.1/);
  });

  it('warns about a profile written for the other version', async () => {
    const t = new BpmnToDexpiTransformer();
    const profile = readFileSync(join(__dirname, '../../../examples/profiles/tep-generated.xml'), 'utf-8');
    await t.transform(model, { dexpiVersion: '2.0.1', profileXmls: [{ name: 'tep.xml', xml: profile }] });
    expect(t.logger.warnings.join('\n'))
      .toMatch(/Profile "tep\.xml" imports the DEXPI 2\.0 models, but the export is DEXPI 2\.0\.1/);
  });
});
