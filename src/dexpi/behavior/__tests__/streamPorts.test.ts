import { describe, it, expect } from 'vitest';
import { createModeler, settle } from '../../../test/createModeler';
import { BpmnToDexpiTransformer } from '../../../transformer/BpmnToDexpiTransformer';

/* eslint-disable @typescript-eslint/no-explicit-any */
const setUp = async () => {
  const modeler = await createModeler();
  const modeling = modeler.get('modeling');
  const root = modeler.get('canvas').getRootElement();
  const task = (x: number, y: number) => modeling.createShape({ type: 'bpmn:Task' }, { x, y }, root);
  const draw = async (a: any, b: any) => { const flow = modeling.connect(a, b); await settle(); return flow; };
  return { modeler, modeling, root, task, draw };
};
const values = (el: any): any[] => el.businessObject.extensionElements.values;
const ports = (el: any): any[] => values(el).find(v => v.$type === 'dexpi:Element').ports ?? [];
const stream = (flow: any) => values(flow).find(v => v.$type === 'dexpi:Stream');
const portNames = (flow: any) => [
  ports(flow.source).find(p => p.portId === stream(flow).sourcePortId)?.name,
  ports(flow.target).find(p => p.portId === stream(flow).targetPortId)?.name,
];

/** Source and target port ids of every exported stream. */
const exportedEnds = async (modeler: any) => {
  const { xml } = await modeler.saveXML();
  const dexpi = await new BpmnToDexpiTransformer().transform(xml);
  const refs = (property: string) =>
    [...dexpi.matchAll(new RegExp(`<References (?=[^>]*property="${property}")[^>]*objects="#([^"]+)"`, 'g'))].map(m => m[1]);
  return { source: refs('Source'), target: refs('Target') };
};

