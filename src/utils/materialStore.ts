/**
 * Reads and writes material states and templates in the BPMN extension
 * elements. The material library, the material editor and the stream panel
 * all go through here, so what one of them saves the others (and the
 * transformer) read back.
 *
 * A material state is a chain of three entries that point at each other by
 * uid: MaterialState → MaterialStateType (scalar values) → Composition
 * (fractions). The entries sit either directly in the extension elements of a
 * data object or inside a Case. Edits change the existing entries in place,
 * so anything the forms do not show (Provenance, Range, extra data) is kept.
 *
 * Entries come in two shapes: typed moddle elements (`data`, `references`,
 * `components` arrays) and, in older files without the dexpi prefix, generic
 * ones that only have `$children`. Both are handled.
 */
import type { MaterialState, MaterialTemplate } from '../dexpi/moddle/materials';
import {
  buildCanonicalScalarValue,
  buildCanonicalVectorValue,
  readCanonicalScalar,
  readCanonicalVector,
} from '../dexpi/moddle/qualifiedValue';
import { parseDecimal } from '../transformer/parseDecimal';
import { findAllMaterialStatesContainers, isMaterialTemplatesContainer } from './materialContainers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ModdleVal = any;
type Slot = 'data' | 'references' | 'components';
type Scalar = NonNullable<NonNullable<MaterialState['flow']>['scalars']>[number];

const typeOf = (v: ModdleVal): string =>
  String(v?.$type ?? '').replace(/^dexpi:/i, '').toLowerCase();
const isGeneric = (v: ModdleVal): boolean => !v?.$descriptor || Boolean(v.$descriptor.isGeneric);
const propertyOf = (v: ModdleVal): string | undefined => v?.property ?? v?.$attrs?.property;
const bodyOf = (v: ModdleVal): string => String(v?.body ?? v?.$body ?? '').trim();

export const isMaterialState = (v: ModdleVal): boolean => typeOf(v) === 'materialstate';

// ── Carriers (<dexpi:data|references|components property="X">) ─────────────

const carriers = (el: ModdleVal, slot: Slot): ModdleVal[] => {
  const typed = el?.[slot];
  if (Array.isArray(typed)) return typed;
  return (el?.$children ?? []).filter((c: ModdleVal) => typeOf(c) === slot);
};

/** The children a carrier edit has to change: the typed slot or `$children`. */
const listOf = (el: ModdleVal, slot: Slot): ModdleVal[] =>
  (isGeneric(el) ? el.$children : el[slot]) ?? [];
const setList = (el: ModdleVal, slot: Slot, list: ModdleVal[]): void => {
  if (isGeneric(el)) el.$children = list;
  else el[slot] = list;
};

/** Matches `<data property="X">` and the legacy bare `<X>`. */
const matches = (c: ModdleVal, slot: Slot, property: string): boolean =>
  (typeOf(c) === slot && propertyOf(c) === property) || c?.$type === property;

const findCarrier = (el: ModdleVal, slot: Slot, property: string): ModdleVal | undefined =>
  listOf(el, slot).find(c => matches(c, slot, property));

/** Replace the carrier of `property`, or remove it when `next` is null. */
const setCarrier = (el: ModdleVal, slot: Slot, property: string, next: ModdleVal | null): void => {
  const list = listOf(el, slot);
  const at = list.findIndex(c => matches(c, slot, property));
  const rest = list.filter(c => !matches(c, slot, property));
  if (next) rest.splice(at < 0 ? rest.length : at, 0, next);
  setList(el, slot, rest);
};

const setText = (moddle: ModdleVal, el: ModdleVal, property: string, value: string): void => {
  const existing = findCarrier(el, 'data', property);
  if ((existing ? bodyOf(existing) : '') === value.trim()) return;
  setCarrier(el, 'data', property, value.trim()
    ? moddle.create('dexpi:Data', { property, body: value })
    : null);
};

