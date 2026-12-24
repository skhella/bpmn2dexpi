/**
 * The DEXPI versions this package can export, and what separates them.
 *
 * Everything the published model files can answer (class names, property
 * names and kinds, enumeration literals, units) is read from the model of the
 * chosen version at run time and is not repeated here. This module only holds
 * what the files cannot say by themselves: where each version is published,
 * which bundled folder holds it, and which name in one version corresponds to
 * which name in the other. The correspondence tables are checked against both
 * model files in dexpiVersions.unit.test.ts.
 */

import type { DexpiProcessClassRegistry } from './DexpiProcessClassRegistry';

export type DexpiVersion = '2.0' | '2.0.1';

export interface DexpiVersionInfo {
  id: DexpiVersion;
  /** Text for menus and messages. */
  label: string;
  /** Version number in the published model URIs (`…/models/<number>/…`). */
  modelVersion: string;
  /** `<Import source>` of the Core and Process models. */
  coreSource: string;
  processSource: string;
  /** Folder of the bundled model files, relative to dexpi-schema-files/. */
  schemaFolder: string;
}

const MODEL_ROOT = 'https://data.dexpi.org/models';

function versionInfo(id: DexpiVersion, modelVersion: string, schemaFolder: string): DexpiVersionInfo {
  return {
    id,
    label: `DEXPI ${id}`,
    modelVersion,
    coreSource: `${MODEL_ROOT}/${modelVersion}/Core.xml`,
    processSource: `${MODEL_ROOT}/${modelVersion}/Process.xml`,
    schemaFolder,
  };
}

/** Every supported version, oldest first. Drives the version menu and the CLI flag. */
export const DEXPI_VERSIONS: readonly DexpiVersionInfo[] = [
  versionInfo('2.0', '2.0.0', '.'),
  versionInfo('2.0.1', '2.0.1', '2.0.1'),
];

export const DEFAULT_DEXPI_VERSION: DexpiVersion = '2.0';

export function isDexpiVersion(value: unknown): value is DexpiVersion {
  return DEXPI_VERSIONS.some(v => v.id === value);
}

export function dexpiVersionInfo(version: DexpiVersion): DexpiVersionInfo {
  const info = DEXPI_VERSIONS.find(v => v.id === version);
  if (!info) {
    throw new Error(
      `Unknown DEXPI version "${version}". Supported: ${DEXPI_VERSIONS.map(v => v.id).join(', ')}.`,
    );
  }
  return info;
}

/**
 * Version number of the published models an XML file refers to: the `uri` of
 * a model file itself, or the standard models a document or profile imports.
 * Null when the file names none of them.
 */
export function publishedModelVersion(xml: string): string | null {
  const root = MODEL_ROOT.replace(/^https:/, '').replace(/\./g, '\\.');
  const match = new RegExp(
    `<(?:[\\w.-]+:)?(?:Model|Import)\\b[^>]*\\b(?:uri|source)\\s*=\\s*["']https?:${root}/([^/"']+)/`,
  ).exec(xml);
  return match ? match[1] : null;
}

/** The supported version an XML file refers to, or null when it names none or another one. */
export function detectDexpiVersion(xml: string): DexpiVersion | null {
  const number = publishedModelVersion(xml);
  return DEXPI_VERSIONS.find(v => v.modelVersion === number)?.id ?? null;
}

// ── Correspondence between the versions ─────────────────────────────────────

/** A property that carries the same information under another name. */
export const RENAMED_PROPERTIES: readonly { className: string; names: readonly [string, string] }[] = [
  { className: 'Composition', names: ['MoleFractiona', 'MoleFractions'] },
  { className: 'StoringEnergy', names: ['Capacity', 'ChargeCapacity'] },
];

/** Unit enumerations that were renamed. RatioUnit keeps every PercentageUnit literal. */
export const RENAMED_UNIT_ENUMS: readonly (readonly [string, string])[] = [
  ['PercentageUnit', 'RatioUnit'],
];

/**
 * Process classes that only exist from 2.0.1 on, with the closest class that
 * 2.0 also has. These are abstract, so a step cannot be written as one of
 * them; an export for 2.0 keeps the step's class name and its profile declares
 * that class below the closest one, like any custom class.
 */
export const CLASSES_ADDED_IN_2_0_1: Readonly<Record<string, string>> = {
  SelectingProcessVariable: 'CalculatingProcessVariable',
  StoringMechanicalEnergy: 'StoringEnergy',
  SupplyingEnergy: 'ProcessStep',
  SupplyingMaterial: 'ProcessStep',
  TransportingEnergy: 'ProcessStep',
  TransportingMaterial: 'ProcessStep',
  TransportingMechanicalEnergy: 'ProcessStep',
  TransportingThermalEnergy: 'ProcessStep',
};

/**
 * The registry extended by classes of 2.0.1, so the export recognises what kind
 * of step they are although its own model does not declare them.
 */
