import type { DexpiProcessClassRegistry } from '../transformer/DexpiProcessClassRegistry';
import type { DexpiVersion } from '../transformer/dexpiVersions';
import { modelRegistry } from '../dexpi/modelSources';

interface RequiredFieldProps {
  registry: DexpiProcessClassRegistry | null;
  dexpiVersion?: DexpiVersion;
  className: string;
  attributeName: string;
  required: boolean;
  onChange: (required: true | undefined) => void;
}

const isRequired = (registry: DexpiProcessClassRegistry | null, className: string, name: string) =>
  !!registry?.isValidClass(className)
  && registry.getProperties(className).some(p => p.name === name && p.lower >= 1);

/**
 * Whether an attribute is required, at the end of its editor. Where DEXPI or a
 * loaded Profile already requires it there is nothing to choose (a Profile can
 * add requirements but not remove them), so the panel only states who requires
 * it. Everywhere else the user can require it in the Profile they generate.
 *
 * What the DEXPI models require is read from the models alone: attributes that
 * a Profile adds to a DEXPI class are merged into that class in `registry`.
 */
export function RequiredField({ registry, dexpiVersion, className, attributeName, required, onChange }: RequiredFieldProps) {
  if (isRequired(registry, className, attributeName)) {
    const byDexpi = isRequired(modelRegistry(dexpiVersion), className, attributeName);
    return <p className="field-note">{byDexpi ? 'Required by DEXPI Process' : 'Required by a loaded Profile'}</p>;
  }
  return (
    <>
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
        <input type="checkbox" checked={required} onChange={(e) => onChange(e.target.checked || undefined)} />
        <span>Required in generated Profile</span>
      </label>
      {required && (
        <p className="field-note" style={{ marginLeft: '22px' }}>
          The generated Profile will require this attribute for {className}.
        </p>
      )}
    </>
  );
}
