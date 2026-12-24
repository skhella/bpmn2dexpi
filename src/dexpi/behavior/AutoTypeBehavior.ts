import CommandInterceptor from 'diagram-js/lib/command/CommandInterceptor';
import { DexpiProcessClassRegistry } from '../../transformer/DexpiProcessClassRegistry';
// The newest Process model: it has every class of the older one as well.
import processXmlRaw from '../../../dexpi-schema-files/2.0.1/Process.xml?raw';

// Build registry once at module load — same approach as DexpiRenderer /
// DexpiPropertiesPanel. Used to recognize InstrumentationActivity
// subclasses, whose connections must not grow InformationPorts (the
// class declares no Ports composition; DEXPI 2.0 connects instrumentation
// via ProcessStepReference / MeasuredVariableReference instead).
const BEHAVIOR_REGISTRY = DexpiProcessClassRegistry.fromXml(processXmlRaw);

/**
 * Automatically sets default DEXPI types for newly created elements
 */
export default class AutoTypeBehavior extends CommandInterceptor {
  private moddle: any;
  private eventBus: any;
  private modeling: any;
  private reconciling = false;

  static $inject = ['eventBus', 'moddle', 'modeling'];

  constructor(eventBus: any, moddle: any, modeling: any) {
    super(eventBus);

    this.moddle = moddle;
    this.eventBus = eventBus;
    this.modeling = modeling;

    // Listen to shape creation
    this.postExecuted('shape.create', (event: any) => {
      const context = event.context;
      const shape = context.shape;
      
      this.autoSetDexpiType(shape);
    });

    // Listen to connection creation for auto-setting stream type
    this.postExecuted('connection.create', (event: any) => {
      const context = event.context;
      const connection = context.connection;
      
      console.log('Connection created:', connection);
      // Small delay to ensure connection is fully established
      setTimeout(() => {
        if (connection.type === 'bpmn:Association' ||
            connection.type === 'bpmn:DataOutputAssociation' ||
            connection.type === 'bpmn:DataInputAssociation') {
          this.autoSetInformationFlow(connection);
        } else {
          this.autoSetStreamType(connection);
        }
      }, 50);
    });

    // Dragging a stream's end to another step (or dropping a step onto the
    // stream) leaves its stored port behind on the old step.
    this.postExecuted('connection.reconnect', (event: any) => {
      const { connection, oldSource, oldTarget } = event.context;
      if (connection.source !== oldSource) this.moveStreamEnd(connection, 'source', oldSource);
      if (connection.target !== oldTarget) this.moveStreamEnd(connection, 'target', oldTarget);
    });

    // Editing a step's ports can rename or remove one that a stream uses.
    this.postExecuted('element.updateProperties', (event: any) => {
      const el = event.context?.element;
      if (!el || el.waypoints) return;
      (el.outgoing || []).forEach((c: any) => this.syncStreamEnd(c, 'source'));
      (el.incoming || []).forEach((c: any) => this.syncStreamEnd(c, 'target'));
    });

    // Re-classifying a task (e.g. to MeasuringProcessVariable, or away
    // from it) changes whether its data-association chains may carry
    // InformationPorts — reconcile every attached chain. The reconciling
    // flag keeps our own port edits from re-entering.
    this.postExecuted('element.updateProperties', (event: any) => {
      if (this.reconciling) return;
      const el = event.context?.element;
      if (!el || !this.isTaskLike(el)) return;
      const dataObjects = new Set<any>();
      [...(el.incoming || []), ...(el.outgoing || [])].forEach((c: any) => {
        if (
          c.type === 'bpmn:DataInputAssociation' ||
          c.type === 'bpmn:DataOutputAssociation' ||
          c.type === 'bpmn:Association'
        ) {
          const other = c.source === el ? c.target : c.source;
          if (other?.type === 'bpmn:DataObjectReference') dataObjects.add(other);
        }
      });
      dataObjects.forEach((d) => this.reconcileInformationPorts(d));
    });

    // Deleting an association can turn an instrumentation chain into a
    // plain one (or vice versa) — reconcile what remains.
    this.postExecuted('connection.delete', (event: any) => {
      if (this.reconciling) return;
      const connection = event.context?.connection;
      if (
        !connection ||
        (connection.type !== 'bpmn:DataInputAssociation' &&
          connection.type !== 'bpmn:DataOutputAssociation' &&
          connection.type !== 'bpmn:Association')
      ) {
        return;
      }
      const dataObjectEnd = [connection.source, connection.target].find(
        (el: any) => el?.type === 'bpmn:DataObjectReference'
      );
      if (dataObjectEnd) this.reconcileInformationPorts(dataObjectEnd);
    });

  }

