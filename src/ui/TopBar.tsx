/**
 * The bar above the canvas: what the document is on the left, what can be done
 * with it on the right. Export is the one filled button.
 */
import { useState, useCallback, type ReactNode } from 'react';
import logo from '../assets/cropped_logo_B2P.png';
import { Icon } from './icons';
import { Menu, MenuItem } from './Menu';
import { VersionSelect, type VersionSelectProps } from './VersionSelect';
import { THEMES, type Theme } from './theme';

type MenuId = 'file' | 'check' | 'theme' | 'help' | null;

export interface TopBarProps {
  onHome: () => void;
  onNew: () => void;
  onOpenFile: () => void;
  onOpenExample: () => void;
  onImportProfile: () => void;
  onGenerateProfile: () => void;
  onClearProfiles: () => void;
  loadedProfiles: { name: string }[];
  strictMode: boolean;
  onStrictModeChange: (on: boolean) => void;
  onValidate: () => void;
  onSearch: () => void;
  showPorts: boolean;
  onTogglePorts: () => void;
  showMaterials: boolean;
  onToggleMaterials: () => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onGuide: () => void;
  onTour: () => void;
  onCite: () => void;
  onExport: () => void;
  version: VersionSelectProps;
  links: { label: string; href: string }[];
  appVersion: string;
}

export function TopBar(p: TopBarProps) {
  const [menu, setMenu] = useState<MenuId>(null);
  const opener = (id: MenuId) => (open: boolean) => setMenu((now) => (open ? id : now === id ? null : now));
  // Stable per menu: Menu registers document listeners against it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setFile = useCallback(opener('file'), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setCheck = useCallback(opener('check'), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setTheme = useCallback(opener('theme'), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setHelp = useCallback(opener('help'), []);
  const then = (action: () => void) => () => { setMenu(null); action(); };

  const themeGroup = (title: string, look: Theme['look']): ReactNode => (
    <div className="menu-group">
      <h3>{title}</h3>
      <div className="swatches">
        {THEMES.filter((t) => t.look === look).map((t) => (
          <button
            key={t.id}
            className={`swatch${t.id === p.theme.id ? ' is-on' : ''}`}
            aria-pressed={t.id === p.theme.id}
            onClick={() => p.onThemeChange(t)}
          >
            <i style={{ background: t.swatch[0] }}>
              <b style={{ background: t.swatch[1] }} />
              <b style={{ background: t.swatch[2] }} />
            </i>
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <header className="topbar">
      <div className="island">
        <button className="brand" onClick={p.onHome} title="Back to the whole process" aria-label="BPMN2DEXPI, back to the whole process">
          <img src={logo} alt="" />
          <span>BPMN2DEXPI</span>
        </button>
        <Menu open={menu === 'file'} onOpenChange={setFile} label="File" title="New, open, example">
          <MenuItem icon="blank" label="New diagram" onClick={then(p.onNew)} />
          <MenuItem icon="open" label="Open file" hint="BPMN or DEXPI XML. You can also drop it on the canvas." onClick={then(p.onOpenFile)} />
          <MenuItem icon="example" label="Open the example" hint="Tennessee Eastman process" onClick={then(p.onOpenExample)} />
        </Menu>
      </div>

      <div className="island island-right">
        <button className="bar-btn" onClick={p.onSearch} title="Find a step or a command (Ctrl+K)">
          <Icon name="search" /><span className="bar-label">Find</span>
        </button>
        <button
          className={`bar-btn${p.showPorts ? ' is-on' : ''}`}
          onClick={p.onTogglePorts}
          aria-pressed={p.showPorts}
          title="Show or hide the ports"
          data-tour="ports-toggle"
        >
          <Icon name="ports" /><span className="bar-label">Ports</span>
        </button>
        <button
          className={`bar-btn${p.showMaterials ? ' is-on' : ''}`}
          onClick={p.onToggleMaterials}
          aria-pressed={p.showMaterials}
          title="Material library"
        >
          <Icon name="materials" /><span className="bar-label">Materials</span>
        </button>

        <Menu
          open={menu === 'check'}
          onOpenChange={setCheck}
          label="Check"
          icon="check"
          title="Check the model against DEXPI, and manage Profiles"
          active={p.strictMode || p.loadedProfiles.length > 0}
          align="right"
          tourId="dexpi-menu"
        >
          <div className="menu-group">
            <button className="btn btn-primary btn-wide" onClick={then(p.onValidate)} data-tour="validate-now">Validate now</button>
            <label className="switch">
              <input
                type="checkbox"
                checked={p.strictMode}
                onChange={(e) => p.onStrictModeChange(e.target.checked)}
                data-tour="strict-toggle"
              />
              <span>Strict validation on every export<small>Findings are warnings. The file is always written.</small></span>
            </label>
          </div>
          <div className="menu-group">
            <h3>Profiles</h3>
            {p.loadedProfiles.length === 0
              ? <p>A Profile declares your own classes and properties. None is loaded; they last until you reload the page.</p>
              : <ul className="chips">{p.loadedProfiles.map((x) => <li key={x.name}>{x.name}</li>)}</ul>}
            <div className="btn-row">
              <button className="btn" onClick={then(p.onImportProfile)} data-tour="import-profile">Import Profile</button>
              <button className="btn" onClick={then(p.onGenerateProfile)} data-tour="generate-profile-menu" title="Write a Profile that declares everything this model uses beyond DEXPI">Generate Profile</button>
              {p.loadedProfiles.length > 0 && <button className="btn btn-quiet" onClick={then(p.onClearProfiles)}>Clear</button>}
            </div>
          </div>
        </Menu>

        <Menu open={menu === 'theme'} onOpenChange={setTheme} label="Colours" icon="theme" iconOnly title="Colours" align="right">
          {themeGroup('Plain', 'plain')}
          {themeGroup('Fun', 'fun')}
          <p className="menu-note">Exported files always use the standard colours.</p>
        </Menu>

        <Menu open={menu === 'help'} onOpenChange={setHelp} label="Help" icon="help" iconOnly title="Help" align="right">
          <MenuItem icon="tour" label="Take the tour" hint="Build a small process step by step" onClick={then(p.onTour)} />
          <MenuItem icon="help" label="Guide" hint="What each shape becomes in DEXPI" onClick={then(p.onGuide)} />
          <MenuItem icon="profile" label="Cite" onClick={then(p.onCite)} />
          <div className="menu-links">
            {p.links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noreferrer">{l.label}</a>)}
            <span>v{p.appVersion}</span>
          </div>
        </Menu>

        <span className="bar-sep" />
        <VersionSelect {...p.version} compact />
        <button className="btn btn-primary btn-export" onClick={p.onExport} data-tour="export-dexpi">
          <Icon name="export" /><span className="bar-label">Export</span>
        </button>
      </div>
    </header>
  );
}