export function withAddedClasses(
  registry: DexpiProcessClassRegistry,
  classNames: readonly string[],
): DexpiProcessClassRegistry {
  if (classNames.length === 0) return registry;
  const declarations = classNames.map(name =>
    `<ConcreteClass name="${name}" superTypes="Process/Process.${CLASSES_ADDED_IN_2_0_1[name]}"/>`);
  return registry.cloneAndMergeXml(
    'classes-of-2.0.1.xml',
    `<Model name="classes" uri="urn:bpmn2dexpi:classes">${declarations.join('')}</Model>`,
  );
}

/** The unit enumeration's name in the loaded model, following a rename. */
export function unitEnumInModel(name: string, registry: DexpiProcessClassRegistry): string {
  if (registry.unitEnumPath(name)) return name;
  const pair = RENAMED_UNIT_ENUMS.find(names => names.includes(name));
  const other = pair?.find(n => n !== name);
  return other && registry.unitEnumPath(other) ? other : name;
}

/** The property's name on a class of the loaded model, following a rename. */
export function propertyInModel(
  className: string,
  property: string,
  registry: DexpiProcessClassRegistry,
): string {
  const rename = RENAMED_PROPERTIES.find(
    r => r.names.includes(property) && registry.hasAncestor(className, r.className),
  );
  if (!rename) return property;
  const declared = new Set(registry.getProperties(className).map(p => p.name));
  if (declared.has(property)) return property;
  const other = rename.names.find(n => n !== property)!;
  return declared.has(other) ? other : property;
}

/**
 * Rewrite the DEXPI annotations of a parsed BPMN model to the vocabulary of
 * the loaded DEXPI model, so one BPMN file exports to either version. Only
 * names from the tables above are touched, and only when the loaded model
 * (including any loaded profile) lacks the authored name. Returns one message
 * per step whose class the loaded model does not have, and those classes; pure
 * renames lose nothing and are silent.
 */
export function adaptBpmnDocument(
  doc: Document,
  registry: DexpiProcessClassRegistry,
): { changed: boolean; warnings: string[]; addedClasses: string[] } {
  const warnings: string[] = [];
  const addedClasses = new Set<string>();
  let changed = false;
  if (registry.size === 0) return { changed, warnings, addedClasses: [] };

  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    const localName = el.localName || '';
    const isStepAnnotation = localName === 'element';
    // Material annotations are named after their class (`<dexpi:Composition>`,
    // or `<dexpi:composition>` when saved by the editor).
    let className = isStepAnnotation
      ? el.getAttribute('dexpiType')
      : localName.charAt(0).toUpperCase() + localName.slice(1);
    if (!className) continue;

    if (isStepAnnotation && !registry.isValidClass(className) && !el.getAttribute('customSuperType')) {
      const closest = Object.hasOwn(CLASSES_ADDED_IN_2_0_1, className)
        ? CLASSES_ADDED_IN_2_0_1[className]
        : undefined;
      if (closest && registry.isValidClass(closest)) {
        const owner = el.parentElement?.parentElement;
        const name = owner?.getAttribute('name') || owner?.getAttribute('id') || '?';
        warnings.push(
          `Task "${name}": ${className} only exists from DEXPI 2.0.1 on. It is exported as a custom ` +
          `class below ${closest}, declared in the export's profile. Export as DEXPI 2.0.1 to use ` +
          `the standard class.`,
        );
        addedClasses.add(className);
        el.setAttribute('customSuperType', closest);
        changed = true;
      }
    }

    // A custom class has the properties of its supertype.
    if (!registry.isValidClass(className)) className = el.getAttribute('customSuperType') ?? '';
    if (!registry.isValidClass(className)) continue;
    for (const child of Array.from(el.children)) {
      const property = child.getAttribute('property');
      if (property) {
        const renamed = propertyInModel(className, property, registry);
        if (renamed !== property) {
          child.setAttribute('property', renamed);
          changed = true;
        }
      }
      const unitEnum = child.getAttribute('unitEnum');
      if (unitEnum) {
        const renamed = unitEnumInModel(unitEnum, registry);
        if (renamed !== unitEnum) {
          child.setAttribute('unitEnum', renamed);
          changed = true;
        }
      }
    }
  }
  return { changed, warnings, addedClasses: [...addedClasses] };
}

/** adaptBpmnDocument for BPMN text. Returns the text unchanged when nothing had to be renamed. */
export function adaptBpmnXml(bpmnXml: string, registry: DexpiProcessClassRegistry): string {
  const names = [
    ...RENAMED_PROPERTIES.flatMap(r => r.names),
    ...RENAMED_UNIT_ENUMS.flat(),
    ...Object.keys(CLASSES_ADDED_IN_2_0_1),
  ];
  if (!names.some(n => bpmnXml.includes(`"${n}"`) || bpmnXml.includes(`'${n}'`))) return bpmnXml;
  const doc = new DOMParser().parseFromString(bpmnXml, 'text/xml');
  return adaptBpmnDocument(doc, registry).changed
    ? new XMLSerializer().serializeToString(doc)
    : bpmnXml;
}
