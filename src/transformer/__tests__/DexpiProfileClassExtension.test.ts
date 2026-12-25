/**
 * Profiles as DEXPI XML models: ClassExtension in, ClassExtension out.
 *
 * The DEXPI 2.0 XML Schema defines <ClassExtension name="…" baseType="…">
 * (allowed under <Model> and <Package>) as the way to add properties to a
 * class another model declares; the DISC profile — the reference case of
 * the "Profiles for DEXPI" working draft — is published that way. These
 * tests pin three things:
 *
 *   1. The registry applies a ClassExtension to its base class on load,
 *      from any source and in any order, and rejects an unknown base.
 *   2. The generator emits a ClassExtension (never a re-declaration) for a
 *      class the registry knows, a ConcreteClass only for a new one, and a
 *      <Model> root whose <Import>s make every reference resolvable.
 *   3. The generated profile is itself valid against the official XSD, and
 *      the exporter declares the profile as an <Import> when asked to.
 *
 * The older same-name re-declaration still loads, with a deprecation note.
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
import { generateProfileFromDexpiXml } from '../DexpiProfileGenerator';
import { BpmnToDexpiTransformer } from '../BpmnToDexpiTransformer';
import { validateDexpiOutputXsd } from '../DexpiOutputValidator';

const SCHEMA_DIR = join(__dirname, '../../../dexpi-schema-files');
const PROCESS_XML = readFileSync(join(SCHEMA_DIR, 'Process.xml'), 'utf-8');
const CORE_XML = readFileSync(join(SCHEMA_DIR, 'Core.xml'), 'utf-8');
const TEP_BPMN = readFileSync(join(__dirname, '../../../examples/Tennessee_Eastman_Process.bpmn'), 'utf-8');

const base = () => [
  { name: 'Process.xml', xml: PROCESS_XML },
  { name: 'Core.xml', xml: CORE_XML },
];

const EXTENSION_PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<Model name="test_profile" uri="https://test/ext">
  <Import prefix="Core" source="https://data.dexpi.org/models/2.0.0/Core.xml"/>
  <Import prefix="Process" source="https://data.dexpi.org/models/2.0.0/Process.xml"/>
  <ClassExtension name="PumpingExtension" baseType="Process/Process.Pumping">
    <DataProperty name="ImpellerDiameter" lower="0" upper="1">
      <DataTypeReference type="Builtin/Double"/>
    </DataProperty>
  </ClassExtension>
  <ClassExtension name="QualifiedValueExtension" baseType="Core/QualifiedValue">
    <DataProperty name="Remark" lower="0" upper="1">
      <DataTypeReference type="Builtin/String"/>
    </DataProperty>
  </ClassExtension>
</Model>`;

describe('registry: ClassExtension by baseType', () => {
  it('adds the extension properties to the base class, which keeps its identity', () => {
    const reg = DexpiProcessClassRegistry.fromXmlSources([...base(), { name: 'ext.xml', xml: EXTENSION_PROFILE }]);
    const pumping = reg.getClass('Pumping')!;
    expect(pumping.sourceFile).toBe('Process.xml');
    expect(pumping.kind).toBe('concrete');
    expect(reg.getProperties('Pumping').some(p => p.name === 'ImpellerDiameter' && p.kind === 'data')).toBe(true);
    expect(reg.getProperties('QualifiedValue').some(p => p.name === 'Remark')).toBe(true);
    // Sanctioned mechanism — no merge warning.
    expect(reg.mergeWarnings).toEqual([]);
    // The extension's own name is not a class.
    expect(reg.isValidClass('PumpingExtension')).toBe(false);
  });

  it('applies regardless of source order (extension before the model it extends)', () => {
    const reg = DexpiProcessClassRegistry.fromXmlSources([{ name: 'ext.xml', xml: EXTENSION_PROFILE }, ...base()]);
    expect(reg.getProperties('Pumping').some(p => p.name === 'ImpellerDiameter')).toBe(true);
  });

  it('rejects an extension whose base type is not loaded', () => {
    const bad = `<Model name="bad" uri="https://test/bad">
      <ClassExtension name="NopeExtension" baseType="Process/Process.NoSuchClass">
        <DataProperty name="X" lower="0" upper="1"><DataTypeReference type="Builtin/String"/></DataProperty>
      </ClassExtension>
    </Model>`;
    expect(() => DexpiProcessClassRegistry.fromXmlSources([...base(), { name: 'bad.xml', xml: bad }]))
      .toThrow(/NopeExtension.*unknown base type.*NoSuchClass/s);
  });

  it('rejects an extension that re-declares an existing property with another kind', () => {
    const clash = `<Model name="clash" uri="https://test/clash">
      <ClassExtension name="StreamExtension" baseType="Process/Process.Stream">
        <ReferenceProperty name="Identifier" lower="0" upper="1"><ClassReference type="Core/ConceptualObject"/></ReferenceProperty>
      </ClassExtension>
    </Model>`;
    expect(() => DexpiProcessClassRegistry.fromXmlSources([...base(), { name: 'clash.xml', xml: clash }]))
      .toThrow(/StreamExtension.*Identifier.*kind divergence/s);
  });

  it('cloneAndMergeXml applies extensions too', () => {
    const reg = DexpiProcessClassRegistry.fromXmlSources(base()).cloneAndMergeXml('ext.xml', EXTENSION_PROFILE);
    expect(reg.getProperties('Pumping').some(p => p.name === 'ImpellerDiameter')).toBe(true);
  });

  it('still loads a same-name re-declaration, but marks it deprecated', () => {
    const legacy = `<Model name="legacy" uri="https://test/legacy">
      <ConcreteClass name="Pumping" superTypes="/Process.GeneratingFlow">
        <DataProperty name="LegacyProp" lower="0" upper="1"><DataTypeReference type="Builtin/String"/></DataProperty>
      </ConcreteClass>
    </Model>`;
    const reg = DexpiProcessClassRegistry.fromXmlSources([...base(), { name: 'legacy.xml', xml: legacy }]);
    expect(reg.getProperties('Pumping').some(p => p.name === 'LegacyProp')).toBe(true);
    expect(reg.mergeWarnings.some(w => /Pumping.*legacy\.xml.*deprecated.*ClassExtension/s.test(w))).toBe(true);
  });
});

describe('registry: a profile that makes a declared property required', () => {
  const profile = (body: string) => ({
    name: 'required.xml',
    xml: `<Model name="required" uri="https://test/required">${body}</Model>`,
  });
  const method = (lower: number) =>
    `<DataProperty name="Method" lower="${lower}" upper="1"><DataTypeReference type="Builtin/String"/></DataProperty>`;
  const temperature = `<CompositionProperty name="Temperature" lower="1" upper="1"><ClassReference type="Core/QualifiedValue"/></CompositionProperty>`;
  const extension = (cls: string, body: string) =>
    `<ClassExtension name="${cls}Extension" baseType="Process/Process.${cls}">${body}</ClassExtension>`;
  const load = (...profiles: { name: string; xml: string }[]) =>
    DexpiProcessClassRegistry.fromXmlSources([...base(), ...profiles]);
  const prop = (reg: DexpiProcessClassRegistry, cls: string, name: string) =>
    reg.getProperties(cls).find(p => p.name === name)!;

  it('takes over the lower bound and keeps the rest of the standard declaration', () => {
    const before = prop(load(), 'Pumping', 'Method');
    expect(before.lower).toBe(0);
    const after = load(profile(extension('Pumping', method(1))));
    expect(prop(after, 'Pumping', 'Method')).toEqual({ ...before, lower: 1 });
    expect(after.getProperties('Pumping').filter(p => p.name === 'Method')).toHaveLength(1);
  });

  it('narrows an inherited property for the extended class only', () => {
    const inherited = prop(load(), 'Pumping', 'Temperature');
    const reg = load(profile(extension('Pumping', temperature)));
    expect(prop(reg, 'Pumping', 'Temperature')).toEqual({ ...inherited, lower: 1 });
    expect(prop(reg, 'ProcessStep', 'Temperature').lower).toBe(0);
    expect(prop(reg, 'Compressing', 'Temperature').lower).toBe(0);
  });

  it('never makes a required property optional', () => {
    expect(prop(load(), 'Compressing', 'Method').lower).toBe(1);
    expect(prop(load(profile(extension('Compressing', method(0)))), 'Compressing', 'Method').lower).toBe(1);
    const strict = profile(extension('Pumping', method(1)));
    const loose = { ...profile(extension('Pumping', method(0))), name: 'loose.xml' };
    expect(prop(load(strict, loose), 'Pumping', 'Method').lower).toBe(1);
    expect(prop(load(loose, strict), 'Pumping', 'Method').lower).toBe(1);
  });

  it('works for a class re-declared by name', () => {
    const superTypes = load().getClass('Pumping')!.superTypes.map(s => `/Process.${s}`).join(' ');
    const reg = load(profile(`<ConcreteClass name="Pumping" superTypes="${superTypes}">${method(1)}</ConcreteClass>`));
    expect(prop(reg, 'Pumping', 'Method').lower).toBe(1);
  });

  it('cloneAndMergeXml narrows the copy, not the original', () => {
    const original = load();
    const { name, xml } = profile(extension('Pumping', method(1)));
    expect(prop(original.cloneAndMergeXml(name, xml), 'Pumping', 'Method').lower).toBe(1);
    expect(prop(original, 'Pumping', 'Method').lower).toBe(0);
  });

  it('strict mode reports the property where it is missing, in both versions', async () => {
    const bpmn = (attribute: string) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:dexpi="http://dexpi.org/schema/bpmn-extension" targetNamespace="https://t/">
      <process id="p1"><task id="A" name="Feed pump"><extensionElements>
        <dexpi:element dexpiType="Pumping" identifier="A">${attribute}</dexpi:element>
      </extensionElements></task></process></definitions>`;
    const missing = async (attribute: string, dexpiVersion: '2.0' | '2.0.1', profileXmls: { name: string; xml: string }[]) => {
      const t = new BpmnToDexpiTransformer();
      await t.transform(bpmn(attribute), { strict: true, dexpiVersion, profileXmls });
      return t.lastCardinalityValidation!.errors.join('\n');
    };
    const profiles = [profile(extension('Pumping', method(1)))];
    for (const version of ['2.0', '2.0.1'] as const) {
      expect(await missing('', version, [])).not.toContain('Pumping.Method');
      expect(await missing('', version, profiles)).toContain('Pumping.Method');
      expect(await missing('<dexpi:data property="Method">centrifugal</dexpi:data>', version, profiles)).not.toContain('Pumping.Method');
    }
  }, 60_000);
});

describe('generator: a declared optional property the user requires', () => {
  const bpmn = (body: string, element = 'dexpiType="Pumping"') => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:dexpi="http://dexpi.org/schema/bpmn-extension" targetNamespace="https://t/">
    <process id="p1"><task id="A" name="Feed pump"><extensionElements>
      <dexpi:element ${element} identifier="A">${body}</dexpi:element>
    </extensionElements></task></process></definitions>`;
  const flagged = (name: string) => `<dexpi:data property="${name}" required="true">x</dexpi:data>`;
  const quantity = (name: string) => `<dexpi:components property="${name}" required="true"><dexpi:object type="Core/QualifiedValue"><dexpi:data property="Value">300</dexpi:data></dexpi:object></dexpi:components>`;
  const run = async (
    source: string,
    options: { dexpiVersion?: '2.0' | '2.0.1'; profileXmls?: { name: string; xml: string }[] } = {},
  ) => {
    const t = new BpmnToDexpiTransformer();
    const out = await t.transform(source, { ...options, strict: true, generateProfile: { source: 'a.profile.xml' } });
    const generated = t.lastGeneratedProfile!;
    const before = await DexpiProcessClassRegistry.loadDefault({ version: options.dexpiVersion, extensions: options.profileXmls });
    return { out, generated, strict: t, before, after: before.cloneAndMergeXml('a.profile.xml', generated.xml) };
  };
  const prop = (reg: DexpiProcessClassRegistry, cls: string, name: string) =>
    reg.getProperties(cls).find(p => p.name === name)!;
  const xsdErrors = async (xml: string) =>
    (await validateDexpiOutputXsd(xml, join(SCHEMA_DIR, 'DEXPI_XML_Schema.xsd'))).errors;

  it.each(['2.0', '2.0.1'] as const)('repeats the declaration with lower=1, and loading it requires the property (%s)', async dexpiVersion => {
    const { out, generated, before, after } = await run(bpmn(flagged('Method') + quantity('Temperature')), { dexpiVersion });
    expect(out).toContain('<Import prefix="Profile" source="a.profile.xml"/>');
    expect(generated.declarations).toBe(2);
    expect(generated.xml).toMatch(/<ClassExtension name="PumpingExtension"[^]*<CompositionProperty name="Temperature" lower="1"[^]*<DataProperty name="Method" lower="1"/);
    expect(await xsdErrors(generated.xml)).toEqual([]);
    for (const name of ['Method', 'Temperature']) {
      expect(prop(before, 'Pumping', name).lower).toBe(0);
      expect(prop(after, 'Pumping', name)).toEqual({ ...prop(before, 'Pumping', name), lower: 1 });
      expect(prop(after, 'Compressing', name).lower).toBe(prop(before, 'Compressing', name).lower);
    }
  });

  it('keeps types and unit bindings readable outside the standard models', async () => {
    const { generated } = await run(bpmn(flagged('Method') + quantity('Temperature')));
    expect(generated.xml).toContain('type="Core/PhysicalQuantities.TemperatureUnit"');
    expect(generated.xml).not.toMatch(/(type|parameter)="\//);
  });

  it('strict mode then reports other steps of the class without the property', async () => {
    const two = bpmn(flagged('Method')).replace('</process>', `<task id="B" name="Other"><extensionElements><dexpi:element dexpiType="Pumping" identifier="B"/></extensionElements></task></process>`);
    const errors = (await run(two)).strict.lastCardinalityValidation!.errors.filter(e => e.startsWith('Pumping.Method'));
    expect(errors).toHaveLength(1);
  });

  it('writes a property that a custom class inherits', async () => {
    const { generated, after } = await run(bpmn(flagged('Method'), 'dexpiType="BoosterPumping" customSuperType="Pumping"'));
    expect(generated.xml).toMatch(/<ConcreteClass name="BoosterPumping" superTypes="Process\/Process.Pumping">[^]*<DataProperty name="Method" lower="1"/);
    expect(prop(after, 'BoosterPumping', 'Method').lower).toBe(1);
    expect(prop(after, 'Pumping', 'Method').lower).toBe(0);
  });

  it('imports the loaded profile that declares the property, and is quiet once a profile requires it', async () => {
    const own = { name: 'my-site.xml', xml: `<Model name="s" uri="https://t/s">
      <Package name="Enumerations"><Enumeration name="Grade"><EnumerationLiteral name="Food"/></Enumeration></Package>
      <ClassExtension name="PumpingExtension" baseType="Process/Process.Pumping">
        <DataProperty name="Grade" lower="0" upper="1" isOrdered="false" isUnique="false"><DataTypeReference type="/Enumerations.Grade"/></DataProperty>
      </ClassExtension></Model>` };
    const first = await run(bpmn(flagged('Grade')), { profileXmls: [own] });
    expect(first.generated.xml).toContain('<Import prefix="my_site" source="my-site.xml"/>');
    expect(first.generated.xml).toContain('type="my_site/Enumerations.Grade"');
    expect(prop(first.after, 'Pumping', 'Grade').lower).toBe(1);
    const again = await run(bpmn(flagged('Grade')), { profileXmls: [own, { name: 'a.xml', xml: first.generated.xml }] });
    expect(again.generated.declarations).toBe(0);
  });

  it('writes nothing for what DEXPI requires already, or without the flag', async () => {
    expect((await run(bpmn(flagged('Method'), 'dexpiType="Compressing"'))).generated.declarations).toBe(0);
    expect((await run(bpmn(flagged('Method').replace(' required="true"', '')))).generated.declarations).toBe(0);
  });
});

describe('generator: profile as a DEXPI XML model', () => {
  const emitted = `<?xml version="1.0"?><Model name="x" uri="https://t/">
    <Object type="Process/Process.Pumping">
      <Data property="ImpellerDiameter"><Double>0.3</Double></Data>
      <Components property="Housing"><Object type="Core/QualifiedValue"/></Components>
    </Object>
    <Object type="Core/QualifiedValue">
      <Data property="Remark"><String>x</String></Data>
    </Object>
    <Object type="Process/ProcessModel">
      <Data property="Revision"><String>A</String></Data>
    </Object>
  </Model>`;

  it('extends known classes with ClassExtension and references them through the imports', () => {
    const reg = DexpiProcessClassRegistry.fromXmlSources(base());
    const { xml } = generateProfileFromDexpiXml(emitted, reg);
    expect(xml).toMatch(/<Model name="[A-Za-z_0-9]+" uri="[^"]+">/);
    expect(xml).toContain('<Import prefix="Core" source="https://data.dexpi.org/models/2.0.0/Core.xml"/>');
    expect(xml).toContain('<Import prefix="Process" source="https://data.dexpi.org/models/2.0.0/Process.xml"/>');
    // Packaged Process class, top-level Core class, top-level Process class.
    expect(xml).toContain('<ClassExtension name="PumpingExtension" baseType="Process/Process.Pumping">');
    expect(xml).toContain('<ClassExtension name="QualifiedValueExtension" baseType="Core/QualifiedValue">');
    expect(xml).toContain('<ClassExtension name="ProcessModelExtension" baseType="Process/ProcessModel">');
    // Never a re-declaration of a standard class.
    expect(xml).not.toMatch(/<ConcreteClass name="(Pumping|QualifiedValue|ProcessModel)"/);
    expect(xml).not.toContain('<Profile');
  });

  it('round-trips: a fresh registry loads the generated profile and the gaps close', () => {
    const reg = DexpiProcessClassRegistry.fromXmlSources(base());
    const { xml } = generateProfileFromDexpiXml(emitted, reg);
    const reloaded = DexpiProcessClassRegistry.fromXmlSources([...base(), { name: 'gen.xml', xml }]);
    expect(reloaded.mergeWarnings).toEqual([]);
    expect(reloaded.getProperties('Pumping').some(p => p.name === 'ImpellerDiameter')).toBe(true);
    expect(generateProfileFromDexpiXml(emitted, reloaded).declarations).toBe(0);
  });

  it('the generated Tennessee Eastman profile is valid against the official DEXPI 2.0 XSD', async () => {
    const t = new BpmnToDexpiTransformer();
    const out = await t.transform(TEP_BPMN, { processXml: PROCESS_XML, coreXml: CORE_XML });
    const reg = DexpiProcessClassRegistry.fromXmlSources(base());
    const { xml, classCount } = generateProfileFromDexpiXml(out, reg, { bpmnXml: TEP_BPMN });
    expect(classCount).toBeGreaterThan(0);
    const xsd = await validateDexpiOutputXsd(xml, join(SCHEMA_DIR, 'DEXPI_XML_Schema.xsd'));
    expect(xsd.errors, xsd.errors.slice(0, 5).join('\n')).toEqual([]);
    expect(xsd.valid).toBe(true);
  }, 60_000);
});

describe('exporter: profile imports', () => {
  const MINI_BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"
                  id="defs_1" targetNamespace="https://example.org/test">
  <bpmn:process id="proc_1">
    <bpmn:task id="task_1" name="Pump">
      <bpmn:extensionElements>
        <dexpi:element dexpiType="Pumping" identifier="P-101" uid="p101"/>
      </bpmn:extensionElements>
    </bpmn:task>
  </bpmn:process>
</bpmn:definitions>`;

  it('declares each profile after the Core and Process imports, with unique prefixes', async () => {
    const t = new BpmnToDexpiTransformer();
    const out = await t.transform(MINI_BPMN, {
      processXml: PROCESS_XML,
      coreXml: CORE_XML,
      profileImports: [
        { source: 'tep.profile.xml' },
        { prefix: 'Profile', source: 'other.profile.xml' },
        { prefix: 'my-site', source: 'https://example.org/site.xml' },
      ],
    });
    const core = out.indexOf('<Import prefix="Core"');
    const process = out.indexOf('<Import prefix="Process"');
    const profile = out.indexOf('<Import prefix="Profile" source="tep.profile.xml"/>');
    expect(core).toBeGreaterThan(-1);
    expect(process).toBeGreaterThan(core);
    expect(profile).toBeGreaterThan(process);
    expect(out).toContain('<Import prefix="Profile2" source="other.profile.xml"/>');
    expect(out).toContain('<Import prefix="my_site" source="https://example.org/site.xml"/>');
    // Still schema-valid with the extra imports.
    const xsd = await validateDexpiOutputXsd(out, join(SCHEMA_DIR, 'DEXPI_XML_Schema.xsd'));
    expect(xsd.valid, xsd.errors.slice(0, 3).join('\n')).toBe(true);
  });

  it('emits no profile import when none is requested', async () => {
    const t = new BpmnToDexpiTransformer();
    const out = await t.transform(MINI_BPMN, { processXml: PROCESS_XML, coreXml: CORE_XML });
    expect(out).not.toContain('prefix="Profile"');
  });
});
