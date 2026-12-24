/** What strict validation found, grouped by the check that found it. */
import { Dialog } from './Dialog';

export interface Findings {
  totalCount: number;
  groups: { tier: string; key: string; count: number; sample: string }[];
}

interface FindingsDialogProps {
  findings: Findings;
  onClose: () => void;
  onGenerateProfile: () => void;
}

export function FindingsDialog({ findings, onClose, onGenerateProfile }: FindingsDialogProps) {
  const byTier = new Map<string, Findings['groups']>();
  for (const g of findings.groups) byTier.set(g.tier, [...(byTier.get(g.tier) ?? []), g]);
  const n = findings.groups.length;

  return (
    <Dialog
      title={`${n} thing${n === 1 ? '' : 's'} DEXPI does not know`}
      titleId="strict-warning-title"
      onClose={onClose}
      width={600}
      footer={<>
        <button className="btn" onClick={onClose}>Dismiss</button>
        <button className="btn btn-primary" onClick={onGenerateProfile} data-tour="generate-profile">Generate Profile</button>
      </>}
    >
      <p>
        Used {findings.totalCount} time{findings.totalCount === 1 ? '' : 's'} in this model. The model can still be
        exported and exchanged. A Profile declares these names; import it here and they pass the check.
      </p>
      <div className="findings">
        {Array.from(byTier).map(([tier, groups]) => (
          <section key={tier}>
            <h3>{tier} <span>{groups.reduce((sum, g) => sum + g.count, 0)}</span></h3>
            <ul>
              {groups.map((g) => (
                <li key={g.key}>
                  <code>{g.key}</code>{g.count > 1 && <span> ×{g.count}</span>}
                  {g.sample && <small>{g.sample}</small>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
