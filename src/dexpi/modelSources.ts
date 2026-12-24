/**
 * The bundled DEXPI model files, per version, for the browser (Vite `?raw`
 * imports: the files are strings in the bundle, nothing is fetched), and the
 * class registries the editor builds from them.
 *
 * Every dropdown in the properties panels (step types, attribute names,
 * enumeration values, units, material types) is filled from the registry
 * returned here, so it always offers what the chosen DEXPI version and the
 * loaded profiles declare.
 */

import { DexpiProcessClassRegistry } from '../transformer/DexpiProcessClassRegistry';
import { DEFAULT_DEXPI_VERSION, type DexpiVersion } from '../transformer/dexpiVersions';
import process20 from '../../dexpi-schema-files/Process.xml?raw';
import core20 from '../../dexpi-schema-files/Core.xml?raw';
import process201 from '../../dexpi-schema-files/2.0.1/Process.xml?raw';
import core201 from '../../dexpi-schema-files/2.0.1/Core.xml?raw';

export interface LoadedProfile {
  name: string;
  xml: string;
}

const MODELS: Record<DexpiVersion, { processXml: string; coreXml: string }> = {
  '2.0': { processXml: process20, coreXml: core20 },
  '2.0.1': { processXml: process201, coreXml: core201 },
};

/** Process.xml and Core.xml of a version, named as the transformer options expect them. */
export function modelSources(version: DexpiVersion): { processXml: string; coreXml: string } {
  return MODELS[version];
}

/** The same files as a source list for DexpiProcessClassRegistry.fromXmlSources. */
export function modelSourceList(version: DexpiVersion): { name: string; xml: string }[] {
  return [
    { name: 'Process.xml', xml: MODELS[version].processXml },
    { name: 'Core.xml', xml: MODELS[version].coreXml },
  ];
}

const baseRegistries = new Map<DexpiVersion, DexpiProcessClassRegistry>();
const profileRegistries = new WeakMap<
  readonly LoadedProfile[],
  Map<DexpiVersion, DexpiProcessClassRegistry>
>();

/**
 * Registry of a version's models plus the loaded profiles. Parsed once per
 * version and profile list and then shared by all panels. Never throws, so a
 * broken file cannot take the editor down: profiles that do not fit the
 * version are left out (the import and the export report why), and a model
 * that cannot be read gives an empty registry.
 */
export function modelRegistry(
  version: DexpiVersion = DEFAULT_DEXPI_VERSION,
  profiles?: readonly LoadedProfile[],
): DexpiProcessClassRegistry {
  if (!profiles || profiles.length === 0) {
    let base = baseRegistries.get(version);
    if (!base) {
      try {
        base = DexpiProcessClassRegistry.fromXmlSources(modelSourceList(version));
      } catch (e) {
        console.warn(`Could not read the DEXPI ${version} models:`, e);
        base = DexpiProcessClassRegistry.empty();
      }
      baseRegistries.set(version, base);
    }
    return base;
  }

  let perVersion = profileRegistries.get(profiles);
  if (!perVersion) {
    perVersion = new Map();
    profileRegistries.set(profiles, perVersion);
  }
  let registry = perVersion.get(version);
  if (!registry) {
    try {
      registry = DexpiProcessClassRegistry.fromXmlSources(
        [...modelSourceList(version), ...profiles],
        { strictSupertypes: false },
      );
    } catch (e) {
      console.warn(`The loaded profiles do not fit the DEXPI ${version} models:`, e);
      registry = modelRegistry(version);
    }
    perVersion.set(version, registry);
  }
  return registry;
}
