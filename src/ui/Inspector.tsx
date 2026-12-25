/** The side panel for whatever is selected: a heading that says what it is in
 *  DEXPI terms, and the editor for it below. */
import type { ReactNode } from 'react';
import { figureSvg } from '../dexpi/figures/stepFigures';
import { Icon } from './icons';

interface InspectorProps {
  kind: string;
  name: string;
  figure?: string | null;
  onClose: () => void;
  children: ReactNode;
}

export function Inspector({ kind, name, figure, onClose, children }: InspectorProps) {
  return (
    <aside className="inspector" aria-label="Properties">
      <header className="inspector-head">
        {figure && <span className="figure" dangerouslySetInnerHTML={{ __html: figureSvg(figure) }} />}
        <div>
          <small>{kind}</small>
          <h2>{name || 'No name yet'}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close"><Icon name="close" /></button>
      </header>
      <div className="properties-panel">{children}</div>
    </aside>
  );
}
