/**
 * Fitting and panning the diagram inside the part of the canvas that is
 * actually free. The palette, the top bar and the side panels float above the
 * canvas, so bpmn-js' own fit-viewport would slide elements underneath them.
 */

export interface Box { x: number; y: number; width: number; height: number }
export interface Insets { top: number; right: number; bottom: number; left: number }

/** Never blow a small diagram up beyond this scale. */
const MAX_SCALE = 1.25;

/**
 * The viewbox that centres `inner` (diagram coordinates) in the free area of a
 * `outer`-sized canvas. Null when there is no area to fit into, or nothing to
 * fit: the caller then leaves the view alone.
 */
export function computeFit(
  inner: Box,
  outer: { width: number; height: number },
  insets: Insets,
): Box | null {
  const freeW = outer.width - insets.left - insets.right;
  const freeH = outer.height - insets.top - insets.bottom;
  if (!(freeW > 0 && freeH > 0)) return null;
  if (!(inner.width > 0 && inner.height > 0)) return null;
  const scale = Math.min(freeW / inner.width, freeH / inner.height, MAX_SCALE);
  return {
    x: inner.x + inner.width / 2 - (insets.left + freeW / 2) / scale,
    y: inner.y + inner.height / 2 - (insets.top + freeH / 2) / scale,
    width: outer.width / scale,
    height: outer.height / scale,
  };
}

const MARGIN = 20;

/** Free area around the floating panels, measured from what is on screen. */
export function measureInsets(container: HTMLElement): Insets {
  const c = container.getBoundingClientRect();
  const rect = (selector: string) => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? r : null;
  };
  const insets: Insets = { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN };
  const bar = rect('.topbar');
  if (bar) insets.top = bar.bottom - c.top + MARGIN;
  const palette = rect('.djs-palette');
  if (palette) insets.left = palette.right - c.left + MARGIN;
  const view = rect('.viewbar');
  if (view) insets.bottom = c.bottom - view.top + MARGIN;
  // Side panels stand beside the free area; on narrow screens they are sheets
  // below it.
  const library = rect('.library');
  const inspector = rect('.inspector');
  if (c.width > 820) {
    if (library) insets.left = library.right - c.left + MARGIN;
    if (inspector) insets.right = c.right - inspector.left + MARGIN;
  } else {
    const sheet = inspector ?? library;
    if (sheet) insets.bottom = c.bottom - sheet.top + MARGIN;
  }
  return insets;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Modeler = any;

/**
 * Fit the diagram into the free canvas area. Fitting is cosmetic, so it never
 * fails the operation that asked for it: it skips canvases without area
 * (narrow screens, calls that land mid-layout) and swallows engine-specific
 * geometry errors, which WebKit throws for non-finite values.
 */
export function fitView(modeler: Modeler): void {
  if (!modeler) return;
  try {
    const canvas = modeler.get('canvas');
    const container = canvas.getContainer() as HTMLElement;
    const { inner, outer } = canvas.viewbox();
    const box = computeFit(inner, outer, measureInsets(container));
    if (box) canvas.viewbox(box);
  } catch (e) {
    console.warn('fit view skipped (non-fatal):', e);
  }
}

/** Pan just far enough that a shape is not hidden behind a floating panel. */
export function revealElement(modeler: Modeler, element: Modeler): void {
  try {
    if (!element || element.waypoints || !element.parent) return;
    const canvas = modeler.get('canvas');
    const container = canvas.getContainer() as HTMLElement;
    const insets = measureInsets(container);
    const box = canvas.getAbsoluteBBox(element) as Box;
    const right = container.clientWidth - insets.right;
    const bottom = container.clientHeight - insets.bottom;
    // A pool larger than the free area cannot be revealed by panning.
    if (box.width > right - insets.left || box.height > bottom - insets.top) return;
    const dx = Math.min(0, right - (box.x + box.width)) || Math.max(0, insets.left - box.x);
    const dy = Math.min(0, bottom - (box.y + box.height)) || Math.max(0, insets.top - box.y);
    if (dx || dy) canvas.scroll({ dx, dy });
  } catch (e) {
    console.warn('reveal skipped (non-fatal):', e);
  }
}
