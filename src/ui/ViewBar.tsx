/** Undo, zoom and flow controls at the foot of the canvas. */
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { fitView } from './fitView';

interface ViewBarProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modeler: any | null;
  flowing: boolean;
  onToggleFlowing: () => void;
}

export function ViewBar({ modeler, flowing, onToggleFlowing }: ViewBarProps) {
  const [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState({ undo: false, redo: false });

  useEffect(() => {
    if (!modeler) return;
    const eventBus = modeler.get('eventBus');
    const canvas = modeler.get('canvas');
    const stack = modeler.get('commandStack');
    const container = canvas.getContainer() as HTMLElement;
    const onView = () => {
      const box = canvas.viewbox();
      setZoom(box.scale);
      // The dot grid belongs to the diagram, so it pans and zooms with it.
      container.style.setProperty('--grid-x', `${-box.x * box.scale}px`);
      container.style.setProperty('--grid-y', `${-box.y * box.scale}px`);
      container.style.setProperty('--grid', `${24 * box.scale}px`);
    };
    const onStack = () => setHistory({ undo: stack.canUndo(), redo: stack.canRedo() });
    onView();
    onStack();
    const stackEvents = ['commandStack.changed', 'import.done'];
    eventBus.on('canvas.viewbox.changed', onView);
    eventBus.on(stackEvents, onStack);
    return () => {
      eventBus.off('canvas.viewbox.changed', onView);
      eventBus.off(stackEvents, onStack);
    };
  }, [modeler]);

  const step = (factor: number) => {
    const canvas = modeler?.get('canvas');
    if (canvas) canvas.zoom(Math.min(4, Math.max(0.2, canvas.zoom() * factor)), 'auto');
  };

  return (
    <div className="viewbar" role="toolbar" aria-label="View">
      <button className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.undo} onClick={() => modeler?.get('commandStack').undo()}><Icon name="undo" /></button>
      <button className="icon-btn" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!history.redo} onClick={() => modeler?.get('commandStack').redo()}><Icon name="redo" /></button>
      <span className="bar-sep" />
      <button className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => step(1 / 1.2)}><Icon name="minus" /></button>
      <span className="zoom">{Math.round(zoom * 100)}%</span>
      <button className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => step(1.2)}><Icon name="plus" /></button>
      <button className="icon-btn" title="Fit the diagram" aria-label="Fit the diagram" onClick={() => fitView(modeler)}><Icon name="fit" /></button>
      <span className="bar-sep" />
      <button
        className={`icon-btn${flowing ? ' is-on' : ''}`}
        title={flowing ? 'Stop the flow' : 'Let the streams flow'}
        aria-label="Let the streams flow"
        aria-pressed={flowing}
        onClick={onToggleFlowing}
      >
        <Icon name={flowing ? 'pause' : 'play'} />
      </button>
    </div>
  );
}