const readRef = (el: ModdleVal, property: string): string => {
  const ref = findCarrier(el, 'references', property);
  return String(ref?.uidRef ?? ref?.$attrs?.uidRef ?? ref?.objects ?? '').replace(/^#/, '');
};

/** Point a reference property at `uid`; an empty uid removes the reference. */
export const setReference = (
  moddle: ModdleVal, el: ModdleVal, property: string, uid: string,
): void => {
  setCarrier(el, 'references', property, uid
    ? moddle.create('dexpi:References', { property, uidRef: uid })
    : null);
};

// ── Cases and containers ───────────────────────────────────────────────────

const CASE_SLOTS: Record<string, string> = {
  materialstate: 'materialStates',
  materialstatetype: 'materialStateTypes',
  composition: 'compositions',
};

const isCase = (v: ModdleVal): boolean => typeOf(v) === 'case';

/** Name of a Case, or undefined when it has none. */
export const caseNameOf = (caseEl: ModdleVal): string | undefined =>
  bodyOf(caseNameElement(caseEl)) || undefined;

const caseNameElement = (caseEl: ModdleVal): ModdleVal | undefined =>
  caseEl?.caseName ?? (caseEl?.$children ?? []).find((c: ModdleVal) => typeOf(c) === 'casename');

export const renameCase = (caseEl: ModdleVal, name: string): void => {
  const el = caseNameElement(caseEl);
  if (!el) return;
  if (isGeneric(el)) el.$body = name;
  else el.body = name;
};

export const createCase = (moddle: ModdleVal, name: string): ModdleVal =>
  moddle.create('dexpi:Case', {
    caseName: moddle.create('dexpi:CaseName', { body: name }),
  });

/** States, state types and compositions inside a Case. */
export const caseEntries = (caseEl: ModdleVal): ModdleVal[] =>
  isGeneric(caseEl)
    ? caseEl?.$children ?? []
    : Object.values(CASE_SLOTS).flatMap(slot => caseEl[slot] ?? []);

/** Every entry of a container's extension values, with Cases opened up. */
export const materialEntries = (values: ModdleVal[]): ModdleVal[] =>
  values.flatMap(v => (isCase(v) ? [v, ...caseEntries(v)] : [v]));

/** One place that holds states: an extensionElements object or a Case. */
interface Scope { container: ModdleVal; entries: ModdleVal[]; holder: ModdleVal }

const scopesOf = (container: ModdleVal): Scope[] => {
  const ext = container.businessObject.extensionElements;
  const values: ModdleVal[] = ext?.values ?? [];
  const cases = values.filter(isCase);
  // Like the transformer: with Cases present, only their states count.
  if (cases.length === 0) return [{ container, entries: values, holder: ext }];
  return cases.map(c => ({ container, entries: caseEntries(c), holder: c }));
};

const addToHolder = (holder: ModdleVal, el: ModdleVal): void => {
  if (isCase(holder)) {
    if (isGeneric(holder)) holder.$children = [...(holder.$children ?? []), el];
    else {
      const slot = CASE_SLOTS[typeOf(el)];
      holder[slot] = [...(holder[slot] ?? []), el];
    }
  } else {
    holder.values = [...(holder.values ?? []), el];
  }
};

const removeFromHolder = (holder: ModdleVal, els: ModdleVal[]): void => {
  const keep = (list: ModdleVal[] | undefined) => (list ?? []).filter(v => !els.includes(v));
  if (!isCase(holder)) holder.values = keep(holder.values);
  else if (isGeneric(holder)) holder.$children = keep(holder.$children);
  else for (const slot of Object.values(CASE_SLOTS)) if (holder[slot]) holder[slot] = keep(holder[slot]);
};

const byUid = (entries: ModdleVal[], uid: string, type: string): ModdleVal | undefined =>
  uid ? entries.find(v => v?.uid === uid && typeOf(v) === type) : undefined;

const findState = (elements: ModdleVal[], uid: string): { scope: Scope; state: ModdleVal } | undefined => {
  for (const container of findAllMaterialStatesContainers(elements)) {
    for (const scope of scopesOf(container)) {
      const state = byUid(scope.entries, uid, 'materialstate');
      if (state) return { scope, state };
    }
  }
  return undefined;
};

// ── Values of a state ──────────────────────────────────────────────────────

const qualifiedValueOf = (carrier: ModdleVal): ModdleVal | undefined =>
  (carrier?.objects ?? carrier?.$children ?? []).find((o: ModdleVal) => typeOf(o) === 'object');

const readScalarCarrier = (carrier: ModdleVal): Scalar | undefined => {
  const property = propertyOf(carrier);
  const qv = qualifiedValueOf(carrier);
  if (!property || !qv) return undefined;
  const { value, unit } = readCanonicalScalar(carriers(qv, 'data'));
  if (!value) return undefined;
  return { property, value, unit, unitEnum: carrier.unitEnum ?? carrier.$attrs?.unitEnum };
};

/** Scalar values (MassFlow, MoleFlow, …) authored on a MaterialStateType. */
export const readScalars = (stateType: ModdleVal): Scalar[] =>
  carriers(stateType, 'components')
    .map(readScalarCarrier)
    .filter((s): s is Scalar => s !== undefined);

/** Put a new Value (and DisplayText) into a QualifiedValue, keeping the rest. */
const writeQualifiedValue = (
  moddle: ModdleVal, qv: ModdleVal, value: ModdleVal, displayText?: string,
): void => {
  // Flat Unit / Values siblings are the pre-canonical shape of the same value.
  setCarrier(qv, 'data', 'Unit', null);
  setCarrier(qv, 'data', 'Values', null);
  setCarrier(qv, 'data', 'Value', value);
  if (displayText !== undefined) setText(moddle, qv, 'DisplayText', displayText);
};

const writeScalars = (moddle: ModdleVal, stateType: ModdleVal, scalars: Scalar[]): void => {
  const open = carriers(stateType, 'components').filter(c => readScalarCarrier(c));
  const added: ModdleVal[] = [];
  for (const s of scalars) {
    const value = String(s?.value ?? '').trim();
    if (!s?.property || !value) continue;
    const unit = s.unit?.trim() || undefined;
    const at = open.findIndex(c => propertyOf(c) === s.property);
    const carrier = at < 0 ? undefined : open.splice(at, 1)[0];
    const displayText = unit ? `${value} ${unit}` : value;
    if (!carrier) {
      added.push(moddle.create('dexpi:Components', {
        property: s.property,
        ...(s.unitEnum ? { unitEnum: s.unitEnum } : {}),
        objects: [moddle.create('dexpi:Object', {
          type: 'Core/QualifiedValue',
          data: [
            buildCanonicalScalarValue(moddle, value, unit),
            moddle.create('dexpi:Data', { property: 'DisplayText', body: displayText }),
          ],
        })],
      }));
      continue;
    }
    const before = readScalarCarrier(carrier)!;
    if (before.value !== value || (before.unit || undefined) !== unit) {
      writeQualifiedValue(
        moddle, qualifiedValueOf(carrier), buildCanonicalScalarValue(moddle, value, unit), displayText,
      );
    }
    if ((before.unitEnum || undefined) !== (s.unitEnum || undefined)) carrier.unitEnum = s.unitEnum;
  }
  if (open.length === 0 && added.length === 0) return;
  setList(stateType, 'components', [
    ...listOf(stateType, 'components').filter(c => !open.includes(c)),
    ...added,
  ]);
};

// "MoleFractiona" is the spelling of the DEXPI 2.0 schema; its correction is
// "MoleFractions". Both are read, and an existing spelling is kept.
const FRACTION_BASIS: Record<string, string> = {
  MoleFractiona: 'Mole', MoleFractions: 'Mole', MassFractions: 'Mass',
};
const FRACTION_PROPERTY: Record<string, string> = { Mole: 'MoleFractiona', Mass: 'MassFractions' };

const fractionCarrier = (composition: ModdleVal): ModdleVal | undefined => {
  const vectors = carriers(composition, 'components').filter(c =>
    readCanonicalVector(carriers(qualifiedValueOf(c), 'data')).values.length > 0);
  return vectors.find(c => propertyOf(c)! in FRACTION_BASIS) ?? vectors[0];
};

/** Display, basis and per-component fractions of a Composition. */
export const readComposition = (
  composition: ModdleVal,
): { basis: string; display: string; unit: string; values: string[] } => {
  const display = bodyOf(findCarrier(composition, 'data', 'Display'));
  const carrier = fractionCarrier(composition);
  if (!carrier) return { basis: '', display, unit: '', values: [] };
  const property = propertyOf(carrier) ?? '';
  const { values, unit } = readCanonicalVector(carriers(qualifiedValueOf(carrier), 'data'));
  return { basis: FRACTION_BASIS[property] ?? property, display, unit: unit ?? '', values };
};

type EditedComposition = NonNullable<NonNullable<MaterialState['flow']>['composition']>;

/** The forms hold fractions as plain numbers or as `{ value }` records. */
const fractionText = (f: unknown): string => {
  const v = typeof f === 'object' && f !== null ? (f as { value?: unknown }).value : f;
  return v === undefined || v === null || v === '' ? '0' : String(v);
};

const writeComposition = (moddle: ModdleVal, composition: ModdleVal, edited: EditedComposition): void => {
  setText(moddle, composition, 'Display', edited.display ?? '');
  const next = (edited.fractions ?? []).map(fractionText);
  if (next.length === 0) return;
  const before = readComposition(composition);
  const property = FRACTION_PROPERTY[edited.basis] ?? (edited.basis || FRACTION_PROPERTY.Mole);
  const carrier = fractionCarrier(composition);
  if (!carrier) {
    setCarrier(composition, 'components', property, moddle.create('dexpi:Components', {
      property,
      objects: [moddle.create('dexpi:Object', {
        type: 'Core/QualifiedValue',
        data: [buildCanonicalVectorValue(moddle, next, edited.fractions[0]?.unit)],
      })],
    }));
    return;
  }
  // Keep the authored text of a fraction that was not changed ("0.3180").
  const same = (i: number) => (parseDecimal(before.values[i] ?? '') || 0) === parseDecimal(next[i]);
  const merged = next.map((v, i) => (i < before.values.length && same(i) ? before.values[i] : v));
  if (merged.length !== before.values.length || merged.some((v, i) => v !== before.values[i])) {
    writeQualifiedValue(
      moddle, qualifiedValueOf(carrier), buildCanonicalVectorValue(moddle, merged, before.unit),
    );
  }
  if (edited.basis && edited.basis !== before.basis) {
    setCarrier(composition, 'components', property, null);
    if (isGeneric(carrier) && carrier.$attrs?.property) carrier.$attrs.property = property;
    else carrier.property = property;
  }
};

/** Write the edited fields of `state` into its entries within `holder`. */
const writeState = (
  moddle: ModdleVal, holder: ModdleVal, entries: ModdleVal[], el: ModdleVal, state: MaterialState,
): void => {
  setText(moddle, el, 'Identifier', state.identifier ?? '');
  setText(moddle, el, 'Label', state.label ?? '');
  setText(moddle, el, 'Description', state.description ?? '');
  if (!state.flow) return;

  const scalars = (state.flow.scalars ?? []).filter(s => s?.property && String(s.value ?? '').trim());
  const fractions = state.flow.composition?.fractions ?? [];
  let stateType = byUid(entries, readRef(el, 'State'), 'materialstatetype');
  if (!stateType) {
    if (scalars.length === 0 && fractions.length === 0) return;
    stateType = moddle.create('dexpi:MaterialStateType', {
      uid: `${state.uid}_MST`,
      data: [
        moddle.create('dexpi:Data', { property: 'Identifier', body: `${state.identifier}-State` }),
        moddle.create('dexpi:Data', { property: 'Label', body: `${state.label} State` }),
      ],
    });
    setReference(moddle, el, 'State', stateType.uid);
    addToHolder(holder, stateType);
  }
  writeScalars(moddle, stateType, scalars);

  if (!state.flow.composition) return;
  let composition = byUid(entries, readRef(stateType, 'Composition'), 'composition');
  if (!composition) {
    if (fractions.length === 0) return;
    composition = moddle.create('dexpi:Composition', { uid: `${state.uid}_Composition` });
    setReference(moddle, stateType, 'Composition', composition.uid);
    addToHolder(holder, composition);
  }
  writeComposition(moddle, composition, state.flow.composition);
};

// ── Operations used by the panels ──────────────────────────────────────────

/** Save edits to an existing state. Returns its data object, or undefined. */
export const updateMaterialState = (
  moddle: ModdleVal, elements: ModdleVal[], state: MaterialState,
): ModdleVal | undefined => {
  const found = findState(elements, state.uid);
  if (!found) return undefined;
  writeState(moddle, found.scope.holder, found.scope.entries, found.state, state);
  return found.scope.container;
};

/**
 * Add a state to `extensionElements`: into its last Case when it has Cases,
 * otherwise directly.
 */
export const addMaterialState = (
  moddle: ModdleVal, extensionElements: ModdleVal, state: MaterialState,
): void => {
  const holder = (extensionElements.values ?? []).filter(isCase).pop() ?? extensionElements;
  const el = moddle.create('dexpi:MaterialState', { uid: state.uid });
  addToHolder(holder, el);
  writeState(moddle, holder, [], el, state);
};

/**
 * Remove a state, plus its state type and composition unless another state
 * uses them. Returns its data object, or undefined.
 */
export const removeMaterialState = (elements: ModdleVal[], uid: string): ModdleVal | undefined => {
  const found = findState(elements, uid);
  if (!found) return undefined;
  const { scope, state } = found;
  const drop = [state];
  const typeUid = readRef(state, 'State');
  const typeShared = scope.entries.some(v =>
    v !== state && isMaterialState(v) && readRef(v, 'State') === typeUid);
  const stateType = byUid(scope.entries, typeUid, 'materialstatetype');
  if (stateType && !typeShared) {
    drop.push(stateType);
    const compUid = readRef(stateType, 'Composition');
    const compShared = scope.entries.some(v =>
      v !== stateType && typeOf(v) === 'materialstatetype' && readRef(v, 'Composition') === compUid);
    const composition = byUid(scope.entries, compUid, 'composition');
    if (composition && !compShared) drop.push(composition);
  }
  removeFromHolder(scope.holder, drop);
  return scope.container;
};

/** The dexpi:Stream annotation of a connection, if any. */
export const streamOf = (connection: ModdleVal): ModdleVal | undefined =>
  (connection?.businessObject?.extensionElements?.values ?? [])
    .find((v: ModdleVal) => typeOf(v) === 'stream');

/** Connections whose stream points at the material state `uid`. */
export const streamsUsingState = (elements: ModdleVal[], uid: string): ModdleVal[] =>
  elements.filter(el => {
    const stream = el?.type === 'bpmn:SequenceFlow' ? streamOf(el) : undefined;
    return Boolean(stream) && readRef(stream, 'MaterialStateReference') === uid;
  });

/** Save the fields the template form edits. Returns its data object, or undefined. */
export const updateMaterialTemplate = (
  moddle: ModdleVal, elements: ModdleVal[], template: MaterialTemplate,
): ModdleVal | undefined => {
  for (const container of elements.filter(isMaterialTemplatesContainer)) {
    const el = byUid(container.businessObject.extensionElements.values, template.uid, 'materialtemplate');
    if (!el) continue;
    setText(moddle, el, 'Identifier', template.identifier ?? '');
    setText(moddle, el, 'Label', template.label ?? '');
    setText(moddle, el, 'Description', template.description ?? '');
    setText(moddle, el, 'NumberOfPhases', String(template.numberOfPhases ?? ''));
    return container;
  }
  return undefined;
};
