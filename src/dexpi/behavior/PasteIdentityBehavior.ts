/**
 * Gives pasted steps, ports and streams their own DEXPI identity.
 *
 * bpmn-js assigns a new BPMN id to a pasted element but copies its extension
 * elements unchanged. The copy then had the same DEXPI uid and port ids as the
 * original, which makes the export invalid (duplicate Object ids) and attaches
 * the copy's streams to the original's ports.
 *
 * Material templates and states are left alone: a copied data object that
 * holds them still describes the same materials.
 */

// Run after bpmn-js has put the copied business object on the descriptor
// (default priority 1000) and resolved its references (750).
const LOW_PRIORITY = 500;
const CACHE_KEY = '-dexpi-paste';

interface PasteState {
  /** Port id of the original → port id of the copy. */
  portIds: Map<string, string>;
  ports: any[];
}

const annotation = (businessObject: any, type: 'element' | 'stream'): any | undefined =>
  (businessObject?.extensionElements?.values ?? []).find(
    (v: any) => String(v.$type).toLowerCase() === `dexpi:${type}`,
  );

export default class PasteIdentityBehavior {
  static $inject = ['eventBus', 'elementRegistry'];

  private elementRegistry: any;

  constructor(eventBus: any, elementRegistry: any) {
    this.elementRegistry = elementRegistry;
    eventBus.on('copyPaste.pasteElement', LOW_PRIORITY, (context: any) => {
      const { cache, descriptor } = context;
      // Labels share the business object of the element they belong to.
      if (descriptor.labelTarget || !descriptor.businessObject) return;
      const state: PasteState = (cache[CACHE_KEY] ??= { portIds: new Map(), ports: [] });
      this.renewIdentity(descriptor.businessObject, descriptor.id, state);
    });
  }

  private renewIdentity(businessObject: any, originalId: string, state: PasteState): void {
    const id: string = businessObject.id;
    const element = annotation(businessObject, 'element');
    const stream = annotation(businessObject, 'stream');

    if (element?.uid && this.isUidInUse(element.uid)) element.uid = `uid_${id}`;

    // The BPMN id only stays the same when the original is gone (cut and
    // paste, or another diagram). Then its ports keep their ids as well.
    if (id === originalId) return;

    if (element) {
      if (element.identifier === originalId) element.identifier = id;
      this.renewPorts(element, id, originalId, state);
    }
    if (stream) {
      if (stream.identifier === originalId) stream.identifier = id;
      for (const key of ['sourcePortId', 'targetPortId', 'sourcePortRef', 'targetPortRef']) {
        const copy = state.portIds.get(stream[key]);
        if (copy) stream[key] = copy;
      }
    }
  }

  private renewPorts(element: any, id: string, originalId: string, state: PasteState): void {
    const taken = new Set<string>();
    for (const port of element.ports ?? []) {
      const oldPortId: string = port.portId || port.id || '';
      const base = oldPortId.startsWith(`${originalId}_`)
        ? id + oldPortId.slice(originalId.length)
        : `${id}_${port.name || 'port'}_port`;
      let portId = base;
      for (let n = 2; taken.has(portId); n++) portId = `${base}_${n}`;
      taken.add(portId);
      if (oldPortId) state.portIds.set(oldPortId, portId);
      if (port.id) port.id = portId;
      if (port.portId || !port.id) port.portId = portId;

      // Parents are pasted before their children. If the parent's port is not
      // among the copies, the parent was not copied, and its port already
      // belongs to the original step.
      if (port.superReference && !state.portIds.has(port.superReference)) {
        port.superReference = undefined;
      }
      state.ports.push(port);
    }
    // Links between a subprocess port and the port of a step inside it.
    for (const port of state.ports) {
      for (const key of ['subReference', 'superReference']) {
        const copy = state.portIds.get(port[key]);
        if (copy) port[key] = copy;
      }
    }
  }

  private isUidInUse(uid: string): boolean {
    return this.elementRegistry.getAll().some(
      (el: any) => annotation(el.businessObject, 'element')?.uid === uid,
    );
  }
}
