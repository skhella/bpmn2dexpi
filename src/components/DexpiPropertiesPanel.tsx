import React from 'react';
import { Fold } from '../ui/Fold';
import type { DexpiElement, DexpiPort, DexpiStream } from '../dexpi/moddle';
import { DexpiProcessClassRegistry } from '../transformer/DexpiProcessClassRegistry';
import { findAllMaterialStatesContainers } from '../utils/materialContainers';
import { buildCanonicalScalarValue, readCanonicalScalar } from '../dexpi/moddle/qualifiedValue';
// Vite ?raw import — bundles Process.xml as a string at build time (no runtime fetch needed)
import processXmlRaw from '../../dexpi-schema-files/Process.xml?raw';
import coreXmlRaw from '../../dexpi-schema-files/Core.xml?raw';

// Build registry once at module load — synchronous, browser-safe. This is
// the *base* registry (Process.xml only); when the user has imported DEXPI
// Profiles, the panel rebuilds an augmented registry on demand via
// useStepClasses() below, so Profile-declared classes (e.g. BiologicalReactor)
// surface in the dexpiType dropdown alongside the standard DEXPI 2.0 classes.
// Guarded build: matches the pattern used in MaterialEditorPanel and
// MaterialLibraryPanel. If a future schema edit breaks fromXmlSources
// (unresolved supertype, malformed XML), this panel falls back to an
// empty registry instead of throwing at module-evaluation time and
// crashing the entire app on import.
const DEXPI_REGISTRY: DexpiProcessClassRegistry = (() => {
  try {
    return DexpiProcessClassRegistry.fromXmlSources([
      { name: 'Process.xml', xml: processXmlRaw },
      { name: 'Core.xml', xml: coreXmlRaw },
    ]);
  } catch (e) {
    console.warn('DexpiPropertiesPanel: schema registry build failed:', e);
    return DexpiProcessClassRegistry.empty();
  }
})();

/**
 * Look up whether a property is required (lower>=1) on a class via the
 * registry, and resolve where the requirement came from (DEXPI vs a loaded
 * Profile). Returns null when the property is optional or the class isn't
 * in the registry. Used by the attribute editors to lock the
 * "Required in generated Profile" checkbox in the bottom-right cell of
 * the four-quadrant rule:
 *   user box ☐ + DEXPI/Profile lower>=1 → cannot be unset; Profiles
 *                                          narrow but never loosen.
 */
type RequiredSource = { source: 'dexpi' | 'profile'; sourceName: string };
function lookupRequiredSource(
  registry: DexpiProcessClassRegistry,
  className: string,
  propName: string,
): RequiredSource | null {
  if (!registry.isValidClass(className)) return null;
  const props = registry.getProperties(className);
  const prop = props.find(p => p.name === propName);
  if (!prop || prop.lower < 1) return null;
  const declaringClass = registry.getClass(prop.declaredOn);
  const src = declaringClass?.sourceFile ?? '';
  if (src === 'Process.xml' || src === 'Core.xml') {
    return { source: 'dexpi', sourceName: src.replace(/\.xml$/, '') };
  }
  return { source: 'profile', sourceName: src || '(unknown profile)' };
}

/**
 * Properties the transformer auto-emits without the user needing to
 * supply a value. Used by the placeholder logic to AVOID creating empty
 * attribute rows for things that already get filled in at export time
 * (Identifier from BPMN id, Label from BPMN name, Source/Target from
 * sequence-flow topology, etc).
 *
 * Keep in sync with BpmnToDexpiTransformer.ts emission paths. Any property
 * the transformer auto-emits when emitting an instance of `className`
 * (or any of its supertypes — supertype walking is done by the lookup)
 * belongs in the class's set here.
 *
 * UNIVERSAL_AUTO_EMITTED applies to every emitted Object regardless of
 * class (Identifier from id, Label from name).
 */
const UNIVERSAL_AUTO_EMITTED = new Set<string>(['Identifier', 'Label']);
const CLASS_AUTO_EMITTED: Record<string, Set<string>> = {
  // ProcessStep: HierarchyLevel is set via the dedicated dropdown at the
  // top of the panel (which writes the dexpi:element.hierarchyLevel
  // attribute, then transformer.ts:2300 emits <Data property="HierarchyLevel">).
  // Filtering it out of the attribute-name dropdown prevents users from
  // entering it twice — once via the top dropdown and once via the
  // generic attribute editor — which would emit two <Data property=
  // "HierarchyLevel"> siblings on the same Object and violate DEXPI's
  // upper="1" cardinality. Inherited by every ProcessStep subclass via
  // the supertype walk in isAutoEmittedByTransformer.
  // Description is emitted from the element's native <bpmn:documentation>
  // (edited in the standard Documentation group of the properties panel),
  // so it is likewise kept out of the attribute editor.
  ProcessStep: new Set(['HierarchyLevel', 'Description']),
  EngineeringModel: new Set([
    'ExportDateTime', 'OriginatingSystemName',
    'OriginatingSystemVendorName', 'OriginatingSystemVersion',
    'ConceptualModel',
  ]),
  // Stream + every subclass auto-emit Source/Target from the BPMN
  // sourceRef/targetRef topology. (We can't walk to the abstract
  // ProcessConnection here because the transformer emits these on the
  // concrete subclass directly.)
  Stream: new Set(['Source', 'Target']),
  EnergyFlow: new Set(['Source', 'Target']),
  ThermalEnergyFlow: new Set(['Source', 'Target']),
  MechanicalEnergyFlow: new Set(['Source', 'Target']),
  ElectricalEnergyFlow: new Set(['Source', 'Target']),
  InformationFlow: new Set(['Source', 'Target']),

  // Ports get NominalDirection from BPMN port direction + ConnectorReference
  // from buildPortConnectorMap.
  MaterialPort: new Set(['NominalDirection', 'ConnectorReference']),
  EnergyPort: new Set(['NominalDirection', 'ConnectorReference']),
  InformationPort: new Set(['NominalDirection', 'ConnectorReference']),
  ThermalEnergyPort: new Set(['NominalDirection', 'ConnectorReference']),
  MechanicalEnergyPort: new Set(['NominalDirection', 'ConnectorReference']),
  ElectricalEnergyPort: new Set(['NominalDirection', 'ConnectorReference']),

  // Materials
  MaterialTemplate: new Set([
    'NumberOfMaterialComponents', 'NumberOfPhases', 'PhaseLabel', 'ListOfComponents',
  ]),
  ListOfMaterialComponents: new Set(['Component']),
  MaterialState: new Set(['Description', 'State']),

  // Placeholder slot emission for canonical measured-variable carriers
  QualifiedValue: new Set(['Value', 'DisplayText']),

  // Instrumentation: Description falls back to BPMN name. Subclasses inherit
  // this through the supertype walk that lookupAutoEmitted does.
  InstrumentationActivity: new Set(['Description']),
};

/**
 * Walk the supertype chain to determine whether `propName` is auto-emitted
 * by the transformer when emitting an instance of `className`. Returns
 * true for universal properties (Identifier/Label) and for properties
 * the transformer fills in on this class or any of its supertypes.
 */
function isAutoEmittedByTransformer(
  className: string,
  propName: string,
  registry: DexpiProcessClassRegistry,
): boolean {
  if (UNIVERSAL_AUTO_EMITTED.has(propName)) return true;
  const visited = new Set<string>();
  const walk = (cls: string): boolean => {
    if (visited.has(cls)) return false;
    visited.add(cls);
    if (CLASS_AUTO_EMITTED[cls]?.has(propName)) return true;
    const info = registry.getClass(cls);
    if (!info) return false;
    for (const st of info.superTypes) if (walk(st)) return true;
    return false;
  };
  return walk(className);
}

/**
 * Compute the data-kind required-but-not-auto-emitted properties for a
 * given className. These are the rows the attribute panel materialises
 * as empty placeholders so the user knows what they still need to fill
 * in (e.g. Compressing.Method). Reference/Composition kinds are excluded
 * — they don't fit the simple text-attribute UI.
 */
function computeRequiredPlaceholderProps(
  registry: DexpiProcessClassRegistry | null,
  className: string,
): string[] {
  if (!registry) return [];
  if (!registry.isValidClass(className)) return [];
  const out: string[] = [];
  for (const p of registry.getProperties(className)) {
    if (p.lower < 1) continue;
    if (p.kind !== 'data') continue;
    if (isAutoEmittedByTransformer(className, p.name, registry)) continue;
    out.push(p.name);
  }
  return out;
}

/**
 * Data-kind property names declared (or inherited) on `className`, with
 * transformer-auto-emitted ones (Identifier/Label/etc.) filtered out.
 * Drives the Name dropdown in the attribute editor — same UX shape as the
 * dexpiType class dropdown: schema-known options + a Custom escape hatch.
 * Loaded Profiles flow in through `registry.getProperties`, so any
 * Profile-declared property automatically widens the dropdown.
 */
function dataPropertyNamesForClass(
  registry: DexpiProcessClassRegistry | null,
  className: string,
): string[] {
  if (!registry || !registry.isValidClass(className)) return [];
  return registry
    .getProperties(className)
    .filter(p => p.kind === 'data')
    .filter(p => !isAutoEmittedByTransformer(className, p.name, registry))
    .map(p => p.name)
    .sort();
}

/**
 * Attribute Name + Value editor row.
 *
 * Mirrors the dexpiType dropdown UX one level down — for each attribute,
 *  - Name: <select> of schema-known data-property names for the wrapping
 *    class, plus a "— Custom..." option that switches to a free-text
 *    input. Falls back to a plain free-text input when the registry
 *    knows no class properties (e.g. unknown class, registry not loaded).
 *  - Value: when the chosen Name resolves to an Enumeration-typed property
 *    in the schema/Profile, a <select> of the enum literals + Custom
 *    fallback. Otherwise (primitive types, or Custom name), a plain
 *    free-text input — preserving the panel's current behavior for
 *    non-enum data.
 *
 * Custom-mode is held as local state per row so the Custom toggle survives
 * even when the typed value happens to coincide with a known literal /
 * property name. Initial mode is derived from the persisted value.
 */