describe('drawn streams and their ports', () => {
  it('attaches two streams from one step to two ports, also in the export', async () => {
    const { modeler, task, draw } = await setUp();
    const [a, b, c] = [task(100, 100), task(400, 50), task(400, 250)];
    const first = await draw(a, b);
    const second = await draw(a, c);
    expect(portNames(first)).toEqual(['MO1', 'MI1']);
    expect(portNames(second)).toEqual(['MO2', 'MI1']);
    const { source } = await exportedEnds(modeler);
    expect(source).toHaveLength(2);
    expect(new Set(source).size).toBe(2);
  });

  it('gives a stream a port on the step it is dragged to', async () => {
    const { modeler, modeling, task, draw } = await setUp();
    const [a, b, c] = [task(100, 100), task(400, 50), task(400, 250)];
    const flow = await draw(a, b);
    const before = stream(flow).targetPortId;
    modeling.reconnectEnd(flow, c, { x: 400, y: 250 });
    expect(flow.target).toBe(c);
    expect(portNames(flow)).toEqual(['MO1', 'MI1']);
    expect((await exportedEnds(modeler)).target[0]).toContain(c.id);
    modeler.get('commandStack').undo();
    expect(flow.target).toBe(b);
    expect(stream(flow).targetPortId).toBe(before);
  });

  it('keeps the stream in the export when its port id is changed or its port removed', async () => {
    const { modeler, modeling, task, draw } = await setUp();
    const [a, b] = [task(100, 100), task(400, 50)];
    const flow = await draw(a, b);
    const save = () => modeling.updateProperties(a, { extensionElements: a.businessObject.extensionElements });

    ports(a)[0].portId = 'my-port';
    save();
    expect(stream(flow).sourcePortId).toBe('my-port');

    const element = values(a).find(v => v.$type === 'dexpi:Element');
    element.ports = [modeler.get('moddle').create('dexpi:Port', {
      portId: 'other', name: 'Other', portType: 'MaterialPort', direction: 'Outlet',
    })];
    save();
    expect(stream(flow).sourcePortId).toBeUndefined();
    expect((await exportedEnds(modeler)).source).toHaveLength(1);
  });

  it('does not reuse the id of a renamed port', async () => {
    const { task, draw } = await setUp();
    const [a, b, c] = [task(100, 100), task(400, 50), task(400, 250)];
    await draw(a, b);
    ports(a)[0].name = 'Feed';
    await draw(a, c);
    const ids = ports(a).map(p => p.portId);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('copy and paste', () => {
  const pasteCopyOf = (modeler: any, root: any, elements: any[]) => {
    modeler.get('copyPaste').copy(elements);
    return modeler.get('copyPaste').paste({ element: root, point: { x: 700, y: 500 } });
  };
  const dexpiOf = (el: any) => values(el).find(v => v.$type === 'dexpi:Element');

  it('gives copied steps, ports and streams their own ids', async () => {
    const { modeler, root, task, draw } = await setUp();
    const [a, b] = [task(100, 100), task(400, 100)];
    const flow = await draw(a, b);
    Object.assign(dexpiOf(a), { uid: 'uid_a', identifier: 'P-101' });
    Object.assign(dexpiOf(b), { uid: 'uid_b', identifier: b.id });

    for (let round = 0; round < 2; round++) {
      const pasted = pasteCopyOf(modeler, root, [a, b, flow]);
      await settle();
      const copy = pasted.find((e: any) => e.waypoints);
      expect(portNames(copy)).toEqual(['MO1', 'MI1']);
      expect(stream(copy).identifier).toBe(copy.id);
      expect(dexpiOf(copy.source).identifier).toBe('P-101');
      expect(dexpiOf(copy.target).identifier).toBe(copy.target.id);
    }

    const tasks = modeler.get('elementRegistry').filter((e: any) => e.type === 'bpmn:Task');
    expect(tasks).toHaveLength(6);
    expect(new Set(tasks.map((t: any) => dexpiOf(t).uid)).size).toBe(6);
    expect(new Set(tasks.flatMap((t: any) => ports(t).map(p => p.portId))).size).toBe(6);
    expect([dexpiOf(a).uid, ports(a)[0].portId]).toEqual(['uid_a', `${a.id}_MO1_port`]);

    const { source, target } = await exportedEnds(modeler);
    expect(new Set([...source, ...target]).size).toBe(6);
  });

  it('keeps the ids of a step that is cut and pasted', async () => {
    const { modeler, modeling, root, task } = await setUp();
    const a = task(100, 100);
    dexpiOf(a).uid = 'uid_a';
    modeler.get('copyPaste').copy([a]);
    modeling.removeElements([a]);
    const [pasted] = modeler.get('copyPaste').paste({ element: root, point: { x: 300, y: 300 } });
    expect(dexpiOf(pasted).uid).toBe('uid_a');
  });

  it('links the ports of a copied subprocess to the copied inner step', async () => {
    const { modeler, modeling, root } = await setUp();
    const moddle = modeler.get('moddle');
    const sub = modeling.createShape({ type: 'bpmn:SubProcess', isExpanded: true }, { x: 300, y: 300 }, root);
    const inner = modeling.createShape({ type: 'bpmn:Task' }, { x: 300, y: 300 }, sub);
    dexpiOf(sub).ports = [moddle.create('dexpi:Port', { portId: 'outer', name: 'MI1', subReference: 'inner' })];
    dexpiOf(inner).ports = [moddle.create('dexpi:Port', { portId: 'inner', name: 'MI1', superReference: 'outer' })];

    const pasted = pasteCopyOf(modeler, root, [sub]);
    const [outerPort] = ports(pasted.find((e: any) => e.type === 'bpmn:SubProcess'));
    const [innerPort] = ports(pasted.find((e: any) => e.type === 'bpmn:Task'));
    expect(outerPort.subReference).toBe(innerPort.portId);
    expect(innerPort.superReference).toBe(outerPort.portId);
    expect([outerPort.portId, innerPort.portId]).not.toContain('outer');

    const [alone] = pasteCopyOf(modeler, root, [inner]);
    expect(ports(alone)[0].superReference).toBeUndefined();
  });
});