  private autoSetDexpiType(element: any): void {
    const businessObject = element.businessObject;
    
    // Check if it's a task-like element
    const isTask = element.type === 'bpmn:Task' || 
                   element.type === 'bpmn:SubProcess' ||
                   element.type?.includes('Task') ||
                   element.type === 'bpmn:CallActivity';
    
    const isStartEvent = element.type === 'bpmn:StartEvent' || 
                         element.type === 'bpmn:IntermediateCatchEvent';
    
    const isEndEvent = element.type === 'bpmn:EndEvent' || 
                       element.type === 'bpmn:IntermediateThrowEvent';

    if (!isTask && !isStartEvent && !isEndEvent) {
      return;
    }

    // Check if it already has extension elements
    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = this.moddle.create('bpmn:ExtensionElements');
      businessObject.extensionElements = extensionElements;
    }

    if (!extensionElements.values) {
      extensionElements.values = [];
    }

    // Check if dexpi:Element already exists
    const existingDexpiElement = extensionElements.values.find(
      (e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element'
    );

    if (existingDexpiElement) {
      // Already has DEXPI data, don't override
      return;
    }

    // Create new dexpi:Element with default type
    const dexpiElement = this.moddle.create('dexpi:Element');
    
    if (isTask) {
      dexpiElement.dexpiType = 'ProcessStep';
    } else if (isStartEvent) {
      dexpiElement.dexpiType = 'Source';
    } else if (isEndEvent) {
      dexpiElement.dexpiType = 'Sink';
    }

    extensionElements.values.push(dexpiElement);

    // Fire element.changed event to trigger renderer update
    this.eventBus.fire('element.changed', { element });
  }

  private autoSetInformationFlow(connection: any): void {
    const businessObject = connection.businessObject;

    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = this.moddle.create('bpmn:ExtensionElements');
      businessObject.extensionElements = extensionElements;
    }
    if (!extensionElements.values) {
      extensionElements.values = [];
    }

    const existingStream = extensionElements.values.find(
      (e: any) => e.$type === 'dexpi:Stream' || e.$type === 'Stream'
    );
    if (existingStream) return;

    const stream = this.moddle.create('dexpi:Stream');
    stream.streamType = 'InformationFlow';
    stream.uid = businessObject.id;
    stream.identifier = businessObject.id;
    extensionElements.values.push(stream);

    this.modeling.updateProperties(connection, { extensionElements });
    this.eventBus.fire('element.changed', { element: connection });

