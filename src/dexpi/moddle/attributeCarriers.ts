/**
 * The attributes of a step, stream or port, between the rows of the
 * properties panel and the carriers they are saved as in the BPMN file.
 */

import type { DexpiProcessClassRegistry } from '../../transformer/DexpiProcessClassRegistry';
import { buildCanonicalScalarValue, readCanonicalScalar } from './qualifiedValue';

/** Whether a carrier says that the generated Profile should require its property. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const isMarkedRequired = (carrier: any): boolean => carrier.required === true;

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
export function readAttributesFromDexpiElement(dexpiElement: any): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];

  // Canonical: flat data carriers (enum literals, boolean flags, simple strings).
  const dataChildren = Array.isArray(dexpiElement.data) ? dexpiElement.data : [];
  for (const d of dataChildren) {
    const propName = d.property ?? d.$attrs?.property ?? '';
    const body = d.body ?? d.$body ?? d._ ?? '';
    if (!propName) continue;
    out.push({ name: propName, value: String(body), ...(isMarkedRequired(d) ? { required: true } : {}) });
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
    const required = isMarkedRequired(carrier);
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
 * Rows without a name are dropped silently, and so are rows without a value
 * unless the user marked them as required for the generated Profile: that is
 * a statement about the class, which holds before there is a value.
 */
export function attrsToCanonicalCarriers(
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
    if (!attr?.name || (!attr.value && !attr.required)) continue;
    const value = attr.value ?? '';
    if (resolveKind(attr) === 'data') {
      const carrier = buildData(attr.name, value);
      if (attr.required) carrier.required = true;
      data.push(carrier);
      continue;
    }
    // Composition carrier with QV inner — same canonical-extension shape
    // streams + MaterialComponent already emit. The unit-bearing Value is
    // wrapped in the nested PhysicalQuantity carrier (canonical everywhere);
    // the non-conformant UnitReference Data child is no longer emitted (D6).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const qvData: any[] = [
      buildCanonicalScalarValue(moddle, value, attr.unit),
      // DisplayText (lower=1 on Core/QualifiedValue per Core.xml). Derive
      // deterministically from value + unit so the cardinality validator
      // stays clean on emit. Same convention transformer.ts and the
      // MaterialComponent path already use.
      buildData('DisplayText', attr.unit ? `${value} ${attr.unit}`.trim() : value),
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