export const AttributeNameValueRow: React.FC<{
  attr: { name?: string; value?: string };
  registry: DexpiProcessClassRegistry | null;
  className: string;
  onChange: (updates: { name?: string; value?: string }) => void;
  /** Optional content inserted between the Attribute and Value rows
   *  (e.g. the Stream editor's Attribute URI input). */
  betweenNameAndValue?: React.ReactNode;
}> = ({ attr, registry, className, onChange, betweenNameAndValue }) => {
  const knownNames = React.useMemo(
    () => dataPropertyNamesForClass(registry, className),
    [registry, className],
  );

  const valueLiterals = React.useMemo<string[] | null>(() => {
    if (!registry || !attr.name) return null;
    return registry.getEnumLiteralsForProperty(className, attr.name) ?? null;
  }, [registry, className, attr.name]);

  const [nameCustom, setNameCustom] = React.useState<boolean>(
    !!attr.name && knownNames.length > 0 && !knownNames.includes(attr.name),
  );
  const [valueCustom, setValueCustom] = React.useState<boolean>(
    !!attr.value && valueLiterals !== null && !valueLiterals.includes(attr.value),
  );

  // Re-derive when the wrapping class changes (different element selected),
  // so a row that was Custom on Reactor doesn't stay Custom when the user
  // jumps to a Compressor where the same name now is known. We don't depend
  // on attr.name/value here on purpose — those toggle interactively below.
  React.useEffect(() => {
    setNameCustom(!!attr.name && knownNames.length > 0 && !knownNames.includes(attr.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knownNames]);
  React.useEffect(() => {
    setValueCustom(!!attr.value && valueLiterals !== null && !valueLiterals.includes(attr.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueLiterals]);

  const handleNameSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (v === '__custom__') {
      setNameCustom(true);
      onChange({ name: '' });
    } else {
      setNameCustom(false);
      onChange({ name: v });
    }
  };

  const handleValueSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (v === '__custom__') {
      setValueCustom(true);
      onChange({ value: '' });
    } else {
      setValueCustom(false);
      onChange({ value: v });
    }
  };

  const showNameDropdown = knownNames.length > 0;
  const nameSelectValue = nameCustom
    ? '__custom__'
    : (attr.name && knownNames.includes(attr.name) ? attr.name : '');

  const showValueDropdown = valueLiterals !== null && !nameCustom;
  const valueSelectValue = valueCustom
    ? '__custom__'
    : (attr.value && valueLiterals && valueLiterals.includes(attr.value) ? attr.value : '');

  return (
    <>
      <label>
        Attribute:
        {showNameDropdown ? (
          <select value={nameSelectValue} onChange={handleNameSelect}>
            <option value="">-- Select --</option>
            {knownNames.map(n => (
              <option key={n} value={n}>{n}</option>
            ))}
            <option value="__custom__">— Custom...</option>
          </select>
        ) : (
          <input
            type="text"
            value={attr.name || ''}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        )}
        {showNameDropdown && nameCustom && (
          <input
            type="text"
            value={attr.name || ''}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Custom attribute name..."
            autoFocus
            style={{ marginTop: '4px' }}
          />
        )}
      </label>

      {betweenNameAndValue}

      <label>
        Value:
        {showValueDropdown ? (
          <select value={valueSelectValue} onChange={handleValueSelect}>
            <option value="">-- Select --</option>
            {valueLiterals!.map(lit => (
              <option key={lit} value={lit}>{lit}</option>
            ))}
            <option value="__custom__">— Custom...</option>
          </select>
        ) : (
          <input
            type="text"
            value={attr.value || ''}
            onChange={(e) => onChange({ value: e.target.value })}
          />
        )}
        {showValueDropdown && valueCustom && (
          <input
            type="text"
            value={attr.value || ''}
            onChange={(e) => onChange({ value: e.target.value })}
            placeholder="Custom value..."
            autoFocus
            style={{ marginTop: '4px' }}
          />
        )}
      </label>
    </>
  );
};

/**
 * Unit editor for a measurement attribute.
 *
 * When the attribute's property name is bound to a PhysicalQuantities unit
 * enumeration in the schema/Profile (resolved via
 * `registry.getUnitEnumLiteralsForProperty`), the unit is chosen from a
 * `<select>` of that enum's literals plus a "— Custom..." fallback — the same
 * picker the qualifier dropdowns use, satisfying the reference-target-class
 * dimension by construction. A custom token (or any token authored for a
 * property with no unit binding, e.g. a project extension) stays as a free-text
 * input and is resolved — or fail-closed flagged — schema-side on export.
 *
 * There is no Unit-URI field: the non-conformant `UnitReference` Data child was
 * removed (D6). A unit is a `DataReference` to a real enum literal or nothing.
 */
const UnitField: React.FC<{
  attr: { name?: string; unit?: string };
  registry: DexpiProcessClassRegistry | null;
  className: string;
  onChange: (unit: string) => void;
}> = ({ attr, registry, className, onChange }) => {
  const literals = React.useMemo(() => {
    if (!attr.name || !registry || !registry.isValidClass(className)) return null;
    const ls = registry.getUnitEnumLiteralsForProperty(className, attr.name);
    return ls && ls.length > 0 ? ls : null;
  }, [attr.name, registry, className]);

  const [custom, setCustom] = React.useState<boolean>(
    !!attr.unit && literals !== null && !literals.includes(attr.unit));

  React.useEffect(() => {
    setCustom(!!attr.unit && literals !== null && !literals.includes(attr.unit));
  }, [attr.unit, literals]);

  // No bound enum (project-extension property, or registry doesn't know the
  // class): plain free-text token, resolved globally / fail-closed on export.
  if (literals === null) {
    return (
      <label>
        Unit:
        <input
          type="text"
          value={attr.unit || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. KilogramPerHour, DegreeCelsius"
        />
      </label>
    );
  }

  const selectValue = custom ? '__custom__' : (attr.unit || '');
  return (
    <label>
      Unit:
      <select
        value={selectValue}
        onChange={(e) => {
          if (e.target.value === '__custom__') { setCustom(true); return; }
          setCustom(false);
          onChange(e.target.value);
        }}
      >
        <option value="">-- Select Unit --</option>
        {literals.map(u => <option key={u} value={u}>{u}</option>)}
        <option value="__custom__">— Custom...</option>
      </select>
      {custom && (
        <input
          type="text"
          value={attr.unit || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="custom unit token (flagged on export if it resolves to no literal)"
          autoFocus
          style={{ marginTop: '4px' }}
        />
      )}
    </label>
  );
};

/**
 * Read ProcessStep attributes from a moddle `dexpi:Element`, supporting
 * BOTH the legacy flat `<dexpi:attribute>` shape AND the canonical-carrier
 * shape (`<dexpi:data property="X">v</dexpi:data>` for plain attrs and
 * `<dexpi:components property="X"><dexpi:object type="Core/QualifiedValue">…
 * </dexpi:object></dexpi:components>` for measurement attrs).
 *
 * Canonical shape mirrors what MaterialComponent and Stream already use;
 * this reader brings ProcessStep onto the same convention. Legacy reads
 * are still supported so older saves continue to load — the canonical
 * shape wins when both forms exist on the same element (transition state).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readAttributesFromDexpiElement(dexpiElement: any): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];

  // Canonical: flat data carriers (enum literals, boolean flags, simple strings).
  const dataChildren = Array.isArray(dexpiElement.data) ? dexpiElement.data : [];
  for (const d of dataChildren) {
    const propName = d.property ?? d.$attrs?.property ?? '';
    const body = d.body ?? d.$body ?? d._ ?? '';
    if (!propName) continue;
    out.push({ name: propName, value: String(body) });
  }

  // Canonical: composition carriers with QualifiedValue inner — measurement
  // attrs with optional Value+Unit+Provenance+Range+Scope+UnitReference and
  // an optional References>QuantityKindReference sibling for the attribute URI.
  const componentsChildren = Array.isArray(dexpiElement.components) ? dexpiElement.components : [];
  for (const carrier of componentsChildren) {
    const propName = carrier.property ?? carrier.$attrs?.property ?? '';
    if (!propName) continue;
    const objs = carrier.objects ?? carrier.$children ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const qv = (Array.isArray(objs) ? objs : []).find((o: any) =>
      (o.$type || '').toLowerCase().includes('object') &&
      (o.type === 'Core/QualifiedValue' || o.$attrs?.type === 'Core/QualifiedValue')
    );
    if (!qv) continue;
    const qvData = Array.isArray(qv.data) ? qv.data : (qv.$children ?? []);
    // Value + Unit come from the canonical nested PhysicalQuantity carrier
    // (with a legacy flat Value/Unit fallback). The non-conformant
    // UnitReference Data child is no longer read or written (D6).
    const { value: scalarValue, unit } = readCanonicalScalar(qvData);
    const value = scalarValue;
    let scope: string | undefined;
    let range: string | undefined;
    let provenance: string | undefined;
    for (const dc of qvData) {
      const dp = dc.property ?? dc.$attrs?.property;
      const dv = (dc.body ?? dc.$body ?? '').toString().trim();
      if (dp === 'Scope') scope = dv;
      else if (dp === 'Range') range = dv;
      else if (dp === 'Provenance') provenance = dv;
    }
    let nameUri: string | undefined;
    const qvRefs = Array.isArray(qv.references) ? qv.references : [];
    for (const r of qvRefs) {
      const rp = r.property ?? r.$attrs?.property;
      if (rp === 'QuantityKindReference') {
        nameUri = r.objects ?? r.uidRef ?? r.$attrs?.objects ?? r.$attrs?.uidRef;
        break;
      }
    }
    const required = carrier.required === true || carrier.$attrs?.required === 'true';
    out.push({
      name: propName,
      value,
      ...(unit !== undefined ? { unit } : {}),
      ...(nameUri !== undefined ? { nameUri } : {}),
      ...(scope !== undefined ? { scope } : {}),
      ...(range !== undefined ? { range } : {}),
      ...(provenance !== undefined ? { provenance } : {}),
      ...(required ? { required: true } : {}),
    });
  }

  return out;
}

/**
 * Convert the panel's attribute-array view into canonical-carrier moddle
 * children. Returns `{ data, components }` for assignment onto a moddle
 * `dexpi:Element`.
 *
 * Kind dispatch is **schema-driven**: each attribute's declared kind comes
 * from `registry.getProperties(className)`. Schema-data → flat
 * `<dexpi:data property="X">v</dexpi:data>`; schema-composition →
 * QualifiedValue-shaped `<dexpi:components property="X"><dexpi:object
 * type="Core/QualifiedValue">…</dexpi:object></dexpi:components>` carrier
 * (same canonical-extension shape streams + MaterialComponent emit).
 *
 * For project-extension property names the registry doesn't declare (custom
 * authoring beyond Process.xml's vocabulary), kind falls back to a presence
 * heuristic — any unit / URI / scope-range-provenance metadata implies the
 * author intended a measurement. The heuristic only fires on unknown
 * names; schema-declared dispatch is the primary path.
 *
 * Empty rows (no name or no value) are dropped silently.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function attrsToCanonicalCarriers(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  attrs: any[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  moddle: any,
  registry: DexpiProcessClassRegistry | null,
  className: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): { data: any[]; components: any[] } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const components: any[] = [];
  const buildData = (property: string, body: string) =>
    moddle.create('dexpi:Data', { property, body });

  // Schema-driven kind lookup. Map property name → declared kind from the
  // registry. Empty when the registry doesn't know the class (e.g. custom-
  // typed steps falling back to heuristics until a Profile is loaded).
  const declaredKindByName = new Map<string, 'data' | 'composition' | 'reference'>();
  if (registry && registry.isValidClass(className)) {
    for (const p of registry.getProperties(className)) {
      declaredKindByName.set(p.name, p.kind);
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const resolveKind = (attr: any): 'data' | 'composition' => {
    const declared = declaredKindByName.get(attr.name);
    if (declared === 'composition') return 'composition';
    if (declared === 'data' || declared === 'reference') return 'data';
    // Unknown property name (project-extension). Fall back to a presence
    // heuristic — any measurement-oriented metadata implies the author
    // intended a QualifiedValue carrier. Pure flat name+value emits as
    // a Data carrier.
    return (attr.unit || attr.nameUri ||
            attr.scope || attr.range || attr.provenance) ? 'composition' : 'data';
  };

  for (const attr of attrs) {
    if (!attr?.name || !attr?.value) continue;
    if (resolveKind(attr) === 'data') {
      data.push(buildData(attr.name, attr.value));
      continue;
    }
    // Composition carrier with QV inner — same canonical-extension shape
    // streams + MaterialComponent already emit. The unit-bearing Value is
    // wrapped in the nested PhysicalQuantity carrier (canonical everywhere);
    // the non-conformant UnitReference Data child is no longer emitted (D6).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const qvData: any[] = [
      buildCanonicalScalarValue(moddle, attr.value, attr.unit),
      // DisplayText (lower=1 on Core/QualifiedValue per Core.xml). Derive
      // deterministically from value + unit so the cardinality validator
      // stays clean on emit. Same convention transformer.ts and the
      // MaterialComponent path already use.
      buildData('DisplayText', attr.unit ? `${attr.value} ${attr.unit}` : attr.value),
    ];
    if (attr.scope) qvData.push(buildData('Scope', attr.scope));
    if (attr.range) qvData.push(buildData('Range', attr.range));
    if (attr.provenance) qvData.push(buildData('Provenance', attr.provenance));
    const qvObjectProps: Record<string, unknown> = {
      type: 'Core/QualifiedValue',
      data: qvData,
    };
    if (attr.nameUri) {
      qvObjectProps.references = [
        moddle.create('dexpi:References', {
          property: 'QuantityKindReference',
          objects: attr.nameUri,
        }),
      ];
    }
    const carrierProps: Record<string, unknown> = {
      property: attr.name,
      objects: [moddle.create('dexpi:Object', qvObjectProps)],
    };
    if (attr.required) carrierProps.required = true;
    components.push(moddle.create('dexpi:Components', carrierProps));
  }
  return { data, components };
}

/**
 * Map a BPMN-side `<dexpi:stream streamType="...">` discriminator to the
 * DEXPI class the transformer emits for it. Mirrors the same map in
 * BpmnToDexpiTransformer.streamTypeToDexpiClass and DexpiProfileGenerator's
 * own copy — keeping it inline here lets the panel resolve a stream's
 * className without an additional cross-module dependency.
 */
function streamTypeToDexpiClassName(streamType: string | null | undefined): string {
  switch (streamType) {
    case 'ThermalEnergyFlow':    return 'ThermalEnergyFlow';
    case 'MechanicalEnergyFlow': return 'MechanicalEnergyFlow';
    case 'ElectricalEnergyFlow': return 'ElectricalEnergyFlow';
    case 'EnergyFlow':           return 'EnergyFlow';
    case 'InformationFlow':      return 'InformationFlow';
    default:                     return 'Stream';
  }
}

/**
 * Names that are concrete classes in the registry but should NOT appear in
 * the *task* dexpiType dropdown — they're either non-step classes (ports,
 * flows, templates), or have dedicated event mappings that bypass tasks
 * (Source/Sink → StartEvent/EndEvent per the representation methodology).
 */
const NON_TASK_CLASSES = new Set<string>([
  'MaterialPort', 'EnergyPort', 'InformationPort', 'ThermalEnergyPort',
  'MechanicalEnergyPort', 'ElectricalEnergyPort', 'MaterialFlow', 'EnergyFlow',
  'ElectricalEnergyFlow', 'MechanicalEnergyFlow', 'ThermalEnergyFlow',
  'InformationFlow', 'InformationVariant', 'MaterialTemplate', 'MaterialState',
  'MaterialStateType', 'ListOfMaterialComponents', 'MaterialComponent',
  'PureMaterialComponent', 'CustomMaterialComponent', 'Composition',
  'ProcessModel', 'Stream', 'Source', 'Sink',
]);

function filterTaskClasses(allConcrete: string[]): string[] {
  return allConcrete.filter(c => !NON_TASK_CLASSES.has(c));
}

/** Default class list (no Profiles loaded) — derived from Process.xml only. */
const STEP_CLASSES = filterTaskClasses(DEXPI_REGISTRY.concreteClasses());

interface DexpiPropertiesPanelProps {
  element: any;
  modeler: any;
  /**
   * DEXPI Profiles loaded in the current session. When non-empty, the
   * dexpiType dropdown is augmented with Profile-declared concrete
   * classes so users can pick (e.g.) BiologicalReactor without having
   * to fall through the Custom / external RDL escape hatch. The base
   * Process.xml registry is the static fallback when this prop is
   * undefined or empty.
   */
  loadedProfiles?: { name: string; xml: string }[];
}


export const DexpiPropertiesPanel: React.FC<DexpiPropertiesPanelProps> = ({ element, modeler, loadedProfiles }) => {
  // Full registry: Process.xml + Core.xml + any loaded Profiles. Used both
  // for the dropdown class list AND for the required-flag lookup that the
  // step-attribute editor consults to lock the checkbox when a property is
  // already DEXPI/Profile-required (the bottom-right cell of the four-
  // quadrant rule).
  const augmentedRegistry = React.useMemo<DexpiProcessClassRegistry | null>(() => {
    try {
      return DexpiProcessClassRegistry.fromXmlSources([
        { name: 'Process.xml', xml: processXmlRaw },
        { name: 'Core.xml',    xml: coreXmlRaw },
        ...(loadedProfiles ?? []),
      ], { strictSupertypes: false });
    } catch {
      return null;
    }
  }, [loadedProfiles]);

  const dropdownClasses = React.useMemo<string[]>(() => {
    if (!augmentedRegistry) return STEP_CLASSES;
    if (!loadedProfiles || loadedProfiles.length === 0) return STEP_CLASSES;
    try {
      return filterTaskClasses(augmentedRegistry.concreteClasses());
    } catch {
      return STEP_CLASSES;
    }
  }, [augmentedRegistry, loadedProfiles]);
  // Likewise, broaden the "is custom?" check so a Profile-declared class
  // is recognized as standard rather than triggering the Custom-type UI.
  const isKnownClass = React.useCallback((name: string): boolean => {
    if (DEXPI_REGISTRY.isValidClass(name)) return true;
    if (loadedProfiles) {
      for (const p of loadedProfiles) {
        // Cheap textual match avoids rebuilding the full registry just to
        // test class membership; sufficient because Profile XML class names
        // appear as `name="..."` attributes on ConcreteClass / AbstractClass.
        const re = new RegExp(`<(?:Concrete|Abstract)Class[^>]*\\bname="${name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}"`);
        if (re.test(p.xml)) return true;
      }
    }
    return false;
  }, [loadedProfiles]);
  const [dexpiType, setDexpiType] = React.useState<string>('');
  const [identifier, setIdentifier] = React.useState<string>('');
  const [uid, setUid] = React.useState<string>('');
  const [customUri, setCustomUri] = React.useState<string>('');
  const [customSuperType, setCustomSuperType] = React.useState<string>('');
  const [elementName, setElementName] = React.useState<string>('');
  const [ports, setPorts] = React.useState<DexpiPort[]>([]);
  const [hasData, setHasData] = React.useState<boolean>(false);
  const [isCustomType, setIsCustomType] = React.useState<boolean>(false);
  const [customTypeName, setCustomTypeName] = React.useState<string>('');

  React.useEffect(() => {
    if (element) {
      const businessObject = element.businessObject;
      const extensionElements = businessObject.extensionElements;
      
      // Look for dexpiElement and portsContainer if extensionElements exist
      let dexpiElement: any = undefined;
      let portsContainer: any = undefined;
      let p: any[] = [];
      
      if (extensionElements && extensionElements.values) {
        // Look for dexpi:Element with various possible type names
        dexpiElement = extensionElements.values.find(
          (e: any) => {
            const type = e.$type || '';
            return type === 'dexpi:Element' || 
                   type === 'dexpi:element' || 
                   type.toLowerCase().includes('element');
          }
        );
        
        // Also look for legacy <ports> container (not dexpi:Element)
        portsContainer = extensionElements.values.find(
          (e: any) => {
            const type = (e.$type || '').toLowerCase();
            return type === 'ports' || 
                   type.includes('ports') || 
                   e.port !== undefined ||
                   (e.$instanceOf && e.$instanceOf('ports'));
          }
        );
        
        // Extract ports if we have dexpiElement or portsContainer
        if (dexpiElement || portsContainer) {
          setHasData(true);
          
          if (dexpiElement) {
            p = dexpiElement.ports || [];
            if (typeof dexpiElement.get === 'function') {
              p = dexpiElement.get('ports') || p;
            }
          }
          
          // If no ports from dexpiElement, try portsContainer
          if (p.length === 0 && portsContainer) {
            // Try multiple ways to access port children
            if (Array.isArray(portsContainer.port)) {
              p = portsContainer.port;
            } else if (portsContainer.port) {
              p = [portsContainer.port];
            }
            
            if (p.length === 0 && portsContainer.$children) {
              p = portsContainer.$children.filter((child: any) => 
                child.$type && (child.$type === 'port' || child.$type.toLowerCase().includes('port'))
              );
            }
            
            if (p.length === 0 && typeof portsContainer.get === 'function') {
              p = portsContainer.get('port') || [];
            }
            
            if (p.length > 0) {
              // Normalize legacy format ports
              p = p.map((legacyPort: any) => {
                // Normalize direction: Input/Output → Inlet/Outlet for consistency
                let direction = legacyPort.direction || 'Inlet';
                if (direction === 'Input') direction = 'Inlet';
                if (direction === 'Output') direction = 'Outlet';
                
                const normalized = {
                  portId: `${businessObject.id}_${legacyPort.name || legacyPort.label}`,
                  name: legacyPort.name || legacyPort.label || 'Unnamed',
                  portType: legacyPort.type || legacyPort.portType || 'MaterialPort',
                  direction: direction,
                  anchorSide: legacyPort.anchorSide || 'left',
                  anchorOffset: legacyPort.anchorOffset || 0.5,
                  _legacy: true,
                  _originalId: legacyPort.id
                };
                return normalized;
              });
            }
          }
        } else {
          setHasData(false);
        }
      } else {
        setHasData(false);
      }
      
      // Extract properties - runs for ALL elements
      let dtype = dexpiElement?.dexpiType || dexpiElement?.type || '';
      // Display exactly what the export uses (explicit identifier, else the
      // BPMN element id) — falling back to the name here showed the same
      // class-named "identifier" on every step of that class, which never
      // matched the exported value.
      const ident = dexpiElement?.identifier || dexpiElement?.id || businessObject.id || '';
      const u = dexpiElement?.uid || businessObject.id || '';
      
      // Auto-detect DEXPI type if not already set
      if (!dtype) {
        if (element.type === 'bpmn:StartEvent') {
          const isPortProxy = element.parent && 
            (element.parent.type === 'bpmn:SubProcess' || element.parent.type === 'bpmn:Process') &&
            portsContainer;
          if (!isPortProxy) {
            dtype = 'Source';
          }
        } else if (element.type === 'bpmn:EndEvent') {
          const isPortProxy = element.parent && 
            (element.parent.type === 'bpmn:SubProcess' || element.parent.type === 'bpmn:Process') &&
            portsContainer;
          if (!isPortProxy) {
            dtype = 'Sink';
          }
        } else if (element.type === 'bpmn:SubProcess') {
          // Try name-based inference for subprocesses too
          dtype = 'ProcessStep';
        } else if (element.type === 'bpmn:Task' || element.type.includes('Task')) {
          // No dexpiType annotation on this task — fall back to the generic
          // ProcessStep, mirroring the transformer's behaviour. Inferring a
          // specific subclass from BPMN fill colour or data-association
          // topology would be guessing: colour is a presentation attribute,
          // not semantic, and the "data-out without data-in" pattern is a
          // TEP-specific instrumentation shape that doesn't generalise (a
          // CalculatingProcessVariable consumes inputs and produces outputs;
          // a regular ProcessStep may emit a DataObject without consuming
          // one). The user picks a specific class via the dropdown; the
          // renderer's applyDexpiTypeColor() then paints the right colour
          // from the chosen type — the canonical type→colour direction.
          dtype = 'ProcessStep';
        }
      }
      
      setDexpiType(dtype);
      setIdentifier(ident);
      setUid(u);
      setCustomUri(dexpiElement?.customUri || '');
      setCustomSuperType(dexpiElement?.customSuperType || '');
      // Detect if loaded type is a custom (non-DEXPI) type
      const isCustom = !!dtype && !isKnownClass(dtype) && dtype !== 'Source' && dtype !== 'Sink';
      setIsCustomType(isCustom);
      setCustomTypeName(isCustom ? dtype : '');
      setElementName(businessObject.name || '');
      setPorts(Array.isArray(p) ? p : []);
    }
  }, [element]);

  const updateDexpiElement = (updates: Partial<DexpiElement>) => {
    if (!modeler || !element) return;

    const modeling = modeler.get('modeling');
    const moddle = modeler.get('moddle');
    const businessObject = element.businessObject;

    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = moddle.create('bpmn:ExtensionElements');
    }

    let dexpiElement = extensionElements.values?.find(
      (e: any) => e.$type === 'dexpi:Element'
    );

    if (!dexpiElement) {
      dexpiElement = moddle.create('dexpi:Element');
      if (!extensionElements.values) {
        // eslint-disable-next-line react-hooks/immutability
        extensionElements.values = [];
      }
      extensionElements.values.push(dexpiElement);
    }

    Object.assign(dexpiElement, updates);

    modeling.updateProperties(element, {
      extensionElements
    });
    
    // Trigger visual update if dexpiType changed
    if (updates.dexpiType) {
      const eventBus = modeler.get('eventBus');
      
      // Force a redraw by firing element.changed event
      eventBus.fire('element.changed', { element });
    }
  };

  const handleDexpiTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newType = e.target.value;
    if (newType === '__custom__') {
      setIsCustomType(true);
      setCustomTypeName('');
      setCustomSuperType('');
    } else {
      setIsCustomType(false);
      setCustomTypeName('');
      setCustomSuperType('');
      setDexpiType(newType);

      // Auto-fill the identifier with a class-based token that is unique
      // across the diagram (Evaporating, Evaporating2, ...) — two steps of
      // the same class must not export the same Identifier. Only when the
      // current identifier is still an automatic value; a user-entered one
      // is never touched.
      const identifierIsAuto =
        !identifier ||
        identifier === element.businessObject.id ||
        identifier === dexpiType ||
        (!!dexpiType && new RegExp(`^${dexpiType}\\d+$`).test(identifier));
      let identifierUpdate: { identifier?: string } = {};
      if (identifierIsAuto && newType !== 'ProcessStep') {
        const registry = modeler.get('elementRegistry');
        const taken = new Set<string>();
        registry.getAll().forEach((el: any) => {
          if (el === element || el.id === element.id) return;
          const bo = el.businessObject;
          const vals = bo?.extensionElements?.values;
          const de = Array.isArray(vals)
            ? vals.find((v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element')
            : undefined;
          // Same derivation the panel displays: explicit identifier first,
          // then the name fallback, then the BPMN id.
          const eff = de?.identifier || bo?.name || bo?.id;
          if (eff) taken.add(String(eff));
        });
        let next = newType;
        if (taken.has(next)) {
          let n = 2;
          while (taken.has(`${newType}${n}`)) n++;
          next = `${newType}${n}`;
        }
        setIdentifier(next);
        identifierUpdate = { identifier: next };
      }
      updateDexpiElement({ dexpiType: newType, ...identifierUpdate, customUri: undefined, customSuperType: undefined });

      // Auto-fill element name with the DEXPI type if name is empty or still generic
      const isGenericName = !elementName ||
        elementName === 'ProcessStep' ||
        elementName === dexpiType ||  // was previously auto-filled
        element.businessObject.name === element.businessObject.id; // BPMN default
      if (isGenericName && newType !== 'ProcessStep') {
        const modeling = modeler.get('modeling');
        modeling.updateProperties(element, { name: newType });
        setElementName(newType);
      }
    }
  };

  const handleCustomTypeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomTypeName(val);
    setDexpiType(val);
    updateDexpiElement({ dexpiType: val });
  };

  const handleUidChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newUid = e.target.value;
    setUid(newUid);
    updateDexpiElement({ uid: newUid });
  };

  // Row key of the port just added: its row starts open.
  const [addedPort, setAddedPort] = React.useState('');
  const addPort = () => {
    const moddle = modeler.get('moddle');
    const newPort = moddle.create('dexpi:Port', {
      portId: `port-${Date.now()}`,
      name: `Port ${ports.length + 1}`,
      portType: 'MaterialPort',
      direction: 'Inlet',
      anchorSide: 'left',
      anchorOffset: 0.5
    });

    const updatedPorts = [...ports, newPort];
    setPorts(updatedPorts);
    updateDexpiElement({ ports: updatedPorts });
  };

  const removePort = (portId: string) => {
    const updatedPorts = ports.filter(p => p.portId !== portId);
    setPorts(updatedPorts);
    updateDexpiElement({ ports: updatedPorts });
  };

  const updatePort = (portId: string, updates: Partial<DexpiPort>) => {
    // Capture the existing port's name before applying the update, so we can
    // cascade a rename into any SequenceFlow labels that encode this port's
    // name. The label is the contract DexpiRenderer uses to anchor connection
    // endpoints to specific ports (DexpiRenderer.ts ~466), so leaving stale
    // labels behind after a rename also misroutes the port anchoring.
    const portBeingUpdated = ports.find(p => p.portId === portId);
    const oldPortName = portBeingUpdated?.name;
    const updatedPorts = ports.map(p => {
      if (p.portId === portId) {
        // Check if this is a legacy port
        if ((p as any)._legacy) {
          // For legacy ports, update the original port object directly
          // Don't create new moddle objects
          return {
            ...p,
            ...updates
          };
        } else {
          // For dexpi:Port objects, create proper moddle instance.
          // data / references / components are the canonical-carrier slots
          // for port-level DEXPI attributes (Identifier, Label,
          // PersistentIdentifiers, MaterialTemplateReference, …) — forwarded
          // through every recreate so attribute edits authored via the
          // PortAttributesSection persist across updates to other fields.
          const moddle = modeler.get('moddle');
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const u = updates as any;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const pAny = p as any;
          const updatedPort = moddle.create('dexpi:Port', {
            portId: updates.portId !== undefined ? updates.portId : p.portId,
            name: updates.name !== undefined ? updates.name : p.name,
            portType: updates.portType !== undefined ? updates.portType : p.portType,
            direction: updates.direction !== undefined ? updates.direction : p.direction,
            anchorSide: updates.anchorSide !== undefined ? updates.anchorSide : p.anchorSide,
            anchorOffset: updates.anchorOffset !== undefined ? updates.anchorOffset : p.anchorOffset,
            anchorX: updates.anchorX !== undefined ? updates.anchorX : p.anchorX,
            anchorY: updates.anchorY !== undefined ? updates.anchorY : p.anchorY,
            subReference: updates.subReference !== undefined ? updates.subReference : pAny.subReference,
            superReference: updates.superReference !== undefined ? updates.superReference : pAny.superReference,
            data: u.data !== undefined ? u.data : pAny.data,
            references: u.references !== undefined ? u.references : pAny.references,
            components: u.components !== undefined ? u.components : pAny.components,
          });
          return updatedPort;
        }
      }
      return p;
    });
    setPorts(updatedPorts);
    
    // For legacy ports, we need to update them differently
    const hasLegacyPorts = updatedPorts.some((p: any) => p._legacy);
    if (hasLegacyPorts) {
      // Update legacy ports in the extensionElements directly
      const modeling = modeler.get('modeling');
      const businessObject = element.businessObject;
      let extensionElements = businessObject.extensionElements;
      
      if (!extensionElements) {
        const moddle = modeler.get('moddle');
        extensionElements = moddle.create('bpmn:ExtensionElements');
      }
      
      // Find or create ports container
      let portsContainer = extensionElements.values?.find((e: any) => {
        const type = (e.$type || '').toLowerCase();
        return type === 'ports' || type.includes('ports') || e.port !== undefined;
      });
      
      if (!portsContainer) {
        const moddle = modeler.get('moddle');
        portsContainer = moddle.create('ports');
        // eslint-disable-next-line react-hooks/immutability
        extensionElements.values = extensionElements.values || [];
        extensionElements.values.push(portsContainer);
      }
      
      // Update the ports in the container, removing the normalized fields
      const legacyPorts = updatedPorts.map((p: any) => {
        if (p._legacy) {
          // Convert back to legacy format
          return {
            $type: 'port',
            id: p._originalId || p.portId,
            name: p.name,
            type: p.portType,
            direction: p.direction,
            label: p.name,
            anchorSide: p.anchorSide,
            anchorOffset: p.anchorOffset
          };
        }
        return p;
      });
      
      portsContainer.port = legacyPorts.filter((p: any) => p.$type === 'port');
      
      modeling.updateProperties(element, {
        extensionElements
      });
    } else {
      updateDexpiElement({ ports: updatedPorts });
    }

    // Cascade a port rename into every SequenceFlow label that encodes the
    // old name. Labels follow one of two shapes ("Src - Tgt" or
    // "Src - Stream N - Tgt"); the first token is the source-side port name
    // and the last token is the target-side. Rewrite whichever end belongs
    // to this element. DexpiRenderer parses these labels to anchor connection
    // endpoints to specific ports, so the label is also the implicit
    // identifier — leaving it stale breaks port anchoring after rename.
    if (
      updates.name !== undefined &&
      oldPortName !== undefined &&
      updates.name !== oldPortName
    ) {
      const elementRegistry = modeler.get('elementRegistry');
      const modeling = modeler.get('modeling');
      const elementId = element.businessObject.id;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const touchingFlows = elementRegistry.filter((el: any) =>
        el.type === 'bpmn:SequenceFlow' &&
        (el.source?.id === elementId || el.target?.id === elementId)
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const conn of touchingFlows as any[]) {
        const bo = conn.businessObject;
        const currentName = (bo.name || '').trim();
        if (!currentName) continue;
        const parts = currentName.split(' - ').map((s: string) => s.trim());
        if (parts.length < 2) continue;
        const lastIdx = parts.length - 1;
        let changed = false;
        if (conn.source?.id === elementId && parts[0] === oldPortName) {
          parts[0] = updates.name;
          changed = true;
        }
        if (conn.target?.id === elementId && parts[lastIdx] === oldPortName) {
          parts[lastIdx] = updates.name;
          changed = true;
        }
        if (changed) {
          modeling.updateProperties(conn, { name: parts.join(' - ') });
        }
      }
    }
  };

  const isPortConnected = (port: DexpiPort): boolean => {
    const businessObject = element.businessObject;
    const elementId = businessObject.id;
    
    // Check for InformationPorts with data associations
    if (port.portType === 'InformationPort') {
      if (port.direction === 'Outlet' && businessObject.dataOutputAssociations?.length > 0) {
        return true;
      }
      if (port.direction === 'Inlet' && businessObject.dataInputAssociations?.length > 0) {
        return true;
      }
    }
    
    // Check for other ports with sequence flows
    const elementRegistry = modeler.get('elementRegistry');
    const connections = elementRegistry.filter((el: any) => {
      if (el.type !== 'bpmn:SequenceFlow') return false;
      const bo = el.businessObject;
      return bo.sourceRef?.id === elementId || bo.targetRef?.id === elementId;
    });
    
    for (const conn of connections) {
      const bo = conn.businessObject;
      const streamName = bo.name || '';
      const parts = streamName.split(' - ').map((p: string) => p.trim());
      let sourcePortName = '';
      let targetPortName = '';
      
      if (parts.length === 2) {
        [sourcePortName, targetPortName] = parts;
      } else if (parts.length === 3) {
        [sourcePortName, , targetPortName] = parts;
      }
      
      const isSourcePort = (bo.sourceRef?.id === elementId && port.name === sourcePortName && port.direction === 'Outlet');
      const isTargetPort = (bo.targetRef?.id === elementId && port.name === targetPortName && port.direction === 'Inlet');
      
      if (isSourcePort || isTargetPort) {
        return true;
      }
    }
    
    return false;
  };

  if (!element) {
    return <div className="dexpi-properties-panel">Select an element to view properties</div>;
  }

  const elementType = element.type;
  const isDexpiElement = elementType === 'bpmn:Task' || 
                         elementType === 'bpmn:SubProcess' ||
                         elementType === 'bpmn:ServiceTask' ||
                         elementType === 'bpmn:UserTask' ||
                         elementType === 'bpmn:ScriptTask' ||
                         elementType === 'bpmn:ManualTask' ||
                         elementType === 'bpmn:BusinessRuleTask' ||
                         elementType === 'bpmn:SendTask' ||
                         elementType === 'bpmn:ReceiveTask' ||
                         elementType === 'bpmn:CallActivity' ||
                         elementType === 'bpmn:StartEvent' || 
                         elementType === 'bpmn:EndEvent' ||
                         elementType === 'bpmn:IntermediateThrowEvent' ||
                         elementType === 'bpmn:IntermediateCatchEvent';

  if (!isDexpiElement) {
    if (elementType === 'bpmn:DataObjectReference' || elementType === 'bpmn:DataObject') {
      const name = element.businessObject?.name || '';
      const isConnected = (element.incoming?.length ?? 0) > 0 || (element.outgoing?.length ?? 0) > 0;

      if (isConnected) {
        // Unreachable in practice: App routes DataObjectReference selections
        // to DataObjectPropertiesPanel, which owns the variable editor.
        // Minimal fallback for any other host of this panel.
        return (
          <div className="dexpi-properties-panel">
            {name && (
              <div className="property-group">
                <label>Variable name: <strong>{name}</strong></label>
              </div>
            )}
          </div>
        );
      }

      return (
        <div className="dexpi-properties-panel">
          <div className="notice">
            MaterialTemplate or simulation case — edit via the <strong>Materials panel</strong> in the toolbar.
          </div>
          {name && <div className="property-group" style={{ marginTop: '12px' }}><label>Name: <strong>{name}</strong></label></div>}
        </div>
      );
    }
    return <div className="dexpi-properties-panel">Element does not support DEXPI properties</div>;
  }

  return (
    <div className="dexpi-properties-panel">
      {/* Status banner */}
      {hasData && isCustomType && customTypeName && (
        <div className="notice notice-warn">
          ⚠ Custom type — not a standard DEXPI 2.0 class
        </div>
      )}
      {hasData && !dexpiType && !isCustomType && (
        <div className="notice notice-warn">
          ⚠ No type selected — choose a DEXPI class or enter a custom type
        </div>
      )}
      
      <div className="property-group">
        <label>
          Element Name:
          <input 
            type="text" 
            value={elementName} 
            onChange={(e) => {
              const newName = e.target.value;
              setElementName(newName);
              const modeling = modeler.get('modeling');
              modeling.updateProperties(element, { name: newName });
            }}
            placeholder="Enter element name..."
          />
        </label>
      </div>

      <div className="property-group">
        <label>
          DEXPI Type:
          <select
            value={isCustomType ? '__custom__' : dexpiType}
            onChange={handleDexpiTypeChange}
            data-tour="dexpi-type-select"
          >
            <option value="">Select DEXPI type...</option>
            {(elementType === 'bpmn:Task' ||
              elementType === 'bpmn:SubProcess' ||
              elementType === 'bpmn:ServiceTask' ||
              elementType === 'bpmn:UserTask' ||
              elementType === 'bpmn:ScriptTask' ||
              elementType === 'bpmn:ManualTask' ||
              elementType === 'bpmn:BusinessRuleTask' ||
              elementType === 'bpmn:SendTask' ||
              elementType === 'bpmn:ReceiveTask' ||
              elementType === 'bpmn:CallActivity') && (
              <>
                {/* Populated from dexpi-schema-files/Process.xml + any
                    DEXPI Profiles loaded in the current session. The
                    Custom / external RDL escape hatch below is an
                    *instance-level* annotation (via customUri) that's
                    complementary to Profile-declared classes — both
                    paths remain available. */}
                {dropdownClasses.map(cls => (
                  <option key={cls} value={cls}>{cls}</option>
                ))}
                <option value="__custom__">— Custom...</option>
              </>
            )}
            {(elementType === 'bpmn:StartEvent' || elementType === 'bpmn:IntermediateCatchEvent') && (
              <option value="Source">Source</option>
            )}
            {(elementType === 'bpmn:EndEvent' || elementType === 'bpmn:IntermediateThrowEvent') && (
              <option value="Sink">Sink</option>
            )}
          </select>
        </label>
      </div>

      <div className="property-group">
        <label>
          Identifier:
          <input
            type="text"
            value={identifier}
            onChange={(e) => {
              const val = e.target.value;
              setIdentifier(val);
              updateDexpiElement({ identifier: val });
            }}
            placeholder="Human-readable identifier (e.g. R-101)"
          />
        </label>
      </div>

      {/* Custom type — shown when user selects "Custom..." */}
      {isCustomType && (
        <div className="property-group">
          <label>
            Custom class name:
            <input
              type="text"
              value={customTypeName}
              onChange={handleCustomTypeChange}
              placeholder="e.g. ElectrolyticReduction, MyReactor..."
              autoFocus
            />
          </label>
          <label style={{ marginTop: '8px', display: 'block' }}>
            Supertype (parent DEXPI class) <span style={{ color: 'var(--bad)' }}>*</span>:
            <select
              value={customSuperType}
              onChange={(e) => {
                const val = e.target.value;
                setCustomSuperType(val);
                updateDexpiElement({ customSuperType: val || undefined });
              }}
              aria-required="true"
              aria-invalid={!customSuperType}
              style={!customSuperType ? { borderColor: 'var(--bad)', outline: '1px solid var(--bad-bg)' } : undefined}
            >
              <option value="">Select parent class...</option>
              {dropdownClasses.map(cls => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          </label>
          {!customSuperType && (
            <div style={{ fontSize: '0.78rem', color: 'var(--bad)', marginTop: '3px', fontWeight: 600 }}>
              Required for custom classes. Without a supertype the export falls back to
              generic <code>ProcessStep</code> and the custom class name is lost on reload.
            </div>
          )}
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-2)', marginTop: '3px' }}>
            Pick the closest DEXPI class your custom class extends. The Profile generator
            emits <code>&lt;ConcreteClass name="{customTypeName || '...'}" superTypes="..."/&gt;</code>
            with this supertype; loading the generated Profile makes the class known to the
            registry on subsequent transforms.
          </div>
          <label style={{ marginTop: '8px', display: 'block' }}>
            Reference URI (optional):
            <input
              type="text"
              value={customUri}
              onChange={(e) => {
                const val = e.target.value;
                setCustomUri(val);
                updateDexpiElement({ customUri: val });
              }}
              placeholder="e.g. https://data.15926.org/rdl/R1234"
              style={{ fontFamily: 'monospace', fontSize: '0.88em' }}
            />
          </label>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-2)', marginTop: '3px' }}>
            URI referencing the class in an external RDL (ISO 15926, OntoCAPE, company RDL).
            Stored as <code>ReferenceUri</code> in the DEXPI output.
          </div>
        </div>
      )}

      {/* Process Step specific properties */}
      {(dexpiType === 'ProcessStep' || elementType === 'bpmn:Task' || elementType === 'bpmn:SubProcess') && (
        <div className="property-group">
          <label>
            Hierarchy Level:
            <select 
              value={element.businessObject.extensionElements?.values?.find((e: any) => 
                e.$type === 'dexpi:Element' || e.$type === 'dexpi:element'
              )?.hierarchyLevel || ''} 
              onChange={(e) => {
                const modeling = modeler.get('modeling');
                const moddle = modeler.get('moddle');
                const businessObject = element.businessObject;
                
                if (!businessObject.extensionElements) {
                  // eslint-disable-next-line react-hooks/immutability
                  businessObject.extensionElements = moddle.create('bpmn:ExtensionElements');
                }
                if (!businessObject.extensionElements.values) {
                  // eslint-disable-next-line react-hooks/immutability
                  businessObject.extensionElements.values = [];
                }
                
                let dexpiElement = businessObject.extensionElements.values.find(
                  (el: any) => el.$type === 'dexpi:Element' || el.$type === 'dexpi:element'
                );
                
                if (!dexpiElement) {
                  dexpiElement = moddle.create('dexpi:Element');
                  businessObject.extensionElements.values.push(dexpiElement);
                }
                
                dexpiElement.hierarchyLevel = e.target.value;
                modeling.updateProperties(element, {
                  extensionElements: businessObject.extensionElements
                });
              }}
            >
              <option value="">-- Select Hierarchy Level --</option>
              {(DEXPI_REGISTRY.getEnumerationLiterals('ProcessStepHierarchyLevel') ?? []).map(level => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Advanced — internal-serialization fields users rarely need to edit.
          UID is the XML id attribute used as a cross-reference target (other
          elements point to this object via <References objects="#X"/>);
          changing it after the fact can break references in saved files. */}
      <details className="property-group" style={{ marginTop: '0.5em' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.9em' }}>
          Advanced
        </summary>
        <div style={{ marginTop: '0.5em' }}>
          <label>
            UID:
            <input
              type="text"
              value={uid}
              onChange={handleUidChange}
              placeholder="Enter unique ID..."
            />
          </label>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-2)', marginTop: '3px' }}>
            Internal cross-reference id used in the DEXPI XML serialization
            (the <code>id="..."</code> attribute on the emitted{' '}
            <code>&lt;Object&gt;</code>). Stable; only edit if you need a
            specific id for compatibility with another tool.
          </div>
        </div>
      </details>

      <div className="property-group">
        <div className="section-head">
          <h4>Ports <span>{ports.length}</span></h4>
          <button onClick={() => { setAddedPort(`${element.id}:${ports.length}`); addPort(); }} className="btn-add-port">Add Port</button>
        </div>
        
        {ports.map((port, portIndex) => (
          <Fold
            // The port's position, not its id: editing the id must not
            // rebuild the row under the cursor.
            key={`${element.id}:${portIndex}`}
            defaultOpen={addedPort === `${element.id}:${portIndex}`}
            summary={<>
              <i className="port-dot" data-type={port.portType || (port as any).type} data-direction={port.direction} />
              <strong>{port.name}</strong>
              <span className="port-note">{port.direction}{isPortConnected(port) ? '' : ', not connected'}</span>
              <button onClick={() => removePort(port.portId)} className="btn-remove" aria-label={`Remove ${port.name}`} title="Remove">×</button>
            </>}
          >
            <label>
              Port ID (for stream references):
              <input 
                type="text" 
                value={port.portId} 
                onChange={(e) => updatePort(port.portId, { portId: e.target.value })}
                placeholder="Unique port identifier"
                style={{ fontFamily: 'monospace', fontSize: '0.9em' }}
              />
            </label>
            
            <label>
              Name:
              <input 
                type="text" 
                value={port.name} 
                onChange={(e) => updatePort(port.portId, { name: e.target.value })}
              />
            </label>

            <label>
              Type:
              <select 
                value={port.portType} 
                onChange={(e) => updatePort(port.portId, { portType: e.target.value as any })}
              >
                <option value="MaterialPort">Material Port</option>
                <option value="ThermalEnergyPort">Thermal Energy Port</option>
                <option value="MechanicalEnergyPort">Mechanical Energy Port</option>
                <option value="ElectricalEnergyPort">Electrical Energy Port</option>
                <option value="InformationPort">Information Port</option>
              </select>
            </label>

            <label>
              Direction:
              <select 
                value={port.direction} 
                onChange={(e) => updatePort(port.portId, { direction: e.target.value as any })}
              >
                {(DEXPI_REGISTRY.getEnumerationLiterals('PortDirection') ?? []).map(dir => (
                  <option key={dir} value={dir}>{dir}</option>
                ))}
              </select>
            </label>

            {!isPortConnected(port) && (
              <>
                <label>
                  Anchor Side:
                  <select 
                    value={port.anchorSide || 'left'} 
                    onChange={(e) => updatePort(port.portId, { anchorSide: e.target.value as any })}
                  >
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </label>

                <label>
                  Anchor Offset (0.0 - 1.0):
                  <input 
                    type="number" 
                    min="0" 
                    max="1" 
                    step="0.1"
                    value={port.anchorOffset || 0.5} 
                    onChange={(e) => updatePort(port.portId, { anchorOffset: parseFloat(e.target.value) })}
                  />
                </label>
              </>
            )}
            
            {/* SubReference — only for subprocess boundary ports */}
            {elementType === 'bpmn:SubProcess' && port.portType !== 'InformationPort' && (() => {
              // Collect candidate child ports: same portType, compatible direction
              // Parent Inlet → child Outlet (stream exits child, enters parent)
              // Parent Outlet → child Inlet (stream enters child, exits parent)
              const compatDir = port.direction === 'Inlet' ? 'Outlet' : 'Inlet';
              const flowEls: any[] = element.businessObject.flowElements || [];
              const candidates: { portId: string; label: string }[] = [];
              flowEls.forEach((fe: any) => {
                if (!fe.extensionElements?.values) return;
                const dexpiEl = fe.extensionElements.values.find(
                  (v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element'
                );
                if (!dexpiEl) return;
                const fePorts: any[] = dexpiEl.ports || dexpiEl.$children?.filter((c: any) =>
                  (c.$type || '').toLowerCase().includes('port')) || [];
                fePorts.forEach((cp: any) => {
                  if (cp.portType !== port.portType && cp.type !== port.portType) return;
                  const cpDir = cp.direction;
                  if (cpDir !== compatDir) return;
                  const cpId = cp.portId || cp.id || '';
                  const cpName = cp.name || cp.label || cpId;
                  const parentName = fe.name || fe.id || '';
                  candidates.push({ portId: cpId, label: `${parentName} › ${cpName}` });
                });
              });
              return (
                <label>
                  Link to child port (subReference):
                  <select
                    value={port.subReference || ''}
                    onChange={(e) => {
                      const selectedChildPortId = e.target.value;
                      const modeling = modeler.get('modeling');
                      const elementRegistry = modeler.get('elementRegistry');
                      const previousChildPortId = port.subReference;

                      // Build a list of every (flowElement, port) tuple
                      // under this subprocess so we can detect existing
                      // cross-links and clean them up atomically.
                      type Tup = { fe: any; cp: any };
                      const flowEls2: any[] = element.businessObject.flowElements || [];
                      const allChildPorts: Tup[] = [];
                      flowEls2.forEach((fe: any) => {
                        if (!fe.extensionElements?.values) return;
                        const dexpiEl = fe.extensionElements.values.find(
                          (v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element'
                        );
                        if (!dexpiEl) return;
                        const fePorts: any[] = dexpiEl.ports ||
                          dexpiEl.$children?.filter((c: any) =>
                            (c.$type || '').toLowerCase().includes('port')) || [];
                        fePorts.forEach((cp: any) => allChildPorts.push({ fe, cp }));
                      });

                      // Conflict detection: is the selected child port
                      // already linked to a DIFFERENT parent port? If so,
                      // confirm before overwriting; on confirm, clear the
                      // OTHER parent port's subReference so the link
                      // stays 1:1.
                      if (selectedChildPortId) {
                        const target = allChildPorts.find(
                          ({ cp }) => (cp.portId || cp.id) === selectedChildPortId
                        );
                        const existingParentRef = target?.cp.superReference;
                        if (existingParentRef && existingParentRef !== port.portId) {
                          const proceed = window.confirm(
                            `Child port "${selectedChildPortId}" is already linked to ` +
                            `parent port "${existingParentRef}". ` +
                            `Reassigning will break that link. Proceed?`
                          );
                          if (!proceed) {
                            // Force the React-controlled select to fall
                            // back to the previous value by re-setting
                            // state. updatePort below would also do this,
                            // but bailing here prevents the writes.
                            return;
                          }
                          // Clean up: find the OTHER parent port (on this
                          // same subprocess) that referenced this child
                          // and clear its subReference.
                          if (ports) {
                            const stalePeer = ports.find(
                              (p2: any) => p2.subReference === selectedChildPortId &&
                                p2.portId !== port.portId
                            );
                            if (stalePeer) {
                              updatePort(stalePeer.portId, { subReference: undefined });
                            }
                          }
                        }
                      }

                      // Write subReference on this (parent) port
                      updatePort(port.portId, { subReference: selectedChildPortId || undefined });

                      // Stale-cleanup: clear superReference on the previously-
                      // linked child port if the user changed selection or
                      // deselected.
                      if (previousChildPortId && previousChildPortId !== selectedChildPortId) {
                        const oldChild = allChildPorts.find(
                          ({ cp }) => (cp.portId || cp.id) === previousChildPortId
                        );
                        if (oldChild?.cp.superReference === port.portId) {
                          oldChild.cp.superReference = undefined;
                          const oldChildShape = elementRegistry.get(oldChild.fe.id);
                          if (oldChildShape) {
                            modeling.updateProperties(oldChildShape, {
                              extensionElements: oldChild.fe.extensionElements,
                            });
                          }
                        }
                      }

                      // Write superReference on the selected child port
                      if (selectedChildPortId) {
                        const target = allChildPorts.find(
                          ({ cp }) => (cp.portId || cp.id) === selectedChildPortId
                        );
                        if (target) {
                          target.cp.superReference = port.portId;
                          const targetShape = elementRegistry.get(target.fe.id);
                          if (targetShape) {
                            modeling.updateProperties(targetShape, {
                              extensionElements: target.fe.extensionElements,
                            });
                          }
                        }
                      }
                    }}
                    style={{ fontSize: '0.85em' }}
                  >
                    <option value="">— None (no formal link) —</option>
                    {candidates.map(c => (
                      <option key={c.portId} value={c.portId}>{c.label}</option>
                    ))}
                  </select>
                  {port.subReference && (
                    <span style={{ fontSize: '0.8em', color: 'var(--ok-ink)', marginTop: '2px', display: 'block' }}>
                      ✓ Linked → {port.subReference}
                    </span>
                  )}
                </label>
              );
            })()}

            {/* SuperReference — editable from the child side. Symmetric
                with the SubReference editor on the parent SubProcess: a
                user can establish or change the parent ↔ child boundary
                link from either direction. Both writes (superReference
                on this child port + subReference on the parent boundary
                port) happen atomically here, mirroring the parent-side
                editor. Shown only when this element has a SubProcess
                parent (top-level steps have no boundary to link to). */}
            {port.portType !== 'InformationPort' && (() => {
              const parentBO = element.businessObject?.$parent;
              if (!parentBO) return null;
              const parentType = parentBO.$type || '';
              if (parentType !== 'bpmn:SubProcess') return null;

              // Mirror of the SubReference direction rule from the parent
              // side: child Outlet ↔ parent Inlet, child Inlet ↔ parent
              // Outlet (the same stream entering / exiting the subprocess
              // boundary).
              const compatDir = port.direction === 'Inlet' ? 'Outlet' : 'Inlet';
              const parentExt = parentBO.extensionElements?.values || [];
              const parentDexpiEl = parentExt.find(
                (v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element'
              );
              if (!parentDexpiEl) return null;
              const parentPorts: any[] = parentDexpiEl.ports ||
                parentDexpiEl.$children?.filter((c: any) =>
                  (c.$type || '').toLowerCase().includes('port')) || [];
              const candidates: { portId: string; label: string }[] = [];
              parentPorts.forEach((pp: any) => {
                if (pp.portType !== port.portType && pp.type !== port.portType) return;
                if (pp.direction !== compatDir) return;
                const ppId = pp.portId || pp.id || '';
                const ppName = pp.name || pp.label || ppId;
                const parentName = parentBO.name || parentBO.id || '';
                candidates.push({ portId: ppId, label: `${parentName} › ${ppName}` });
              });
              if (candidates.length === 0) return null;

              return (
                <label style={{ marginTop: '4px', display: 'block' }}>
                  Link to parent port (superReference):
                  <select
                    value={(port as any).superReference || ''}
                    onChange={(e) => {
                      const selectedParentPortId = e.target.value;
                      const modeling = modeler.get('modeling');
                      const previousParentPortId = (port as any).superReference;

                      // Conflict detection: is the selected parent port
                      // already linked (subReference) to a DIFFERENT child
                      // port? If so, confirm before overwriting. On
                      // confirm, the previously-linked child's
                      // superReference will be cleared below as part of
                      // the parentPorts pass so the link stays 1:1.
                      if (selectedParentPortId) {
                        const target = parentPorts.find((pp: any) =>
                          (pp.portId || pp.id) === selectedParentPortId
                        );
                        const existingChildRef = target?.subReference;
                        if (existingChildRef && existingChildRef !== port.portId) {
                          const proceed = window.confirm(
                            `Parent port "${selectedParentPortId}" is already linked to ` +
                            `child port "${existingChildRef}". ` +
                            `Reassigning will break that link. Proceed?`
                          );
                          if (!proceed) return;
                          // Clear superReference on the previously-linked
                          // child port (look it up among siblings of this
                          // child element). Walks the same flowElements
                          // list the parent SubProcess sees.
                          const flowEls: any[] = parentBO.flowElements || [];
                          flowEls.forEach((fe: any) => {
                            if (!fe.extensionElements?.values) return;
                            const dexpiEl = fe.extensionElements.values.find(
                              (v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element'
                            );
                            if (!dexpiEl) return;
                            const fePorts: any[] = dexpiEl.ports ||
                              dexpiEl.$children?.filter((c: any) =>
                                (c.$type || '').toLowerCase().includes('port')) || [];
                            const stalePeer = fePorts.find((cp: any) =>
                              (cp.portId || cp.id) === existingChildRef
                            );
                            if (stalePeer && stalePeer.superReference === selectedParentPortId) {
                              stalePeer.superReference = undefined;
                              const peerShape = modeler.get('elementRegistry').get(fe.id);
                              if (peerShape) {
                                modeling.updateProperties(peerShape, {
                                  extensionElements: fe.extensionElements,
                                });
                              }
                            }
                          });
                        }
                      }

                      // Write superReference on this (child) port.
                      updatePort(port.portId, {
                        superReference: selectedParentPortId || undefined,
                      } as any);

                      // Write subReference on the selected parent boundary
                      // port, and clear it on the previously-linked parent
                      // port (if any) so the link stays 1:1 in both
                      // directions. Mirrors the parent-side editor's
                      // semantics.
                      let parentTouched = false;
                      parentPorts.forEach((pp: any) => {
                        const ppId = pp.portId || pp.id;
                        if (ppId === previousParentPortId &&
                            previousParentPortId !== selectedParentPortId) {
                          if (pp.subReference === port.portId) {
                            pp.subReference = undefined;
                            parentTouched = true;
                          }
                        }
                        if (selectedParentPortId && ppId === selectedParentPortId) {
                          pp.subReference = port.portId;
                          parentTouched = true;
                        }
                      });
                      if (parentTouched) {
                        const parentShape = modeler.get('elementRegistry').get(parentBO.id);
                        if (parentShape) {
                          modeling.updateProperties(parentShape, {
                            extensionElements: parentBO.extensionElements,
                          });
                        }
                      }
                    }}
                    style={{ fontSize: '0.85em' }}
                  >
                    <option value="">— None (no formal link) —</option>
                    {candidates.map(c => (
                      <option key={c.portId} value={c.portId}>{c.label}</option>
                    ))}
                  </select>
                  {(port as any).superReference && (
                    <span style={{
                      fontSize: '0.8em', color: 'var(--ok-ink)',
                      marginTop: '2px', display: 'block',
                    }}>
                      ✓ Bound to parent → {(port as any).superReference}
                    </span>
                  )}
                </label>
              );
            })()}

            {isPortConnected(port) && (
              <div style={{ fontSize: '0.85em', color: 'var(--ink-2)', fontStyle: 'italic', marginTop: '8px' }}>
                Position automatically determined by connection
              </div>
            )}

            {/* Port-level DEXPI attribute editor — collapsed by default.
                Same canonical-carrier persistence the ProcessStep + Stream
                attribute editors use; the wrapping class for schema-driven
                kind dispatch is the port's portType (MaterialPort,
                ThermalEnergyPort, …) so PersistentIdentifiers / Identifier
                / Label / MaterialTemplateReference are all reachable. */}
            <PortAttributesSection
              port={port}
              modeler={modeler}
              registry={augmentedRegistry}
              onPortChange={(updates) => updatePort(port.portId, updates as any)}
            />
          </Fold>
        ))}
      </div>

      {/* ProcessStep Attributes Section */}
      {(elementType === 'bpmn:Task' || 
        elementType === 'bpmn:SubProcess' ||
        elementType === 'bpmn:ServiceTask' ||
        elementType === 'bpmn:UserTask' ||
        elementType === 'bpmn:ScriptTask' ||
        elementType === 'bpmn:ManualTask' ||
        elementType === 'bpmn:BusinessRuleTask' ||
        elementType === 'bpmn:SendTask' ||
        elementType === 'bpmn:ReceiveTask' ||
        elementType === 'bpmn:CallActivity') && (
        <ProcessStepAttributesSection
          element={element}
          modeler={modeler}
          registry={augmentedRegistry}
          className={dexpiType || 'ProcessStep'}
        />
      )}
    </div>
  );
};

// ProcessStep Attributes Component
const ProcessStepAttributesSection: React.FC<{
  element: any;
  modeler: any;
  registry: DexpiProcessClassRegistry | null;
  className: string;
}> = ({ element, modeler, registry, className }) => {
  const [attributes, setAttributes] = React.useState<any[]>([]);

  React.useEffect(() => {
    if (element) {
      const businessObject = element.businessObject;
      const extensionElements = businessObject.extensionElements;

      if (extensionElements?.values) {
        const dexpiElement = extensionElements.values.find(
          (e: any) => e.$type === 'dexpi:Element'
        );

        if (dexpiElement) {
          // Canonical-carrier read; legacy <dexpi:attribute> slot was removed
          // from the moddle descriptor and is no longer supported.
          setAttributes(readAttributesFromDexpiElement(dexpiElement));
        }
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element]);

  // Auto-create empty placeholder attributes for DEXPI/Profile-required
  // properties the transformer doesn't fill in itself (e.g.
  // Compressing.Method). Persisted as real attributes with empty value so
  // they survive reload; the transformer's existing
  // `if (!attr.name || !attr.value) return` skip means they don't pollute
  // the DEXPI XML until the user types a value, while the cardinality
  // validator continues to flag them as missing — preserving the
  // validate→author→close-the-loop story.
  //
  // Depend on `attributes` so this runs *after* the load useEffect
  // populates state from BPMN; otherwise we'd race load and overwrite
  // BPMN with just placeholders. The set-difference + early-exit guard
  // makes the post-add re-run a no-op, so no infinite loop.
  React.useEffect(() => {
    if (!registry || !element) return;
    const present = new Set(attributes.map((a: any) => a?.name).filter(Boolean));
    const needed = computeRequiredPlaceholderProps(registry, className).filter(p => !present.has(p));
    if (needed.length === 0) return;
    const placeholders = needed.map(propName => ({
      name: propName,
      value: '',
      required: true,
    }));
    const updated = [...attributes, ...placeholders];
    setAttributes(updated);
    updateElementAttributes(updated);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributes, className, registry, element]);

  // Row key of the attribute just added: its row starts open.
  const [addedAttribute, setAddedAttribute] = React.useState('');
  const addAttribute = () => {
    const newAttr = {
      name: `Attribute ${attributes.length + 1}`,
      value: '',
      unit: '',
      scope: 'Design',
      range: 'Nominal',
      provenance: 'Calculated',
    };

    const updatedAttrs = [...attributes, newAttr];
    setAttributes(updatedAttrs);
    updateElementAttributes(updatedAttrs);
  };

  const removeAttribute = (index: number) => {
    const updatedAttrs = attributes.filter((_, i) => i !== index);
    setAttributes(updatedAttrs);
    updateElementAttributes(updatedAttrs);
  };

  const updateAttribute = (index: number, updates: any) => {
    const updatedAttrs = attributes.map((attr, i) => {
      if (i === index) {
        return {
          name: updates.name !== undefined ? updates.name : attr.name,
          value: updates.value !== undefined ? updates.value : attr.value,
          unit: updates.unit !== undefined ? updates.unit : attr.unit,
          // nameUri: project-extension authoring metadata. The transformer
          // routes it to the canonical QuantityKindReference carrier on the
          // wrapping QualifiedValue. Preserved through edits so the step panel
          // matches the stream panel's URI surface. (The unit's external
          // reference — the old UnitReference — was removed (D6); a unit is a
          // DataReference to a real enum literal, authored via UnitField.)
          nameUri: updates.nameUri !== undefined ? updates.nameUri : attr.nameUri,
          scope: updates.scope !== undefined ? updates.scope : attr.scope,
          range: updates.range !== undefined ? updates.range : attr.range,
          provenance: updates.provenance !== undefined ? updates.provenance : attr.provenance,
          required: 'required' in updates ? updates.required : attr.required,
        };
      }
      return attr;
    });
    setAttributes(updatedAttrs);
    updateElementAttributes(updatedAttrs);
  };

  const updateElementAttributes = (updatedAttrs: any[]) => {
    const modeling = modeler.get('modeling');
    const moddle = modeler.get('moddle');
    const businessObject = element.businessObject;

    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = moddle.create('bpmn:ExtensionElements');
    }

    let dexpiElement = extensionElements.values?.find(
      (e: any) => e.$type === 'dexpi:Element'
    );

    if (!dexpiElement) {
      dexpiElement = moddle.create('dexpi:Element');
      if (!extensionElements.values) {
        // eslint-disable-next-line react-hooks/immutability
        extensionElements.values = [];
      }
      extensionElements.values.push(dexpiElement);
    }

    // Canonical-carrier write: dispatch each attribute to either a flat
    // <dexpi:data> carrier or a QualifiedValue-shaped <dexpi:components>
    // carrier based on the registry's declared kind for the property name
    // on the wrapping class. The legacy <dexpi:attribute> slot was removed
    // from the moddle descriptor; nothing reads it, nothing writes it.
    const { data, components } = attrsToCanonicalCarriers(updatedAttrs, moddle, registry, className);
    dexpiElement.data = data;
    dexpiElement.components = components;

    modeling.updateProperties(element, {
      extensionElements
    });
  };

  return (
    <div className="property-group">
      <div className="section-head">
        <h4>Attributes <span>{attributes.length}</span></h4>
        <button onClick={() => { setAddedAttribute(`${element.id}:${attributes.length}`); addAttribute(); }} className="btn-add-port" data-tour="add-attribute">Add Attribute</button>
      </div>
      
      {attributes.map((attr, index) => (
        <Fold
          key={`${element.id}:${index}`}
          defaultOpen={addedAttribute === `${element.id}:${index}`}
          summary={<>
            <strong>{attr.name}</strong>
            <span className="port-note">{[attr.value, attr.unit].filter(Boolean).join(' ')}</span>
            <button onClick={() => removeAttribute(index)} className="btn-remove" aria-label={`Remove ${attr.name}`} title="Remove">×</button>
          </>}
        >
          <AttributeNameValueRow
            attr={attr}
            registry={registry}
            className={className}
            onChange={(updates) => updateAttribute(index, updates)}
            betweenNameAndValue={
              <label>
                Attribute URI:
                <input
                  type="text"
                  value={attr.nameUri || ''}
                  onChange={(e) => updateAttribute(index, { nameUri: e.target.value })}
                  placeholder="e.g. https://qudt.org/vocab/quantitykind/MassFlowRate"
                  style={{ fontFamily: 'monospace', fontSize: '0.85em' }}
                />
              </label>
            }
          />

          <UnitField
            attr={attr}
            registry={registry}
            className={className}
            onChange={(unit) => updateAttribute(index, { unit })}
          />

          <label>
            Scope:
            <select
              value={attr.scope || ''}
              onChange={(e) => updateAttribute(index, { scope: e.target.value })}
            >
              <option value="">-- Select Scope --</option>
              {(DEXPI_REGISTRY.getEnumerationLiterals('Scope') ?? []).map(scope => (
                <option key={scope} value={scope}>{scope}</option>
              ))}
            </select>
          </label>

          <label>
            Range:
            <select 
              value={attr.range || ''}
              onChange={(e) => updateAttribute(index, { range: e.target.value })}
            >
              <option value="">-- Select Range --</option>
              {(DEXPI_REGISTRY.getEnumerationLiterals('QuantityRange') ?? []).map(range => (
                <option key={range} value={range}>{range}</option>
              ))}
            </select>
          </label>

          <label>
            Provenance:
            <select
              value={attr.provenance || ''}
              onChange={(e) => updateAttribute(index, { provenance: e.target.value })}
            >
              <option value="">-- Select Provenance --</option>
              {(DEXPI_REGISTRY.getEnumerationLiterals('QuantityProvenance') ?? []).map(prov => (
                <option key={prov} value={prov}>{prov}</option>
              ))}
            </select>
          </label>

          {(() => {
            // Lock the box when the property is already required (lower>=1)
            // by DEXPI or a loaded Profile — Profiles narrow but never
            // loosen, so the user cannot un-require it via this UI.
            const lock = attr.name && registry
              ? lookupRequiredSource(registry, className, attr.name)
              : null;
            const lockedOn = lock !== null;
            return (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                  <input
                    type="checkbox"
                    checked={lockedOn ? true : !!attr.required}
                    disabled={lockedOn}
                    onChange={(e) => updateAttribute(index, { required: e.target.checked || undefined })}
                  />
                  <span style={lockedOn ? { color: 'var(--ink-2)' } : undefined}>
                    Required in generated Profile
                  </span>
                </label>
                {lockedOn && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--ink-2)', marginTop: '2px', marginLeft: '22px' }}>
                    {lock!.source === 'dexpi'
                      ? `Required by DEXPI (${lock!.sourceName}) — Profiles narrow but never loosen, so this cannot be unset.`
                      : `Required by loaded Profile "${lock!.sourceName}" — to override, regenerate without that Profile loaded.`}
                  </div>
                )}
                {!lockedOn && attr.required && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--ink-2)', marginTop: '2px', marginLeft: '22px' }}>
                    The Profile generator will narrow this property's lower bound to 1
                    for the wrapping class. DEXPI's lower=0 default is overridden — on
                    reload, the loaded Profile takes precedence.
                  </div>
                )}
              </>
            );
          })()}
        </Fold>
      ))}
    </div>
  );
};

/**
 * Per-port attribute editor — collapses by default to keep the port row
 * compact, expands to a full attribute table on demand. Reuses the same
 * canonical-carrier persistence path the ProcessStep + Stream attribute
 * editors use (`attrsToCanonicalCarriers` + `readAttributesFromDexpiElement`),
 * so attributes authored here flow through identical schema-driven kind
 * dispatch and identical BPMN-storage shape.
 *
 * Wrapping class for the schema-lookup is `port.portType` — the registry
 * knows MaterialPort, ThermalEnergyPort, etc., and walks supertypes up
 * through `Port` → `Core/ConceptualObject`, so PersistentIdentifiers and
 * the rest are visible. Saved through `onPortChange({ data, components })`,
 * which the parent forwards to `updatePort` to persist.
 */
const PortAttributesSection: React.FC<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  port: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modeler: any;
  registry: DexpiProcessClassRegistry | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onPortChange: (updates: { data?: any[]; components?: any[] }) => void;
}> = ({ port, modeler, registry, onPortChange }) => {
  const [expanded, setExpanded] = React.useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [attributes, setAttributes] = React.useState<any[]>([]);
  const className = port?.portType || 'Port';

  React.useEffect(() => {
    if (!port) return;
    setAttributes(readAttributesFromDexpiElement(port));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [port]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const persist = (next: any[]) => {
    setAttributes(next);
    const moddle = modeler.get('moddle');
    const { data, components } = attrsToCanonicalCarriers(next, moddle, registry, className);
    onPortChange({ data, components });
  };

  const addAttribute = () => {
    const newAttr = {
      name: `Attribute ${attributes.length + 1}`,
      value: '',
      unit: '',
      scope: 'Design',
      range: 'Nominal',
      provenance: 'Calculated',
    };
    persist([...attributes, newAttr]);
  };

  const removeAttribute = (index: number) => {
    persist(attributes.filter((_, i) => i !== index));
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateAttribute = (index: number, updates: any) => {
    const next = attributes.map((attr, i) => {
      if (i !== index) return attr;
      return {
        name: updates.name !== undefined ? updates.name : attr.name,
        value: updates.value !== undefined ? updates.value : attr.value,
        unit: updates.unit !== undefined ? updates.unit : attr.unit,
        nameUri: updates.nameUri !== undefined ? updates.nameUri : attr.nameUri,
        scope: updates.scope !== undefined ? updates.scope : attr.scope,
        range: updates.range !== undefined ? updates.range : attr.range,
        provenance: updates.provenance !== undefined ? updates.provenance : attr.provenance,
        required: 'required' in updates ? updates.required : attr.required,
      };
    });
    persist(next);
  };

  return (
    <div style={{ marginTop: '0.5em', padding: '0.4em 0.5em', background: 'var(--surface-2)', borderRadius: '3px', fontSize: '0.9em' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: '0', color: 'var(--ink-2)' }}
          title={expanded ? 'Collapse' : 'Expand'}
        >
          {expanded ? '▾' : '▸'} Attributes ({attributes.length})
        </button>
        {expanded && (
          <button
            type="button"
            onClick={addAttribute}
            style={{ marginLeft: 'auto', cursor: 'pointer' }}
          >
            + Add Attribute
          </button>
        )}
      </div>
      {expanded && attributes.map((attr, index) => (
        <div key={index} style={{ marginTop: '0.4em', padding: '0.4em', border: '1px solid var(--line)', borderRadius: '3px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <strong style={{ fontSize: '0.9em' }}>{attr.name || '(unnamed)'}</strong>
            <button
              type="button"
              onClick={() => removeAttribute(index)}
              style={{ marginLeft: 'auto', cursor: 'pointer', color: 'var(--bad)' }}
              title="Remove attribute"
            >
              ✕
            </button>
          </div>
          <AttributeNameValueRow
            attr={attr}
            registry={registry}
            className={className}
            onChange={(updates) => updateAttribute(index, updates)}
          />
        </div>
      ))}
    </div>
  );
};

// Helper function to find a port by name on an element
function findPortByName(element: any, portName: string): any {
  if (!element || !portName) {
    return null;
  }
  
  const extensionElements = element.extensionElements;
  if (!extensionElements || !extensionElements.values) {
    return null;
  }
  
  // Look for dexpi:Element
  const dexpiElement = extensionElements.values.find(
    (e: any) => e.$type === 'dexpi:Element'
  );
  
  if (dexpiElement && dexpiElement.ports) {
    const port = dexpiElement.ports.find((p: any) => p.name === portName);
    if (port) {
      return port;
    }
  }
  
  // Look for legacy <ports> container
  const portsContainer = extensionElements.values.find(
    (e: any) => {
      const type = (e.$type || '').toLowerCase();
      return type === 'ports' || type.includes('ports') || e.port !== undefined;
    }
  );
  
  if (portsContainer) {
    let ports = [];
    
    if (Array.isArray(portsContainer.port)) {
      ports = portsContainer.port;
    } else if (portsContainer.port) {
      ports = [portsContainer.port];
    } else if (portsContainer.$children) {
      ports = portsContainer.$children;
    }
    
    const port = ports.find((p: any) => 
      p.name === portName || p.label === portName
    );
    if (port) {
      return port;
    }
  }
  
  return null;
}

interface StreamPropertiesPanelProps {
  element: any;
  modeler: any;
  /** Same prop as on DexpiPropertiesPanel — used to build the augmented
   *  registry that locks the required-flag checkbox when an attribute is
   *  already DEXPI/Profile-required. */
  loadedProfiles?: { name: string; xml: string }[];
}

export const StreamPropertiesPanel: React.FC<StreamPropertiesPanelProps> = ({ element, modeler, loadedProfiles }) => {
  // Augmented registry for required-flag lookup. Cheap to build (parse cost
  // is shared with the step panel's own useMemo since results are cached
  // per profile-list reference identity).
  const augmentedRegistry = React.useMemo<DexpiProcessClassRegistry | null>(() => {
    try {
      return DexpiProcessClassRegistry.fromXmlSources([
        { name: 'Process.xml', xml: processXmlRaw },
        { name: 'Core.xml',    xml: coreXmlRaw },
        ...(loadedProfiles ?? []),
      ], { strictSupertypes: false });
    } catch {
      return null;
    }
  }, [loadedProfiles]);
  // Resolve the wrapping DEXPI class for the current stream from its
  // streamType discriminator. Memoised on the BPMN element + extension
  // changes — the dependency on element is enough since a streamType edit
  // produces a new businessObject on the React side.
  const streamClassName = React.useMemo<string>(() => {
    const ext = element?.businessObject?.extensionElements?.values ?? [];
    const stream = ext.find((e: any) => {
      const t = (e.$type || '').toLowerCase();
      return t === 'dexpi:stream' || t === 'stream';
    });
    return streamTypeToDexpiClassName(stream?.streamType);
  }, [element]);
  const [streamData, setStreamData] = React.useState<Partial<DexpiStream>>({});
  const [streamName, setStreamName] = React.useState<string>('');
  const [attributes, setAttributes] = React.useState<any[]>([]);
  const [hasData, setHasData] = React.useState<boolean>(false);
  const [materialState, setMaterialState] = React.useState<any>(null);
  const [materialTemplate, setMaterialTemplate] = React.useState<any>(null);
  const [allMaterialStates, setAllMaterialStates] = React.useState<any[]>([]);
  const [currentStateUidRef, setCurrentStateUidRef] = React.useState<string>('');
  // All MaterialTemplate Objects declared in the project (read from any
  // dataObjectReference whose extensionElements.values contains MaterialTemplate
  // entries). Powers the Stream-side MaterialTemplateReference dropdown.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [allMaterialTemplates, setAllMaterialTemplates] = React.useState<any[]>([]);
  const [currentTemplateUidRef, setCurrentTemplateUidRef] = React.useState<string>('');
  // uid → moddle element index across all DataObject extension entries.
  // Used to follow Process.xml-aligned MaterialState → MaterialStateType →
  // Composition reference chains: the state has a State ref whose uidRef
  // points at a MaterialStateType, which has a Composition ref to a
  // Composition object, which carries the actual Flow / Fractions data.
  const [extensionByUid, setExtensionByUid] = React.useState<Map<string, any>>(new Map());

  /**
   * Read a DataProperty's body text from a moddle DEXPI parent. Prefers
   * the typed `data` array bpmn-moddle exposes for carrier-form parents
   * (<dexpi:data property="X">v</dexpi:data>); falls back to walking
   * $children for legacy bare-name <X>v</X> children. Returns 'N/A' if
   * the property isn't found — keeps the panel renders defensively
   * non-undefined.
   */
  const readDexpiData = React.useCallback((parent: any, propertyName: string): string => {
    if (!parent) return 'N/A';
    if (Array.isArray(parent.data)) {
      for (const d of parent.data) {
        const prop = d.property ?? d.$attrs?.property;
        if (prop === propertyName) {
          const body = d.body ?? d.$body ?? d._ ?? '';
          if (body) return body;
        }
      }
    }
    if (parent.$children) {
      for (const c of parent.$children) {
        const t = (c.$type || '').toLowerCase();
        if ((t === 'dexpi:data' || t === 'data') &&
            (c.property === propertyName || c.$attrs?.property === propertyName)) {
          const body = c.body ?? c.$body ?? c._ ?? '';
          if (body) return body;
        }
      }
      const bare = parent.$children.find((c: any) => c.$type === propertyName);
      if (bare?.$body) return bare.$body;
    }
    return 'N/A';
  }, []);

  React.useEffect(() => {
    // Load all material states for dropdown
    const elementRegistry = modeler.get('elementRegistry');
    const allElements = elementRegistry.getAll();
    const stateDataObjs = findAllMaterialStatesContainers(allElements);
    
    const states: any[] = [];
    // Cross-reference map: every DataObject extension entry by uid, used
    // to follow MaterialState → MaterialStateType → Composition reference
    // chains at render time — and, across containers, the template →
    // ListOfComponents → MaterialComponent chain that names the fraction
    // rows. Built once per panel load; the data is small enough that this
    // isn't a performance concern.
    const byUid = new Map<string, any>();
    allElements.forEach((el: any) => {
      if (el.type !== 'bpmn:DataObjectReference') return;
      const vals = el.businessObject?.extensionElements?.values;
      if (!Array.isArray(vals)) return;
      vals.forEach((val: any) => {
        if (val?.uid) byUid.set(val.uid, val);
      });
    });
    stateDataObjs.forEach((dataObj: any) => {
      if (dataObj?.businessObject?.extensionElements?.values) {
        dataObj.businessObject.extensionElements.values.forEach((val: any) => {
          // Filter MaterialState entries (and *only* MaterialState, not
          // MaterialStateType) — only the actual states should appear in
          // the dropdown.
          if (val.$type === 'MaterialState' ||
              (val.$type && val.$type.includes('MaterialState') &&
               !val.$type.includes('MaterialStateType'))) {
            states.push(val);
          }
        });
      }
    });
    setAllMaterialStates(states);
    setExtensionByUid(byUid);

    if (element && element.type === 'bpmn:SequenceFlow') {
      const businessObject = element.businessObject;
      const extensionElements = businessObject.extensionElements;
      
      
      if (extensionElements && extensionElements.values) {
        extensionElements.values.forEach((_val: any, _idx: number) => {
        });
        
        // The TEP fixture (and any DEXPI-shape BPMN export) carries TWO
        // Stream-like extension elements under each sequenceFlow:
        //
        //   1. <dexpi:Stream sourcePortRef="..." targetPortRef="..."/>
        //      The port-binding marker (always present, has only the
        //      port refs as attributes; no children).
        //   2. <Stream Identifier="6" name="...">  ...rich content...
        //      The DEXPI Process-XML-shape stream attributes block: name,
        //      Identifier, MassFlow / Temperature / Pressure children,
        //      MaterialStateReference, MaterialTemplateReference, etc.
        //      Only present when the model actually carries property values.
        //
        // We need both: the rich block for attributes / state ref / template
        // ref, and the binding marker for sourcePortRef / targetPortRef. The
        // previous code did a single find() and got whichever sibling came
        // first — usually the binding marker — and never saw the rich data.
        const streamCandidates: any[] = extensionElements.values.filter(
          (e: any) => {
            const type = e.$type || '';
            return type === 'dexpi:Stream' ||
                   type === 'dexpi:stream' ||
                   type === 'Stream' ||
                   type.toLowerCase().includes('stream');
          }
        );
        // Rich content has either children or a name / Identifier attribute;
        // binding marker has only sourcePortRef / targetPortRef.
        const isRichStream = (s: any) =>
          (Array.isArray(s.$children) && s.$children.length > 0) ||
          s.name || s.Identifier;
        const richStream = streamCandidates.find(isRichStream);
        const bindingStream = streamCandidates.find(
          (s: any) => !isRichStream(s) && (s.sourcePortRef || s.targetPortRef)
        );
        // Synthesize a unified view for the downstream code: prefer rich
        // attributes when present, fall back to the binding marker for
        // port refs. If only one exists, use that.
        const dexpiStream = richStream
          ? {
              ...richStream,
              sourcePortRef: richStream.sourcePortRef ?? bindingStream?.sourcePortRef,
              targetPortRef: richStream.targetPortRef ?? bindingStream?.targetPortRef,
            }
          : bindingStream || streamCandidates[0];
        
        
        if (dexpiStream) {
          setHasData(true);
          
          // Extract basic stream properties
          const streamName = dexpiStream.name || dexpiStream.Identifier || businessObject.name || '';
          const streamId = dexpiStream.identifier || dexpiStream.Identifier || '';
          const streamType = dexpiStream.streamType || 'MaterialFlow';
          const provenance = dexpiStream.provenance || dexpiStream.Provenance || 'Calculated';
          const range = dexpiStream.range || dexpiStream.Range || 'Design';
          
          // Try to extract port references from stream name
          // Format: "SourcePort - [Stream ID] - TargetPort" or "SourcePort - TargetPort"
          // Prefer the new self-contained sourcePortId/targetPortId form over
          // the legacy suffix sourcePortRef/targetPortRef. The variable names
          // below still say "Ref" for back-compat with the rest of the panel,
          // but the value carries whichever form was found in the moddle.
          let sourcePortRef = dexpiStream.sourcePortId || dexpiStream.sourcePortRef || '';
          let targetPortRef = dexpiStream.targetPortId || dexpiStream.targetPortRef || '';
          
          const flowName = businessObject.name || '';
          
          if (flowName && !sourcePortRef && !targetPortRef) {
            // Parse the flow name to extract port names
            const parts = flowName.split(' - ').map((p: string) => p.trim());
            
            if (parts.length === 2) {
              // Format: "SourcePort - TargetPort"
              const sourcePortName = parts[0];
              const targetPortName = parts[1];
              
              
              // Find actual port IDs from source and target elements. The
              // canonical port id format is `${elementId}_${portName}_port`
              // (matching the AutoTypeBehavior creation and the format of
              // dexpi:port id attributes in the BPMN), so the fallback uses
              // that same suffix so the resolved value is a valid full id.
              if (businessObject.sourceRef) {
                const sourcePort = findPortByName(businessObject.sourceRef, sourcePortName);
                if (sourcePort) {
                  sourcePortRef = `${businessObject.sourceRef.id}_${sourcePortName}_port`;
                }
              }
              if (businessObject.targetRef) {
                const targetPort = findPortByName(businessObject.targetRef, targetPortName);
                if (targetPort) {
                  targetPortRef = `${businessObject.targetRef.id}_${targetPortName}_port`;
                }
              }
            } else if (parts.length === 3) {
              // Format: "SourcePort - Stream ID - TargetPort"
              const sourcePortName = parts[0];
              const targetPortName = parts[2];
              if (businessObject.sourceRef) {
                const sourcePort = findPortByName(businessObject.sourceRef, sourcePortName);
                if (sourcePort) {
                  sourcePortRef = `${businessObject.sourceRef.id}_${sourcePortName}_port`;
                }
              }
              if (businessObject.targetRef) {
                const targetPort = findPortByName(businessObject.targetRef, targetPortName);
                if (targetPort) {
                  targetPortRef = `${businessObject.targetRef.id}_${targetPortName}_port`;
                }
              }
            }
          }
          
          setStreamData({
            identifier: streamId,
            name: streamName,
            streamType: streamType as any,
            sourcePortRef,
            targetPortRef,
            provenance: provenance as any,
            range: range as any
          });
          setStreamName(element.businessObject.name || '');
          
          // Stream attribute reads only consult canonical carriers. The
          // legacy <dexpi:attribute> shape is no longer supported — the
          // moddle Attribute class declaration + the attributes slot on
          // Element / Stream were removed; bpmn-moddle would error on
          // parsing any old BPMN containing <dexpi:attribute> elements.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let attrs: any[] = [];

          // Carrier-wrapped CompositionProperty form (preferred):
          //   <dexpi:components property="X">
          //     <dexpi:object type="Core/QualifiedValue">
          //       <dexpi:data property="Value">v</dexpi:data>
          //       <dexpi:data property="Unit">u</dexpi:data>
          //       ...optional Provenance/Range/Scope...
          //     </dexpi:object>
          //   </dexpi:components>
          // bpmn-moddle parses these as typed arrays (Stream.components,
          // Components.objects, Object.data). We read directly from the
          // typed accessors; if for any reason the typed slots are empty
          // we fall back to the $children walk below for legacy / opaque
          // pass-through content.
          if (attrs.length === 0) {
            const carrierAttrs = (dexpiStream.components || []).map((carrier: any) => {
              const propertyName = carrier.property ?? carrier.$attrs?.property ?? 'Unknown';
              const obj = (carrier.objects || carrier.$children || []).find((o: any) =>
                (o.$type || '').toLowerCase().includes('object')
              );
              const qvDataChildren = obj?.data || obj?.$children || [];
              const readData = (name: string): string => {
                for (const d of qvDataChildren) {
                  const prop = d.property ?? d.$attrs?.property;
                  if (prop === name) return d.body ?? d.$body ?? d._ ?? '';
                }
                return '';
              };
              // Value + Unit from the canonical nested PhysicalQuantity carrier
              // (flat fallback for pre-canonical saves).
              const { value: scalarValue, unit: scalarUnit } = readCanonicalScalar(qvDataChildren);
              // nameUri — QuantityKindReference URI carrier sibling of Data
              // inside the QualifiedValue. Project-extension on Core/Qualified
              // Value, used identically by ProcessStep + MaterialComponent.
              // Round-tripped here so re-saving doesn't strip authored URIs.
              let nameUri: string | undefined;
              const refsList = obj?.references || (obj?.$children ?? []);
              for (const r of refsList) {
                const rt = (r.$type || '').toLowerCase();
                if ((rt && rt !== 'dexpi:references' && rt !== 'references') && obj?.references) continue;
                const rp = r.property ?? r.$attrs?.property;
                if (rp === 'QuantityKindReference') {
                  nameUri = r.objects ?? r.uidRef ?? r.$attrs?.objects ?? r.$attrs?.uidRef;
                  break;
                }
              }
              const required = carrier.required === true || carrier.$attrs?.required === 'true';
              return {
                name: propertyName,
                value: scalarValue,
                ...(scalarUnit !== undefined ? { unit: scalarUnit } : {}),
                ...(nameUri !== undefined ? { nameUri } : {}),
                scope: readData('Scope') || 'Design',
                range: readData('Range') || 'Nominal',
                provenance: readData('Provenance') || 'Calculated',
                qualifier: readData('Qualifier') || 'Average',
                ...(required ? { required: true } : {}),
              };
            }).filter((a: any) => a.value);
            // Also pick up canonical flat <dexpi:data property="X">v</dexpi:data>
            // siblings — same shape ProcessStep migration introduced for
            // enum literals / plain strings on Stream-level attrs. Skip
            // structural Identifier / Label so they don't double up with
            // the dedicated emit paths in the transformer.
            const dataAttrs = (dexpiStream.data || []).map((d: any) => {
              const propertyName = d.property ?? d.$attrs?.property ?? '';
              const body = d.body ?? d.$body ?? d._ ?? '';
              if (!propertyName) return null;
              if (propertyName === 'Identifier' || propertyName === 'Label') return null;
              if (!body) return null;
              return { name: propertyName, value: String(body) };
            }).filter((a: any) => a);
            const merged = [...carrierAttrs, ...dataAttrs];
            if (merged.length > 0) attrs = merged;
          }

          // Legacy bare-name format (kept as fallback for files saved
          // before the carrier migration): <Stream><MassFlow><Value/>...
          if (attrs.length === 0 && dexpiStream.$children) {

            // Reference-shaped children (point at MaterialState / MaterialTemplate
            // by uidRef) are NOT property values; they're handled separately
            // below. The legacy folk name was TemplateReference; the canonical
            // DEXPI name is MaterialTemplateReference (per Process.xml line
            // 4387, the property on Stream is MaterialTemplateReference). We
            // accept both so older saves still round-trip.
            const REFERENCE_TYPES = new Set([
              'MaterialStateReference',
              'MaterialTemplateReference',
              'TemplateReference', // legacy folk name; back-compat
              'StreamReference',
            ]);
            attrs = dexpiStream.$children
              .filter((child: any) => !REFERENCE_TYPES.has(child.$type))
              .map((child: any) => {
                // Child is like <MassFlow>..., extract name from $type
                const attributeName = child.$type || 'Unknown';
                
                // Try to find Value and Unit children
                let value = '';
                let unit = '';
                const provenance = child.Provenance || '';
                const range = child.Range || '';
                
                if (child.$children) {
                  const valueChild = child.$children.find((c: any) => c.$type === 'Value');
                  const unitChild = child.$children.find((c: any) => c.$type === 'Unit');
                  
                  if (valueChild) {
                    value = valueChild.$body || valueChild._ || '';
                  }
                  if (unitChild) {
                    unit = unitChild.$body || unitChild._ || '';
                  }
                }
                
                // Also check direct properties (some formats might store it differently)
                if (!value && child.Value) {
                  if (typeof child.Value === 'object' && child.Value.$body) {
                    value = child.Value.$body;
                  } else {
                    value = child.Value;
                  }
                }
                if (!unit && child.Unit) {
                  if (typeof child.Unit === 'object' && child.Unit.$body) {
                    unit = child.Unit.$body;
                  } else {
                    unit = child.Unit;
                  }
                }
                
                return {
                  name: attributeName,
                  value: value,
                  unit: unit,
                  mode: range || 'Design',
                  qualifier: provenance || 'Average'
                };
              });
          }
          
          // Stream data already set above with port refs - don't overwrite!
          setAttributes(Array.isArray(attrs) ? attrs : []);
          
          // Extract MaterialStateReference and MaterialTemplateReference.
          // Prefer the typed dexpi:references array bpmn-moddle now exposes
          // (Stream.references); fall back to walking $children for legacy
          // bare-name forms <MaterialStateReference uidRef="..."/>.
          {
            const findRef = (propertyName: string): any => {
              // Typed accessor (carrier-wrapped form)
              const fromTyped = (dexpiStream.references || []).find((r: any) => {
                const prop = r.property ?? r.$attrs?.property;
                return prop === propertyName;
              });
              if (fromTyped) return fromTyped;
              // Legacy fallbacks
              if (dexpiStream.$children) {
                for (const c of dexpiStream.$children as any[]) {
                  const t = (c.$type || '').toLowerCase();
                  if ((t === 'dexpi:references' || t === 'references') &&
                      (c.property ?? c.$attrs?.property) === propertyName) {
                    return c;
                  }
                  if (c.$type === propertyName) return c;
                }
              }
              return null;
            };
            const stateRef = findRef('MaterialStateReference');
            const templateRef =
              findRef('MaterialTemplateReference') ?? findRef('TemplateReference');

            if (stateRef?.uidRef) {
              setCurrentStateUidRef(stateRef.uidRef);
              // Find the actual MaterialState from DataObjectReference elements
              const elementRegistry = modeler.get('elementRegistry');
              const allElements = elementRegistry.getAll();
              const stateDataObjs = findAllMaterialStatesContainers(allElements);
              
              let foundState = null;
              for (const dataObj of stateDataObjs) {
                if (dataObj?.businessObject?.extensionElements?.values) {
                  const state = dataObj.businessObject.extensionElements.values.find((val: any) => 
                    (val.$type === 'MaterialState' || val.$type?.includes('MaterialState')) && val.uid === stateRef.uidRef
                  );
                  if (state) {
                    foundState = state;
                    // Add reference metadata if present
                    if (stateRef.Provenance || stateRef.Range) {
                      foundState._refProvenance = stateRef.Provenance;
                      foundState._refRange = stateRef.Range;
                    }
                    break;
                  }
                }
              }
              
              setMaterialState(foundState);
            } else {
              setCurrentStateUidRef('');
            }
            
            setCurrentTemplateUidRef(templateRef?.uidRef ?? '');

            // Discover all MaterialTemplate Objects declared anywhere in the
            // project. Mirrors the MaterialState gathering above. Templates
            // live under DataObjectReference elements (any name), in their
            // extensionElements.values as <dexpi:MaterialTemplate uid="..."/>
            // entries. We need all of them to power the editable dropdown.
            const elementRegistry = modeler.get('elementRegistry');
            const allElements = elementRegistry.getAll();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const allTemplates: any[] = [];
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            for (const el of allElements as any[]) {
              if (el.type !== 'bpmn:DataObjectReference') continue;
              const vals = el.businessObject?.extensionElements?.values;
              if (!Array.isArray(vals)) continue;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              for (const val of vals as any[]) {
                if (!val || !val.uid) continue;
                const t = (val.$type || '').toString();
                // Match MaterialTemplate, dexpi:MaterialTemplate; reject
                // ListOfMaterialComponents and MaterialComponent (which
                // contain "MaterialComponent" substring but aren't templates).
                if (t === 'MaterialTemplate' || t === 'dexpi:MaterialTemplate' ||
                    (t.endsWith(':MaterialTemplate') || t.endsWith('/MaterialTemplate'))) {
                  allTemplates.push(val);
                }
              }
            }
            setAllMaterialTemplates(allTemplates);

            if (templateRef?.uidRef) {
              // Resolve the currently-bound template for the read-only info card.
              const template = allTemplates.find(t => t.uid === templateRef.uidRef);
              setMaterialTemplate(template ?? null);
            }
          }
        } else {
          setHasData(false);
          setStreamData({});
          setAttributes([]);
          setMaterialState(null);
          setMaterialTemplate(null);
        }
      } else {
        setHasData(false);
        setStreamData({});
        setAttributes([]);
        setMaterialState(null);
        setMaterialTemplate(null);
      }
    }
  }, [element]);

  const updateStream = (updates: Partial<DexpiStream>) => {
    if (!modeler || !element) return;

    const modeling = modeler.get('modeling');
    const moddle = modeler.get('moddle');
    const businessObject = element.businessObject;

    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = moddle.create('bpmn:ExtensionElements');
    }

    let dexpiStream = extensionElements.values?.find(
      (e: any) => e.$type === 'dexpi:Stream'
    );

    if (!dexpiStream) {
      dexpiStream = moddle.create('dexpi:Stream');
      if (!extensionElements.values) {
        // eslint-disable-next-line react-hooks/immutability
        extensionElements.values = [];
      }
      extensionElements.values.push(dexpiStream);
    }

    // Intercept attribute updates and translate the panel's flat array view
    // into canonical-carrier moddle children. Same shape ProcessStep +
    // MaterialComponent emit (reused via attrsToCanonicalCarriers). The
    // reader ignores the legacy <dexpi:attribute> slot — clearing it here
    // ensures opening any old BPMN and saving produces a fully-canonical
    // file (no orphan legacy elements survive moddle round-trip).
    if ('attributes' in updates) {
      const moddle = modeler.get('moddle');
      const { data, components } = attrsToCanonicalCarriers(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (updates.attributes as any[]) ?? [],
        moddle,
        augmentedRegistry,
        streamClassName,
      );
      dexpiStream.data = data;
      dexpiStream.components = components;
      const { attributes: _drop, ...rest } = updates as Record<string, unknown>;
      Object.assign(dexpiStream, rest);
    } else {
      Object.assign(dexpiStream, updates);
    }
    setStreamData({ ...streamData, ...updates });

    modeling.updateProperties(element, {
      extensionElements
    });
  };

  /**
   * Update the stream's MaterialTemplateReference. Empty string clears the
   * reference; a non-empty uidRef sets a new <dexpi:references property=
   * "MaterialTemplateReference" uidRef="X"/> on the dexpi:Stream, replacing
   * any existing one. Process.xml declares this ReferenceProperty on Stream
   * (lower=0 upper=1, target /Process.MaterialTemplate); the dropdown writes
   * the canonical shape the transformer's extract reads at line 1562.
   */
  const updateTemplateRef = (newUidRef: string) => {
    if (!modeler || !element) return;
    const modeling = modeler.get('modeling');
    const moddle = modeler.get('moddle');
    const businessObject = element.businessObject;
    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = moddle.create('bpmn:ExtensionElements');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let dexpiStream = (extensionElements.values ?? []).find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (e: any) => e.$type === 'dexpi:Stream'
    );
    if (!dexpiStream) {
      dexpiStream = moddle.create('dexpi:Stream');
      if (!extensionElements.values) {
        // eslint-disable-next-line react-hooks/immutability
        extensionElements.values = [];
      }
      extensionElements.values.push(dexpiStream);
    }
    // Filter existing references to drop any MaterialTemplateReference (and
    // its legacy TemplateReference alias); rebuild from scratch.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const refs = (dexpiStream.references ?? []).filter((r: any) =>
      r?.property !== 'MaterialTemplateReference' && r?.property !== 'TemplateReference'
    );
    if (newUidRef) {
      refs.push(moddle.create('dexpi:References', {
        property: 'MaterialTemplateReference',
        uidRef: newUidRef,
      }));
    }
    dexpiStream.references = refs;
    setCurrentTemplateUidRef(newUidRef);
    // Refresh the read-only info card to match.
    const newTpl = allMaterialTemplates.find(t => t.uid === newUidRef);
    setMaterialTemplate(newTpl ?? null);

    modeling.updateProperties(element, { extensionElements });
  };

  // Smart default for MaterialTemplateReference: when the stream has no
  // current template binding AND the project declares exactly one
  // MaterialTemplate, pre-bind to that one. Saves the user a click in the
  // overwhelmingly common single-template project. Multi-template projects
  // require an explicit pick (no guessing).
  React.useEffect(() => {
    if (!hasData) return;
    if (currentTemplateUidRef) return;          // already bound — keep
    if (allMaterialTemplates.length !== 1) return; // 0 or 2+ → no default
    updateTemplateRef(allMaterialTemplates[0].uid);
    // updateTemplateRef captures `element`/`modeler`/`allMaterialTemplates`
    // by closure; running once per stream-selection settles by writing the
    // ref and updating currentTemplateUidRef, which exits the effect on
    // subsequent renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData, allMaterialTemplates, currentTemplateUidRef]);

  // Auto-create empty placeholder attributes for required-but-not-auto-emitted
  // properties on the wrapping Stream class (e.g. InformationFlow.InformationValue).
  // Same mechanics as the step-attribute editor: empty value → transformer
  // skips emission → cardinality validator flags missing → user fills in.
  //
  // Depend on `attributes` so this runs *after* the load useEffect populates
  // state from BPMN — otherwise we'd race the load and risk overwriting
  // the BPMN's existing attributes with just placeholders. The set-
  // difference + early-exit guard makes the post-add re-run a no-op, so no
  // infinite loop.
  React.useEffect(() => {
    if (!augmentedRegistry || !element) return;
    const present = new Set(attributes.map((a: any) => a?.name).filter(Boolean));
    const needed = computeRequiredPlaceholderProps(augmentedRegistry, streamClassName)
      .filter(p => !present.has(p));
    if (needed.length === 0) return;
    const placeholders = needed.map(propName => ({
      name: propName,
      value: '',
      required: true,
    }));
    const updated = [...attributes, ...placeholders];
    setAttributes(updated);
    updateStream({ attributes: updated });
  // updateStream is closure-stable enough for this; eslint can't statically
  // verify but the captured `streamData`/`element` reference stays valid
  // for one effect tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributes, streamClassName, augmentedRegistry, element]);

  // Row key of the attribute just added: its row starts open.
  const [addedAttribute, setAddedAttribute] = React.useState('');
  const addAttribute = () => {
    const newAttr = {
      name: 'New Attribute',
      value: '',
      unit: '',
      scope: 'Design',
      range: 'Nominal',
      provenance: 'Calculated',
      qualifier: 'Average',
    };

    const updatedAttrs = [...attributes, newAttr];
    setAttributes(updatedAttrs);
    updateStream({ attributes: updatedAttrs });
  };

  const removeAttribute = (index: number) => {
    const updatedAttrs = attributes.filter((_, i) => i !== index);
    setAttributes(updatedAttrs);
    updateStream({ attributes: updatedAttrs });
  };

  const updateAttribute = (index: number, updates: any) => {
    const updatedAttrs = attributes.map((attr, i) => {
      if (i === index) {
        return {
          name: updates.name !== undefined ? updates.name : attr.name,
          nameUri: updates.nameUri !== undefined ? updates.nameUri : attr.nameUri,
          value: updates.value !== undefined ? updates.value : attr.value,
          unit: updates.unit !== undefined ? updates.unit : attr.unit,
          scope: updates.scope !== undefined ? updates.scope : attr.scope,
          range: updates.range !== undefined ? updates.range : attr.range,
          provenance: updates.provenance !== undefined ? updates.provenance : attr.provenance,
          qualifier: updates.qualifier !== undefined ? updates.qualifier : attr.qualifier,
          required: 'required' in updates ? updates.required : attr.required,
        };
      }
      return attr;
    });
    setAttributes(updatedAttrs);
    updateStream({ attributes: updatedAttrs });
  };

  if (!element || (
    element.type !== 'bpmn:SequenceFlow' &&
    element.type !== 'bpmn:Association' &&
    element.type !== 'bpmn:DataOutputAssociation' &&
    element.type !== 'bpmn:DataInputAssociation'
  )) {
    return null;
  }


  const isDataAssociation = ['bpmn:Association', 'bpmn:DataOutputAssociation', 'bpmn:DataInputAssociation'].includes(element.type);
  const chainTouchesInstrumentation = (() => {
    if (!isDataAssociation) return false;
    const typeOfTask = (el: any): string => {
      const vals = el?.businessObject?.extensionElements?.values;
      const de = Array.isArray(vals)
        ? vals.find((v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element')
        : undefined;
      return de?.dexpiType || de?.type || '';
    };
    const dataObj = [element.source, element.target].find(
      (el: any) => el?.type === 'bpmn:DataObjectReference'
    );
    if (!dataObj) return false;
    return [...(dataObj.incoming || []), ...(dataObj.outgoing || [])].some((c: any) => {
      const other = c.source === dataObj ? c.target : c.source;
      const t = other ? typeOfTask(other) : '';
      return !!t && DEXPI_REGISTRY.hasAncestor(t, 'InstrumentationActivity');
    });
  })();

  if (chainTouchesInstrumentation) {
    // Measured-variable link: the association itself carries nothing in the
    // export — the variable lives on the data object, the references on the
    // instrumentation activity. Offer orientation instead of dead editors.
    return (
      <div className="stream-properties-panel">
        <div className="notice">
          Part of a measured-variable link: instrumentation activity, data
          object, process step.
        </div>
        <div style={{ fontSize: '0.85rem', color: 'var(--ink-2)', lineHeight: 1.5 }}>
          This connection has no properties of its own. Click the data object
          (the page-like shape) to pick the variable and author its value —
          it exports as a <code>Core/QualifiedValue</code> parameter slot on
          the measured step, referenced by the instrumentation activity via{' '}
          <code>MeasuredVariableReference</code>.
        </div>
      </div>
    );
  }

  return (
    <div className="stream-properties-panel">
      <div className="property-group">
        <label>
          Stream Name:
          <input 
            type="text" 
            value={streamName} 
            onChange={(e) => {
              const newName = e.target.value;
              setStreamName(newName);
              const modeling = modeler.get('modeling');
              modeling.updateProperties(element, { name: newName });
            }}
          />
        </label>
      </div>

      <div className="property-group">
        <label>Stream Type:</label>
        {['bpmn:Association','bpmn:DataOutputAssociation','bpmn:DataInputAssociation'].includes(element.type) ? (
          <div style={{ padding: '6px 0', fontSize: '0.9rem', color: 'var(--ink)' }}>
            Information Flow
          </div>
        ) : (
          <select
            value={streamData.streamType || 'MaterialFlow'}
            onChange={(e) => updateStream({ streamType: e.target.value as any })}
          >
            <option value="MaterialFlow">Material Flow</option>
            <option value="ThermalEnergyFlow">Thermal Energy Flow</option>
            <option value="MechanicalEnergyFlow">Mechanical Energy Flow</option>
            <option value="ElectricalEnergyFlow">Electrical Energy Flow</option>
            <option value="EnergyFlow">Energy Flow — generic</option>
          </select>
        )}
      </div>

      {/* Material State Information — material streams only; an information
          flow between steps carries no material state */}
      {element.type === 'bpmn:SequenceFlow' && (
      <div className="property-group panel-card">
        <h4>Material State</h4>
        <label style={{ marginBottom: '8px', display: 'block' }}>
          Select State:
          <select 
            value={currentStateUidRef} 
            onChange={(e) => {
              const newUid = e.target.value;
              const moddle = modeler.get('moddle');
              const modeling = modeler.get('modeling');
              const businessObject = element.businessObject;
              
              if (!businessObject.extensionElements) {
                // eslint-disable-next-line react-hooks/immutability
                businessObject.extensionElements = moddle.create('bpmn:ExtensionElements');
              }
              if (!businessObject.extensionElements.values) {
                // eslint-disable-next-line react-hooks/immutability
                businessObject.extensionElements.values = [];
              }
              
              let dexpiStream = businessObject.extensionElements.values.find(
                (e: any) => e.$type === 'Stream' || e.$type?.includes('Stream')
              );
              
              if (!dexpiStream) {
                dexpiStream = moddle.create('Stream');
                // eslint-disable-next-line react-hooks/immutability
                dexpiStream.$children = [];
                businessObject.extensionElements.values.push(dexpiStream);
              }
              
              if (!dexpiStream.$children) {
                // eslint-disable-next-line react-hooks/immutability
                dexpiStream.$children = [];
              }
              
              // Update or create MaterialStateReference
              let stateRef = dexpiStream.$children.find((c: any) => c.$type === 'MaterialStateReference');
              if (stateRef) {
                stateRef.uidRef = newUid;
              } else {
                stateRef = moddle.create('MaterialStateReference');
                stateRef.uidRef = newUid;
                dexpiStream.$children.push(stateRef);
              }
              
              modeling.updateProperties(element, {
                extensionElements: businessObject.extensionElements
              });
              
              setCurrentStateUidRef(newUid);
              // Trigger re-render
              const newState = allMaterialStates.find(s => s.uid === newUid);
              setMaterialState(newState || null);
            }}
            style={{ width: '100%', padding: '4px', marginTop: '4px' }}
          >
            <option value="">-- No State --</option>
            {allMaterialStates.map((state: any) => {
              const label = readDexpiData(state, 'Label');
              const identifier = readDexpiData(state, 'Identifier');
              return (
                <option key={state.uid} value={state.uid}>
                  {label} ({identifier})
                </option>
              );
            })}
          </select>
        </label>
        {materialState && (
        <div style={{ fontSize: '0.9rem' }}>
          <div><strong>Label:</strong> {readDexpiData(materialState, 'Label')}</div>
          <div><strong>Identifier:</strong> {readDexpiData(materialState, 'Identifier')}</div>
          <div><strong>UID:</strong> <code style={{ background: 'var(--surface-2)', padding: '2px 6px', borderRadius: '3px', fontSize: '0.85em' }}>{materialState.uid}</code></div>
            {(materialState._refProvenance || materialState._refRange) && (
              <div style={{ marginTop: '8px', padding: '6px', background: 'var(--surface)', borderRadius: '3px', fontSize: '0.85rem' }}>
                {materialState._refProvenance && <div><strong>Reference Provenance:</strong> {materialState._refProvenance}</div>}
                {materialState._refRange && <div><strong>Reference Range:</strong> {materialState._refRange}</div>}
              </div>
            )}
            {(() => {
              // Resolve the Process.xml-aligned chain at render time:
              //   MaterialState.State → MaterialStateType.Composition → Composition
              // State + Composition references are stored as carrier
              // entries (<dexpi:references property="State" uidRef="X"/>);
              // their resolved moddle objects live in extensionByUid.
              // Falls back to the legacy inline-Flow shape when carriers
              // are absent (older saved BPMN files).
              const refUid = (typeName: string) => {
                // Typed accessor first
                if (Array.isArray(materialState.references)) {
                  const r = materialState.references.find((x: any) =>
                    (x.property ?? x.$attrs?.property) === typeName
                  );
                  if (r) return r.uidRef ?? r.$attrs?.uidRef;
                }
                // $children fallback
                const ref = (materialState.$children ?? []).find((c: any) => {
                  const ll = (c.$type || '').toLowerCase();
                  return (ll === 'dexpi:references' || ll === 'references') &&
                    (c.property === typeName || c.$attrs?.property === typeName);
                });
                return ref?.uidRef ?? ref?.$attrs?.uidRef;
              };
              const stateTypeUid = refUid('State');
              const stateType = stateTypeUid ? extensionByUid.get(stateTypeUid) : null;
              let composition: any = null;
              if (stateType) {
                // Typed accessor first
                let compUid: string | undefined;
                if (Array.isArray(stateType.references)) {
                  const r = stateType.references.find((x: any) =>
                    (x.property ?? x.$attrs?.property) === 'Composition'
                  );
                  if (r) compUid = r.uidRef ?? r.$attrs?.uidRef;
                }
                // $children fallback
                if (!compUid && stateType.$children) {
                  const compRef = stateType.$children.find((c: any) => {
                    const ll = (c.$type || '').toLowerCase();
                    return (ll === 'dexpi:references' || ll === 'references') &&
                      (c.property === 'Composition' || c.$attrs?.property === 'Composition');
                  });
                  compUid = compRef?.uidRef ?? compRef?.$attrs?.uidRef;
                }
                if (compUid) composition = extensionByUid.get(compUid);
              }
              // State-level scalar MoleFlow lives on MaterialStateType
              // (Profile-extension parallel to the schema's scalar
              // MassFlow / VolumeFlow); Composition.MoleFlow is a
              // different concept (per-component vector) that TEP
              // doesn't use at the state-total level.

              // Helper: read a Components-carrier QualifiedValue for a
              // given property name ('MoleFlow', 'MoleFractiona', etc.)
              const readQualifiedValue = (parent: any, propName: string): { values: string[]; unit: string } | null => {
                if (!parent) return null;
                // Locate the Components carrier by property name. Prefer
                // typed accessor; fall back to $children walking.
                let carrier: any | null = null;
                if (Array.isArray(parent.components)) {
                  carrier = parent.components.find((c: any) =>
                    (c.property ?? c.$attrs?.property) === propName
                  ) ?? null;
                }
                if (!carrier && parent.$children) {
                  carrier = parent.$children.find((c: any) => {
                    const ll = (c.$type || '').toLowerCase();
                    return (ll === 'dexpi:components' || ll === 'components') &&
                      ((c.property ?? c.$attrs?.property) === propName);
                  }) ?? null;
                }
                if (!carrier) return null;
                // Carrier's inner Object: typed `objects` array first.
                const objList = carrier.objects ?? carrier.$children ?? [];
                const obj = objList.find((o: any) =>
                  (o.$type || '').toLowerCase().includes('object')
                );
                if (!obj) return null;
                // Object's data entries: typed `data` first, $children fallback.
                const dataList = obj.data ?? obj.$children ?? [];
                const values: string[] = [];
                let unit = '';
                // A Value/Values entry either carries its text body directly
                // (flat authoring) or wraps an AggregatedDataValue — the
                // canonical PhysicalQuantity / PhysicalQuantityVector shape —
                // whose own Data children carry the actual Value/Values and
                // Unit entries. Structural dispatch only: descend exactly
                // when the aggregate child is present.
                const readEntries = (list: any[]) => {
                  for (const d of list) {
                    const ll = (d.$type || '').toLowerCase();
                    // Typed-data entries don't carry a $type prefix the same
                    // way pass-through ones do; allow either.
                    if (ll && ll !== 'dexpi:data' && ll !== 'data') continue;
                    const prop = d.property ?? d.$attrs?.property;
                    const body = String(d.body ?? d.$body ?? d._ ?? '').trim();
                    if (prop === 'Value' || prop === 'Values') {
                      const agg = d.aggregatedDataValue ??
                        (d.$children ?? []).find((c: any) =>
                          (c.$type || '').toLowerCase().endsWith('aggregateddatavalue'));
                      if (agg) {
                        readEntries(agg.data ?? agg.$children ?? []);
                      } else if (body) {
                        values.push(body);
                      }
                    } else if (prop === 'Unit' && body) {
                      unit = body;
                    }
                  }
                };
                readEntries(dataList);
                return { values, unit };
              };

              // Legacy inline-Flow fallback for fixtures saved before the
              // restructure — reuse the previous shape's reads here so
              // older BPMN files still render some Flow info.
              const flowChild = (materialState.$children ?? []).find((c: any) => c.$type === 'Flow');
              const legacyMoleFlow = flowChild?.$children?.find((c: any) => c.$type === 'MoleFlow');
              const legacyComposition = flowChild?.$children?.find((c: any) => c.$type === 'Composition');

              const moleFlow = stateType
                ? readQualifiedValue(stateType, 'MoleFlow')
                : (legacyMoleFlow ? {
                    values: [legacyMoleFlow.$children?.find((c: any) => c.$type === 'Value')?.$body || ''],
                    unit: legacyMoleFlow.$children?.find((c: any) => c.$type === 'Unit')?.$body || '',
                  } : null);

              const fractions = composition
                ? (readQualifiedValue(composition, 'MoleFractiona') ??
                   readQualifiedValue(composition, 'MoleFractions') ??
                   readQualifiedValue(composition, 'MassFractions'))
                : null;
              const legacyFractions = legacyComposition?.$children?.filter((c: any) => c.$type === 'Fraction') ?? [];
              const fractionValues = fractions?.values ??
                legacyFractions.map((f: any) =>
                  f.$children?.find((c: any) => c.$type === 'Value')?.$body || '0');
              // Names for the fraction rows. DEXPI encodes a composition as
              // a bare value vector whose positions pair with the bound
              // MaterialTemplate's ListOfComponents order (References
              // carrier, whitespace-separated object uids), so fraction i
              // belongs to component i. Resolve each listed uid to its
              // MaterialComponent entry and show Label (Identifier as
              // fallback); rows without a resolvable entry keep the
              // positional "Component N" label.
              const componentNames: string[] = (() => {
                if (!materialTemplate) return [];
                let tokens: string[] = [];
                if (Array.isArray(materialTemplate.references)) {
                  const r = materialTemplate.references.find((x: any) =>
                    (x.property ?? x.$attrs?.property) === 'ListOfComponents');
                  if (r) tokens = String(r.objects ?? r.uidRef ?? '').split(/\s+/).filter(Boolean);
                }
                if (tokens.length === 0 && materialTemplate.$children) {
                  const carrier = materialTemplate.$children.find((c: any) => {
                    const ll = (c.$type || '').toLowerCase();
                    return (ll === 'dexpi:references' || ll === 'references') &&
                      ((c.property ?? c.$attrs?.property) === 'ListOfComponents');
                  });
                  if (carrier) tokens = String(carrier.objects ?? carrier.uidRef ?? '').split(/\s+/).filter(Boolean);
                  if (tokens.length === 0) {
                    // Legacy bare-name wrapper with uidRef children — the
                    // same shapes MaterialLibraryPanel accepts on load.
                    const wrapper = materialTemplate.$children.find((c: any) =>
                      c.$type === 'ListOfComponents' ||
                      c.$type === 'ListOfMaterialComponents' ||
                      (c.$type || '').includes('ListOfMaterialComponents'));
                    for (const child of wrapper?.$children ?? []) {
                      const uidRef = child.uidRef ?? child.$attrs?.uidRef;
                      if (uidRef) tokens.push(uidRef);
                    }
                  }
                }
                return tokens.map((tok: string) => {
                  const comp = extensionByUid.get(tok.replace(/^#/, ''));
                  if (!comp) return '';
                  const label = readDexpiData(comp, 'Label');
                  if (label && label !== 'N/A') return label;
                  const identifier = readDexpiData(comp, 'Identifier');
                  return identifier && identifier !== 'N/A' ? identifier : '';
                });
              })();
              const readDisplay = (parent: any): string | undefined => {
                if (!parent) return undefined;
                if (Array.isArray(parent.data)) {
                  const d = parent.data.find((x: any) =>
                    (x.property ?? x.$attrs?.property) === 'Display'
                  );
                  if (d) return d.body ?? d.$body ?? d._ ?? undefined;
                }
                if (parent.$children) {
                  const d = parent.$children.find((c: any) => {
                    const ll = (c.$type || '').toLowerCase();
                    return (ll === 'dexpi:data' || ll === 'data') &&
                      ((c.property ?? c.$attrs?.property) === 'Display');
                  });
                  if (d) return d.body ?? d.$body ?? undefined;
                }
                return undefined;
              };
              const display = composition
                ? readDisplay(composition)
                : legacyComposition?.$children?.find((c: any) => c.$type === 'Display')?.$body;

              if (!moleFlow && fractionValues.length === 0) return null;

              return (
                <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--line)' }}>
                  <strong>Flow Properties:</strong>
                  {moleFlow && (
                    <div>• Mole Flow: {moleFlow.values[0]} {moleFlow.unit}</div>
                  )}
                  {fractionValues.length > 0 && (
                    <div style={{ marginTop: '8px' }}>
                      <strong>Composition:</strong>
                      <div style={{ marginLeft: '12px', fontSize: '0.85rem' }}>
                        {display && <div>Display: {display}</div>}
                        <div style={{ marginTop: '4px' }}>
                          <strong>Fractions:</strong>
                          {fractionValues.map((v: string, idx: number) => {
                            const value = parseFloat(v) || 0;
                            // Scale by the authored Display literal — Percent
                            // values are already 0–100; everything else keeps
                            // the pre-existing fraction (0–1) convention.
                            const pct = display === 'Percent' ? value : value * 100;
                            return <div key={idx}>  {componentNames[idx] || `Component ${idx + 1}`}: {pct.toFixed(2)}%</div>;
                          })}
                          <div style={{ marginTop: '2px', fontWeight: 'bold' }}>
                            Total: {(fractionValues.reduce((sum: number, v: string) => sum + (parseFloat(v) || 0), 0) * (display === 'Percent' ? 1 : 100)).toFixed(2)}%
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>
      )}

      {/* MaterialTemplateReference editor — Process.xml declares the
          reference on Stream (lower=0 upper=1, target /Process.MaterialTemplate).
          Dropdown is populated from every MaterialTemplate Object found in
          the project. Empty value clears the reference. Material streams
          only, like the Material State block above. */}
      {element.type === 'bpmn:SequenceFlow' && allMaterialTemplates.length > 0 && (
        <div className="property-group panel-card">
          <h4>Material Template</h4>
          <label>
            Reference:
            <select
              value={currentTemplateUidRef}
              onChange={(e) => updateTemplateRef(e.target.value)}
            >
              <option value="">— none —</option>
              {allMaterialTemplates.map(t => {
                const label = readDexpiData(t, 'Label') || readDexpiData(t, 'Identifier') || t.uid;
                return <option key={t.uid} value={t.uid}>{label}</option>;
              })}
            </select>
          </label>
          {materialTemplate && (
            <div style={{ fontSize: '0.85rem', marginTop: '8px', color: 'var(--ink-2)' }}>
              <div><strong>Identifier:</strong> {readDexpiData(materialTemplate, 'Identifier')}</div>
              <div><strong>Components:</strong> {readDexpiData(materialTemplate, 'NumberOfMaterialComponents')}</div>
              <div><strong>Phases:</strong> {readDexpiData(materialTemplate, 'NumberOfPhases')}</div>
            </div>
          )}
        </div>
      )}

      <div className="property-group">
        <div className="section-head">
          <h4>Stream Attributes <span>{attributes.length}</span></h4>
          <button onClick={() => { setAddedAttribute(`${element.id}:${attributes.length}`); addAttribute(); }} className="btn-add-port" data-tour="add-attribute">Add Attribute</button>
        </div>
        
        {attributes.map((attr, index) => (
          <Fold
            key={`${element.id}:${index}`}
            defaultOpen={addedAttribute === `${element.id}:${index}`}
            summary={<>
              <strong>{attr.name}</strong>
              <span className="port-note">{[attr.value, attr.unit].filter(Boolean).join(' ')}</span>
              <button onClick={() => removeAttribute(index)} className="btn-remove" aria-label={`Remove ${attr.name}`} title="Remove">×</button>
            </>}
          >
            <AttributeNameValueRow
              attr={attr}
              registry={augmentedRegistry}
              className={streamClassName}
              onChange={(updates) => updateAttribute(index, updates)}
              betweenNameAndValue={
                <label>
                  Attribute URI:
                  <input
                    type="text"
                    value={attr.nameUri || ''}
                    onChange={(e) => updateAttribute(index, { nameUri: e.target.value })}
                    placeholder="e.g. https://qudt.org/vocab/quantitykind/MassFlowRate"
                    style={{ fontFamily: 'monospace', fontSize: '0.85em' }}
                  />
                </label>
              }
            />

            <UnitField
              attr={attr}
              registry={augmentedRegistry}
              className={streamClassName}
              onChange={(unit) => updateAttribute(index, { unit })}
            />

            <label>
              Scope:
              <select
                value={attr.scope || ''}
                onChange={(e) => updateAttribute(index, { scope: e.target.value })}
              >
                <option value="">-- Select Scope --</option>
                {(DEXPI_REGISTRY.getEnumerationLiterals('Scope') ?? []).map(scope => (
                  <option key={scope} value={scope}>{scope}</option>
                ))}
              </select>
            </label>

            <label>
              Range:
              <select 
                value={attr.range || ''}
                onChange={(e) => updateAttribute(index, { range: e.target.value })}
              >
                <option value="">-- Select Range --</option>
                {(DEXPI_REGISTRY.getEnumerationLiterals('QuantityRange') ?? []).map(range => (
                  <option key={range} value={range}>{range}</option>
                ))}
              </select>
            </label>

            <label>
              Provenance:
              <select
                value={attr.provenance || ''}
                onChange={(e) => updateAttribute(index, { provenance: e.target.value })}
              >
                <option value="">-- Select Provenance --</option>
                {(DEXPI_REGISTRY.getEnumerationLiterals('QuantityProvenance') ?? []).map(prov => (
                  <option key={prov} value={prov}>{prov}</option>
                ))}
              </select>
            </label>

            {(() => {
              const lock = attr.name && augmentedRegistry
                ? lookupRequiredSource(augmentedRegistry, streamClassName, attr.name)
                : null;
              const lockedOn = lock !== null;
              return (
                <>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                    <input
                      type="checkbox"
                      checked={lockedOn ? true : !!attr.required}
                      disabled={lockedOn}
                      onChange={(e) => updateAttribute(index, { required: e.target.checked || undefined })}
                    />
                    <span style={lockedOn ? { color: 'var(--ink-2)' } : undefined}>
                      Required in generated Profile
                    </span>
                  </label>
                  {lockedOn && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--ink-2)', marginTop: '2px', marginLeft: '22px' }}>
                      {lock!.source === 'dexpi'
                        ? `Required by DEXPI (${lock!.sourceName}) on ${streamClassName} — Profiles narrow but never loosen, so this cannot be unset.`
                        : `Required by loaded Profile "${lock!.sourceName}" on ${streamClassName} — to override, regenerate without that Profile loaded.`}
                    </div>
                  )}
                  {!lockedOn && attr.required && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--ink-2)', marginTop: '2px', marginLeft: '22px' }}>
                      The Profile generator will narrow this property's lower bound
                      to 1 for the Stream's class. DEXPI's lower=0 default is
                      overridden — on reload, the loaded Profile takes precedence.
                    </div>
                  )}
                </>
              );
            })()}
          </Fold>
        ))}
      </div>

      {/* Editor internals — the BPMN element id and the resolved port ids
          this stream binds to. Day-to-day modeling never needs them (ports
          are created and bound automatically), so they sit behind a
          disclosure at the bottom instead of leading the panel. */}
      <details className="property-group" style={{ marginTop: '12px', borderTop: '1px solid var(--line)', paddingTop: '8px' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600, color: 'var(--ink-2)' }}>
          Technical details
        </summary>
        <div style={{ marginTop: '8px' }}>
          <div className="property-group">
            <label>
              UID:
              <input
                type="text"
                value={element.businessObject.id || ''}
                readOnly
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--ink-2)' }}
              />
            </label>
          </div>

          <div className="property-group">
            <label>
              Source Port Ref:
              <input
                type="text"
                value={streamData.sourcePortId || streamData.sourcePortRef || ''}
                onChange={(e) => updateStream({ sourcePortId: e.target.value, sourcePortRef: undefined })}
                placeholder="Source port ID..."
              />
            </label>
          </div>

          <div className="property-group">
            <label>
              Target Port Ref:
              <input
                type="text"
                value={streamData.targetPortId || streamData.targetPortRef || ''}
                onChange={(e) => updateStream({ targetPortId: e.target.value, targetPortRef: undefined })}
                placeholder="Target port ID..."
              />
            </label>
          </div>
        </div>
      </details>
    </div>
  );
};
