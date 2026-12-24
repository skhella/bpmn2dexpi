/**
 * Puts the picture of its DEXPI class on every process step of the canvas.
 *
 * The pictures are bpmn-js overlays: HTML above the diagram, not part of its
 * SVG, so neither the saved BPMN nor an exported SVG contains them. They are
 * always present and shown by the stylesheet only in the fun themes, which
 * keeps switching themes free of any work on the diagram.
 */
import { RENDERER_REGISTRY } from '../renderer/DexpiRenderer';
import { figureFor, figureSvg } from './stepFigures';

const OVERLAY_TYPE = 'step-figure';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dexpiElementOf = (element: Any): Any =>
  element.businessObject?.extensionElements?.values?.find((v: Any) =>
    String(v.$type ?? '').toLowerCase().endsWith(':element'));

export default class StepFigureOverlays {
  static $inject = ['eventBus', 'overlays', 'elementRegistry'];

  private overlays: Any;
  private shown = new Map<string, string>();

  constructor(eventBus: Any, overlays: Any, elementRegistry: Any) {
    this.overlays = overlays;
    eventBus.on('diagram.clear', () => this.shown.clear());
    eventBus.on('import.done', () => elementRegistry.getAll().forEach((e: Any) => this.update(e)));
    eventBus.on('element.changed', ({ element }: Any) => {
      if (elementRegistry.get(element.id)) this.update(element);
    });
    // Overlays of a removed shape go with it.
    eventBus.on('shape.removed', ({ element }: Any) => this.shown.delete(element.id));
  }

  private update(element: Any): void {
    // Only shapes on a plane: labels, connections and the planes themselves
    // carry no picture.
    if (!element.parent || element.waypoints || element.labelTarget) return;
    if (!/(Task|SubProcess|CallActivity)$/.test(element.type)) return;
    const dexpi = dexpiElementOf(element);
    const figure = dexpi?.dexpiType
      ? figureFor(dexpi.dexpiType, RENDERER_REGISTRY, dexpi.customSuperType)
      : null;
    if ((figure ?? undefined) === this.shown.get(element.id)) return;
    this.overlays.remove({ element: element.id, type: OVERLAY_TYPE });
    this.shown.delete(element.id);
    if (!figure) return;
    this.overlays.add(element.id, OVERLAY_TYPE, {
      position: { top: -16, left: -14 },
      show: { minZoom: 0 },
      html: `<div class="step-figure">${figureSvg(figure)}</div>`,
    });
    this.shown.set(element.id, figure);
  }
}
