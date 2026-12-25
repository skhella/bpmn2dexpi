/** Ctrl+K: jump to any element of the model, or run a command, by typing. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { figureSvg } from '../dexpi/figures/stepFigures';
import { Icon, type IconName } from './icons';
import { describeElement } from './describeElement';
import { revealElement } from './fitView';

export interface FinderCommand { label: string; icon: IconName; run: () => void }

interface FinderProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modeler: any | null;
  commands: FinderCommand[];
  onClose: () => void;
}

interface Hit { key: string; label: string; detail: string; icon?: IconName; figure?: string | null; run: () => void }

const MAX_HITS = 40;

const closeness = (at: number) => (at === 0 ? 0 : at > 0 ? 1 : 2);

export function Finder({ modeler, commands, onClose }: FinderProps) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  // The model cannot change while the finder is open: read it once.
  const all = useMemo<Hit[]>(() => {
    const hits: Hit[] = [];
    if (modeler) {
      const registry = modeler.get('elementRegistry');
      const canvas = modeler.get('canvas');
      for (const el of registry.getAll()) {
        if (!el.parent || el.labelTarget) continue;
        const info = describeElement(el);
        if (!info.name) continue;
        hits.push({
          key: el.id,
          label: info.name,
          detail: info.type && info.type !== info.name ? `${info.kind}, ${info.type}` : info.kind,
          figure: info.figure,
          icon: info.figure ? undefined : el.waypoints ? 'link' : 'profile',
          run: () => {
            canvas.setRootElement(canvas.findRoot(el));
            canvas.scrollToElement(el, 160);
            modeler.get('selection').select(el);
            window.requestAnimationFrame(() => revealElement(modeler, el));
          },
        });
      }
    }
    const rank = (h: Hit) => (h.figure ? 0 : 1);
    hits.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
    return [...commands.map((c) => ({ key: `c:${c.label}`, label: c.label, detail: 'Command', icon: c.icon, run: c.run })), ...hits];
  }, [modeler, commands]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all
    .filter((h) => { const text = `${h.label} ${h.detail}`.toLowerCase(); return words.every((w) => text.includes(w)); })
    // Names that start with the query first, then names that contain it.
    .map((hit) => ({ hit, at: words.length ? hit.label.toLowerCase().indexOf(words[0]) : 0 }))
    .sort((a, b) => closeness(a.at) - closeness(b.at))
    .map(({ hit }) => hit)
    .slice(0, MAX_HITS);
  const current = Math.min(index, hits.length - 1);

  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const pick = (hit: Hit | undefined) => { if (hit) { onClose(); hit.run(); } };

  return (
    <div className="scrim scrim-top" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="finder" role="dialog" aria-modal="true" aria-label="Find">
        <div className="finder-field">
          <Icon name="search" />
          <input
            autoFocus
            value={query}
            placeholder="Find a step, a stream or a command"
            aria-label="Find a step, a stream or a command"
            role="combobox"
            aria-expanded="true"
            aria-controls="finder-hits"
            aria-activedescendant={hits[current] ? `hit-${current}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(current + 1, hits.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(current - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); pick(hits[current]); }
              else if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
            }}
          />
        </div>
        <ul id="finder-hits" role="listbox" ref={list}>
          {hits.map((h, i) => (
            <li
              key={h.key}
              id={`hit-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseMove={() => setIndex(i)}
              onClick={() => pick(h)}
            >
              {h.figure
                ? <span className="figure" dangerouslySetInnerHTML={{ __html: figureSvg(h.figure) }} />
                : h.icon && <Icon name={h.icon} />}
              <span>{h.label}</span>
              <small>{h.detail}</small>
            </li>
          ))}
          {hits.length === 0 && <li className="finder-none">Nothing found for “{query}”.</li>}
        </ul>
      </div>
    </div>
  );
}
