/**
 * Runs the three material panels on the Tennessee Eastman example and checks
 * the saved BPMN after each edit.
 */
import { readFileSync } from 'node:fs';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createModeler } from '../../test/createModeler';
import { BpmnToDexpiTransformer } from '../../transformer/BpmnToDexpiTransformer';
import { MaterialLibraryPanel } from '../MaterialLibraryPanel';
import { MaterialEditorPanel } from '../MaterialEditorPanel';
import { StreamPropertiesPanel } from '../DexpiPropertiesPanel';

/* eslint-disable @typescript-eslint/no-explicit-any */
const EXAMPLE = readFileSync('examples/Tennessee_Eastman_Process.bpmn', 'utf8');
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let modeler: any;
beforeEach(() => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const show = (component: ComponentType<any>, props: object) =>
  act(async () => root.render(createElement(component, { modeler, ...props })));
const button = (text: string | RegExp) => {
  const found = [...document.querySelectorAll('button')].find(b =>
    typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? ''));
  if (!found) throw new Error(`no button ${text}`);
  return found;
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const type = (el: Element, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const field = (label: string) => {
  const found = [...document.querySelectorAll('label')].find(l => l.textContent?.trim().startsWith(label));
  const input = found?.querySelector('input, textarea, select')
    ?? found?.parentElement?.querySelector('input, textarea, select');
  if (!input) throw new Error(`no field ${label}`);
  return input;
};

const saved = async (): Promise<string> => (await modeler.saveXML({ format: true })).xml;
const count = (xml: string, name: string) => (xml.match(new RegExp(`<dexpi:${name}[ >]`, 'gi')) ?? []).length;
const counts = (xml: string) => Object.fromEntries(
  ['MaterialTemplate', 'MaterialComponent', 'MaterialState', 'MaterialStateType', 'Composition'].map(n => [n, count(xml, n)]));
const entry = (xml: string, name: string, uid: string) =>
  xml.match(new RegExp(`<dexpi:${name} uid="${uid}">[\\s\\S]*?</dexpi:${name}>`, 'i'))?.[0] ?? '';
/** Data of one state as the library hands it to the editor. */
const openInEditor = async (tab: 'templates' | 'states', text: string) => {
  const onSelectItem = vi.fn();
  await show(MaterialLibraryPanel, { initialTab: tab, onSelectItem });
  const item = [...document.querySelectorAll('.item')].find(i => i.querySelector('strong')?.textContent === text);
  await click(item!);
  const selected = onSelectItem.mock.calls[0][0];
  await show(MaterialEditorPanel, { item: selected, onClose: () => undefined });
  return selected.data;
};

describe('material library', () => {
  it('keeps every material state when a template is added', async () => {
    modeler = await createModeler(EXAMPLE);
    const before = await saved();
    await show(MaterialLibraryPanel, { initialTab: 'templates' });
    await click(button('+ Add Template'));
    await click(button('Save'));
    const after = await saved();
    expect(counts(before)).toMatchObject({ MaterialState: 12, MaterialStateType: 12, Composition: 12 });
    expect(counts(after)).toEqual({ ...counts(before), MaterialTemplate: counts(before).MaterialTemplate + 1 });
    expect(entry(after, 'MaterialState', 'uuid_MS_S1')).toBe(entry(before, 'MaterialState', 'uuid_MS_S1'));
  });

  it('does not put old values back after an edit in the side panel', async () => {
    modeler = await createModeler(EXAMPLE);
    await show(MaterialLibraryPanel, { initialTab: 'templates' });
    const { updateMaterialTemplate } = await import('../../utils/materialStore');
    const template = {
      uid: 'uuid_Water_MaterialTemplate', identifier: 'WaterTemplate', label: 'Cooling water',
      numberOfComponents: 1, numberOfPhases: 2, componentRefs: [], phases: [],
    };
    await act(async () => {
      const host = updateMaterialTemplate(modeler.get('moddle'), modeler.get('elementRegistry').getAll(), template);
      modeler.get('modeling').updateProperties(host, { extensionElements: host.businessObject.extensionElements });
    });
    await click(button('+ Add Template'));
    await click(button('Save'));
    expect(entry(await saved(), 'MaterialTemplate', template.uid)).toContain('Cooling water');
  });

  it('saves a new state, and the state belongs to the case added before', async () => {
    modeler = await createModeler();
    vi.stubGlobal('prompt', () => 'Winter');
    await show(MaterialLibraryPanel, { initialTab: 'states' });
    await click(button('+ Add Case'));
    await click(button('+ Add State'));
    await type(field('Label'), 'Cold feed');
    await click(button('+ Add property'));
    await type(document.querySelector('[placeholder^="Property"]')!, 'MassFlow');
    await type(document.querySelector('[placeholder="Value"]')!, '14,5');
    await type(document.querySelector('[placeholder="Unit"]')!, 'KilogramPerSecond');
    await click(button('Save'));

    // Reopening the file must give the same content again.
    const xml = await saved();
    modeler = await createModeler(xml);
    expect(counts(await saved())).toMatchObject({ MaterialState: 1, MaterialStateType: 1 });
    await show(MaterialLibraryPanel, { initialTab: 'states' });
    expect(document.body.textContent).toContain('Winter');
    expect(document.body.textContent).toContain('MassFlow 14,5 KilogramPerSecond');

    const dexpi = await new BpmnToDexpiTransformer().transform(await saved());
    expect(dexpi).toContain('Winter - Cold feed');
    expect(dexpi).toMatch(/<Double>14\.5<\/Double>/);
  });

  it('adds a case without hiding the states that are not in a case', async () => {
    modeler = await createModeler(EXAMPLE);
    vi.stubGlobal('prompt', () => 'Winter');
    await show(MaterialLibraryPanel, { initialTab: 'states' });
    await click(button('+ Add Case'));
    expect(button(/^States/).textContent).toBe('States (12)');
    const dexpi = await new BpmnToDexpiTransformer().transform(await saved());
    expect(dexpi.match(/type="Process\/Process\.MaterialState"/g)).toHaveLength(12);
  });

  it('deletes one state with its data and the streams’ references to it', async () => {
    modeler = await createModeler(EXAMPLE);
    vi.stubGlobal('confirm', () => true);
    expect(await saved()).toContain('uidRef="uuid_MS_S1"');
    await show(MaterialLibraryPanel, { initialTab: 'states' });
    const item = [...document.querySelectorAll('.item')].find(i => i.querySelector('strong')?.textContent === 'A Feed');
    await click(item!.querySelector('button')!);
    const xml = await saved();
    expect(counts(xml)).toMatchObject({ MaterialState: 11, MaterialStateType: 11, Composition: 11 });
    expect(xml).not.toMatch(/uuid_MS_S1["_]/);
  });
});

describe('material editor', () => {
  it('saves a changed state and leaves the rest of the file as it was', async () => {
    modeler = await createModeler(EXAMPLE);
    const before = await saved();
    const state = await openInEditor('states', 'A Feed');
    expect(state.flow.scalars).toEqual([expect.objectContaining({ property: 'MoleFlow', value: '0.00311111' })]);
    await type(field('Label'), 'Hydrogen feed');
    await click(button('Save Changes'));
    const after = await saved();
    // The diagram part holds label sizes, which the test DOM cannot measure.
    const model = (xml: string) => xml.slice(0, xml.indexOf('BPMNDiagram'));
    expect(model(after)).toBe(model(before).replace(
      '<dexpi:data property="Label">A Feed</dexpi:data>', '<dexpi:data property="Label">Hydrogen feed</dexpi:data>'));
  });

  it('saves a changed fraction and flow value', async () => {
    modeler = await createModeler(EXAMPLE);
    await openInEditor('states', 'A Feed');
    await type(document.querySelector('[placeholder="Fraction"]')!, '98.5');
    const flow = [...document.querySelectorAll('input')].find(i => i.value === '0.00311111')!;
    await type(flow, '0.004');
    await click(button('Save Changes'));
    const xml = await saved();
    expect(entry(xml, 'Composition', 'uuid_MS_S1_Composition').match(/property="Values">[^<]*/g)!.slice(0, 2))
      .toEqual(['property="Values">98.5', 'property="Values">0.01']);
    const stateType = entry(xml, 'MaterialStateType', 'uuid_MS_S1_MST');
    expect(stateType).toContain('0.004<');
    expect(stateType).toContain('KilomolePerSecond');
    expect(stateType).toContain('unitEnum="MoleFlowRateUnit"');
  });

  it('saves a changed template', async () => {
    modeler = await createModeler(EXAMPLE);
    await openInEditor('templates', 'Water');
    await type(field('Label'), 'Cooling water');
    await type(field('Number of Phases'), '3');
    await click(button('Save Changes'));
    const template = entry(await saved(), 'MaterialTemplate', 'uuid_Water_MaterialTemplate');
    expect(template).toContain('property="Label">Cooling water<');
    expect(template).toContain('property="NumberOfPhases">3<');
    expect(template).toContain('objects="#uuid_Component_H2O"');
  });
});

describe('stream panel', () => {
  it('stores the chosen material state on the stream', async () => {
    modeler = await createModeler(EXAMPLE);
    const flow = modeler.get('elementRegistry').get('Flow_0etbhjc');
    const stateRefs = () => flow.businessObject.extensionElements.values
      .find((v: any) => v.$type === 'dexpi:Stream').references
      .filter((r: any) => r.property === 'MaterialStateReference').map((r: any) => r.uidRef);
    await show(StreamPropertiesPanel, { element: flow });
    expect(stateRefs()).toEqual(['uuid_MS_S6']);
    await type(field('Select State'), 'uuid_MS_S1');
    expect(stateRefs()).toEqual(['uuid_MS_S1']);
    await type(field('Select State'), '');
    expect(stateRefs()).toEqual([]);
  });
});
