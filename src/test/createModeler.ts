/**
 * A real bpmn-js modeler with the DEXPI modules for use in tests. The test
 * DOM (happy-dom) has no SVG geometry, so the few calls that diagram-js makes
 * get fixed answers. Positions are therefore not meaningful; the model is.
 */
import BpmnModeler from 'bpmn-js/lib/Modeler';
import dexpiExtension from '../dexpi/index';
import dexpiDescriptor from '../dexpi/moddle/dexpi.json';

const identity = () => ({
  a: 1, b: 0, c: 0, d: 1, e: 0, f: 0,
  translate: identity, scale: identity, inverse: identity, multiply: identity,
});
const transform = () => ({ matrix: identity(), setTranslate() {}, setRotate() {}, setScale() {}, setMatrix() {} });

function stubSvgGeometry(): void {
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g') as unknown as SVGGElement;
  const list = Object.getPrototypeOf(group.transform.baseVal);
  Object.assign(list, {
    consolidate: transform,
    createSVGTransformFromMatrix: transform,
    initialize: () => undefined,
    appendItem: () => undefined,
    clear: () => undefined,
  });
  Object.assign(Object.getPrototypeOf(probe), {
    createSVGMatrix: identity, createSVGTransform: transform,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createModeler(xml?: string): Promise<any> {
  stubSvgGeometry();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const modeler = new BpmnModeler({
    container,
    moddleExtensions: { dexpi: dexpiDescriptor },
    additionalModules: [dexpiExtension],
  } as ConstructorParameters<typeof BpmnModeler>[0]);
  if (xml) await modeler.importXML(xml);
  else await modeler.createDiagram();
  return modeler;
}

/** Streams get their DEXPI data shortly after they are drawn. */
export const settle = () => new Promise(resolve => setTimeout(resolve, 80));