    // Port management is chain-aware: InformationPorts only make sense
    // when the information flow runs between two non-instrumentation
    // elements (InformationFlow connects InformationPort instances, and
    // only classes with a Ports composition — ProcessSteps — may own
    // one). A chain that touches an InstrumentationActivity connects via
    // ProcessStepReference / MeasuredVariableReference instead, so no
    // ports are created there — and ones auto-created before the task
    // was classified are removed again.
    const dataObjectEnd = [connection.source, connection.target].find(
      (el: any) => el?.type === 'bpmn:DataObjectReference'
    );
    if (dataObjectEnd) {
      this.reconcileInformationPorts(dataObjectEnd);
    }
  }

  private isTaskLike(el: any): boolean {
    return !!el && (
      el.type === 'bpmn:Task' || el.type === 'bpmn:SubProcess' ||
      el.type?.includes('Task') || el.type === 'bpmn:CallActivity'
    );
  }

  private isInstrumentationClassed(el: any): boolean {
    const vals = el?.businessObject?.extensionElements?.values;
    const de = Array.isArray(vals)
      ? vals.find((v: any) => v.$type === 'dexpi:Element' || v.$type === 'dexpi:element')
      : undefined;
    const t = de?.dexpiType || '';
    return !!t && BEHAVIOR_REGISTRY.hasAncestor(t, 'InstrumentationActivity');
  }

  private dataAssociationsOf(dataObject: any): any[] {
    return [...(dataObject.incoming || []), ...(dataObject.outgoing || [])].filter(
      (c: any) =>
        c.type === 'bpmn:DataInputAssociation' ||
        c.type === 'bpmn:DataOutputAssociation' ||
        c.type === 'bpmn:Association'
    );
  }

  private getStreamAnnotation(connection: any): any | undefined {
    const values = connection?.businessObject?.extensionElements?.values;
    return Array.isArray(values)
      ? values.find((e: any) => e.$type === 'dexpi:Stream' || e.$type === 'Stream')
      : undefined;
  }

  private removePortById(element: any, portId: string): void {
    const values = element?.businessObject?.extensionElements?.values;
    const dexpiElement = Array.isArray(values)
      ? values.find((e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element')
      : undefined;
    if (!dexpiElement?.ports) return;
    const before = dexpiElement.ports.length;
    dexpiElement.ports = dexpiElement.ports.filter(
      (pt: any) => (pt.portId || pt.id) !== portId
    );
    if (dexpiElement.ports.length !== before) {
      this.modeling.updateProperties(element, {
        extensionElements: element.businessObject.extensionElements,
      });
      this.eventBus.fire('element.changed', { element });
    }
  }

  private hasPortId(element: any, portId: string): boolean {
    const values = element?.businessObject?.extensionElements?.values;
    const dexpiElement = Array.isArray(values)
      ? values.find((e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element')
      : undefined;
    return !!dexpiElement?.ports?.some((pt: any) => (pt.portId || pt.id) === portId);
  }

  /**
   * Bring the InformationPorts of every data association attached to
   * `dataObject` in line with the chain's nature. Non-instrumentation
   * chain: each task endpoint owns an InformationPort referenced from the
   * association's stream annotation (created here if missing). Chain with
   * an InstrumentationActivity endpoint: no InformationPorts — any that
   * this behavior created earlier (tracked via the annotation's
   * sourcePortId/targetPortId) are removed. Idempotent; re-entrancy
   * guarded because the port edits themselves run updateProperties.
   */
  private reconcileInformationPorts(dataObject: any): void {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      const assocs = this.dataAssociationsOf(dataObject);
      const chainInstr = assocs.some((a: any) => {
        const other = a.source === dataObject ? a.target : a.source;
        return this.isTaskLike(other) && this.isInstrumentationClassed(other);
      });

      for (const assoc of assocs) {
        const other = assoc.source === dataObject ? assoc.target : assoc.source;
        if (!this.isTaskLike(other)) continue;
        const outlet = assoc.source === other; // task writes the variable
        const stream = this.getStreamAnnotation(assoc);
        // A freshly drawn association gets its dexpi:Stream annotation in a
        // deferred handler which then reconciles again — creating a port
        // before the annotation exists would leave an untracked orphan
        // when a sibling association triggers reconcile first.
        if (!stream) continue;
        const annotated = outlet ? stream.sourcePortId : stream.targetPortId;

        if (chainInstr) {
          if (annotated) {
            this.removePortById(other, annotated);
            if (outlet) stream.sourcePortId = undefined;
            else stream.targetPortId = undefined;
            this.modeling.updateProperties(assoc, {
              extensionElements: assoc.businessObject.extensionElements,
            });
          }
        } else {
          if (!annotated || !this.hasPortId(other, annotated)) {
            const portName = this.getNextPortName(other, outlet ? 'IO' : 'II');
            const pid = this.createPort(other, portName, 'InformationPort', outlet ? 'Outlet' : 'Inlet');
            if (stream) {
              if (outlet) stream.sourcePortId = pid;
              else stream.targetPortId = pid;
              this.modeling.updateProperties(assoc, {
                extensionElements: assoc.businessObject.extensionElements,
              });
            }
          }
        }
      }
    } finally {
      this.reconciling = false;
    }
  }

  private autoSetStreamType(connection: any): void {
    if (connection.type !== 'bpmn:SequenceFlow') {
      return;
    }

    const businessObject = connection.businessObject;

    // Check if it already has extension elements with stream data
    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = this.moddle.create('bpmn:ExtensionElements');
      businessObject.extensionElements = extensionElements;
    }

    if (!extensionElements.values) {
      extensionElements.values = [];
    }

    // Check if Stream already exists
    const existingStream = extensionElements.values.find(
      (e: any) => e.$type === 'dexpi:Stream' || e.$type === 'Stream'
    );

    if (existingStream) {
      // Already has stream data, don't override
      return;
    }

    // Create new Stream with MaterialFlow as default type
    const stream = this.moddle.create('dexpi:Stream');
    stream.streamType = 'MaterialFlow';
    stream.uid = businessObject.id; // Use BPMN ID as UID
    stream.identifier = businessObject.id;

    extensionElements.values.push(stream);

    // Auto-generate ports on source and target elements
    this.autoGeneratePorts(connection, stream);
  }

  /** Port type and port name prefixes for a kind of flow. */
  private portKind(streamType: string): { portType: string; outletPrefix: string; inletPrefix: string } {
    switch (streamType) {
      case 'ThermalEnergyFlow':
        return { portType: 'ThermalEnergyPort', outletPrefix: 'TEO', inletPrefix: 'TEI' };
      case 'MechanicalEnergyFlow':
        return { portType: 'MechanicalEnergyPort', outletPrefix: 'MEO', inletPrefix: 'MEI' };
      case 'ElectricalEnergyFlow':
        return { portType: 'ElectricalEnergyPort', outletPrefix: 'EEO', inletPrefix: 'EEI' };
      case 'EnergyFlow': // generic fallback
        return { portType: 'ThermalEnergyPort', outletPrefix: 'TEO', inletPrefix: 'TEI' };
      case 'InformationFlow':
        return { portType: 'InformationPort', outletPrefix: 'IO', inletPrefix: 'II' };
      default: // MaterialFlow
        return { portType: 'MaterialPort', outletPrefix: 'MO', inletPrefix: 'MI' };
    }
  }

  private portsOf(element: any): any[] | undefined {
    const values = element?.businessObject?.extensionElements?.values;
    return Array.isArray(values)
      ? values.find((e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element')?.ports
      : undefined;
  }

  /** The port a stream's stored reference means, by the rules of the export. */
  private findPort(element: any, ref: string): any | undefined {
    return this.portsOf(element)?.find((p: any) => {
      const id = p.portId || p.id;
      return id === ref || id === `${element.businessObject.id}_${ref}` || p.name === ref;
    });
  }

  /** Replace one end of a "MO1 - MI1" or "MO1 - Feed - MI1" stream name. */
  private renamedEnd(name: string, end: 'source' | 'target', oldPort: string, newPort: string): string {
    const parts = name.split(' - ');
    const at = end === 'source' ? 0 : parts.length - 1;
    if (parts.length < 2 || parts[at].trim() !== oldPort) return name;
    parts[at] = newPort;
    return parts.join(' - ');
  }

  /**
   * Give a reconnected stream a port on its new step. The old port stays, as
   * it does when a stream is deleted. Streams without a stored port are left
   * alone.
   */
  private moveStreamEnd(connection: any, end: 'source' | 'target', oldElement: any): void {
    if (connection.type !== 'bpmn:SequenceFlow') return;
    const stream = this.getStreamAnnotation(connection);
    const key = end === 'source' ? 'sourcePortId' : 'targetPortId';
    const element = connection[end];
    if (!stream?.[key] || !element || this.findPort(element, stream[key])) return;

    const { portType, outletPrefix, inletPrefix } = this.portKind(stream.streamType);
    const portName = this.getNextPortName(element, end === 'source' ? outletPrefix : inletPrefix);
    const oldPortName = this.findPort(oldElement, stream[key])?.name;
    const portId = this.createPort(element, portName, portType, end === 'source' ? 'Outlet' : 'Inlet');
    this.modeling.updateModdleProperties(connection, stream, { [key]: portId });

    const name = connection.businessObject.name || '';
    const newName = oldPortName ? this.renamedEnd(name, end, oldPortName, portName) : name;
    if (newName !== name) this.modeling.updateProperties(connection, { name: newName });
  }

  /**
   * Keep a stream's stored port valid after an edit of the step's ports. If
   * the id is gone, follow the port that the stream's name shows; without one,
   * drop the reference, because the export leaves out a stream that names an
   * unknown port.
   */
  private syncStreamEnd(connection: any, end: 'source' | 'target'): void {
    if (connection.type !== 'bpmn:SequenceFlow') return;
    const stream = this.getStreamAnnotation(connection);
    const key = end === 'source' ? 'sourcePortId' : 'targetPortId';
    const element = connection[end];
    const ports = this.portsOf(element);
    if (!stream?.[key] || !ports || this.findPort(element, stream[key])) return;

    const parts = (connection.businessObject.name || '').split(' - ').map((p: string) => p.trim());
    const shown = parts.length > 1 ? parts[end === 'source' ? 0 : parts.length - 1] : '';
    const port = shown ? ports.find((p: any) => p.name === shown) : undefined;
    this.modeling.updateModdleProperties(connection, stream, {
      [key]: port ? port.portId || port.id : undefined,
    });
  }

  private autoGeneratePorts(connection: any, stream: any): void {
    const streamType = stream.streamType;
    const source = connection.source;
    const target = connection.target;

    console.log('Auto-generating ports for connection:', connection.id, 'StreamType:', streamType);
    console.log('Source:', source, 'Target:', target);

    if (!source || !target) {
      console.log('Source or target missing, skipping port generation');
      return;
    }

    const { portType, outletPrefix, inletPrefix } = this.portKind(streamType);

    // Create outlet port on source
    const outletPortName = this.getNextPortName(source, outletPrefix);
    stream.sourcePortId = this.createPort(source, outletPortName, portType, 'Outlet');

    // Create inlet port on target
    const inletPortName = this.getNextPortName(target, inletPrefix);
    stream.targetPortId = this.createPort(target, inletPortName, portType, 'Inlet');

    // The stream now names its own ports (sourcePortId / targetPortId). Without
    // that, the export attaches every stream to the step's first port.
    // Update connection name to show port connection
    this.modeling.updateProperties(connection, {
      name: `${outletPortName} - ${inletPortName}`
    });
  }

  private getNextPortName(element: any, prefix: string): string {
    const businessObject = element.businessObject;
    const extensionElements = businessObject.extensionElements;

    let maxNumber = 0;

    if (extensionElements && extensionElements.values) {
      // Check dexpi:Element ports
      const dexpiElement = extensionElements.values.find(
        (e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element'
      );

      if (dexpiElement && dexpiElement.ports) {
        dexpiElement.ports.forEach((port: any) => {
          const name = port.name || '';
          if (name.startsWith(prefix)) {
            const num = parseInt(name.substring(prefix.length));
            if (!isNaN(num) && num > maxNumber) {
              maxNumber = num;
            }
          }
        });
      }

      // Check legacy ports container
      const portsContainer = extensionElements.values.find(
        (e: any) => {
          const type = (e.$type || '').toLowerCase();
          return type === 'ports' || type.includes('ports') || e.port !== undefined;
        }
      );

      if (portsContainer) {
        const legacyPorts = portsContainer.port || [];
        (Array.isArray(legacyPorts) ? legacyPorts : [legacyPorts]).forEach((port: any) => {
          const name = port.name || port.label || '';
          if (name.startsWith(prefix)) {
            const num = parseInt(name.substring(prefix.length));
            if (!isNaN(num) && num > maxNumber) {
              maxNumber = num;
            }
          }
        });
      }
    }

    return `${prefix}${maxNumber + 1}`;
  }

  /** Add a port to a step and return its id. */
  private createPort(element: any, portName: string, portType: string, direction: string): string {
    const businessObject = element.businessObject;

    // Ensure extension elements exist
    let extensionElements = businessObject.extensionElements;
    if (!extensionElements) {
      extensionElements = this.moddle.create('bpmn:ExtensionElements');
      businessObject.extensionElements = extensionElements;
    }

    if (!extensionElements.values) {
      extensionElements.values = [];
    }

    // Find or create dexpi:Element
    let dexpiElement = extensionElements.values.find(
      (e: any) => e.$type === 'dexpi:Element' || e.$type === 'dexpi:element'
    );

    if (!dexpiElement) {
      dexpiElement = this.moddle.create('dexpi:Element');
      extensionElements.values.push(dexpiElement);
    }

    // Initialize ports array if it doesn't exist
    if (!dexpiElement.ports) {
      dexpiElement.ports = [];
    }

    // Create the port using dexpi:Port type
    const port = this.moddle.create('dexpi:Port');
    port.portId = `${businessObject.id}_${portName}_port`;
    // A renamed port keeps its id, so the id of a new one can be taken.
    for (let n = 2; this.hasPortId(element, port.portId); n++) {
      port.portId = `${businessObject.id}_${portName}_${n}_port`;
    }
    port.name = portName;
    port.portType = portType;
    port.direction = direction;

    dexpiElement.ports.push(port);

    // Update the element to trigger re-render
    this.modeling.updateProperties(element, {
      extensionElements
    });

    // Fire element.changed event
    this.eventBus.fire('element.changed', { element });
    return port.portId;
  }
}
