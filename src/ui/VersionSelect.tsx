/** The DEXPI version the document is written for. A plain label while there is
 *  only one to choose from. */
export interface VersionSelectProps {
  versions: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}

export function VersionSelect({ versions, value, onChange, compact }: VersionSelectProps & { compact?: boolean }) {
  if (versions.length < 2) {
    return <span className={compact ? 'version-label' : 'version-static'}>{versions[0]?.label}</span>;
  }
  return (
    <select
      className={compact ? 'version-select' : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label="DEXPI version"
      title="DEXPI version for the property lists, the checks and the export"
    >
      {versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
    </select>
  );
}
