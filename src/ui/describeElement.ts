/** What a diagram element is called in DEXPI terms, for headings and search. */
import { RENDERER_REGISTRY } from '../dexpi/renderer/DexpiRenderer';
import { figureFor } from '../dexpi/figures/stepFigures';
import { isMaterialStatesContainer, isMaterialTemplatesContainer } from '../utils/materialContainers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface ElementInfo {
  kind: string;
  name: string;
  /** DEXPI class, where the element carries one. */
  type: string;
  figure: string | null;
}

export function describeElement(element: Any): ElementInfo {
  const bo = element.businessObject ?? {};
  const dexpi = bo.extensionElements?.values?.find((v: Any) =>
    String(v.$type ?? '').toLowerCase().endsWith(':element'));
  const type: string = dexpi?.dexpiType ?? '';
  const name: string = bo.name ?? '';
  const of = (kind: string, figure: string | null = null): ElementInfo => ({ kind, name, type, figure });

  switch (element.type) {
    case 'bpmn:SequenceFlow': return of('Stream');
    case 'bpmn:Association': return of('Information flow');
    case 'bpmn:DataInputAssociation':
    case 'bpmn:DataOutputAssociation': return of('Data link');
    case 'bpmn:DataObjectReference':
    case 'bpmn:DataObject':
      return of(isMaterialTemplatesContainer(element) || isMaterialStatesContainer(element) ? 'Material library' : 'Process variable');
    case 'bpmn:Participant': return of('Pool');
    case 'bpmn:StartEvent': return of('Source', 'source');
    case 'bpmn:EndEvent': return of('Sink', 'sink');
  }
  if (/(Task|SubProcess|CallActivity)$/.test(element.type ?? '')) {
    const instrument = type !== '' && RENDERER_REGISTRY.hasAncestor(type, 'InstrumentationActivity');
    return of(instrument ? 'Instrument' : 'Process step', figureFor(type, RENDERER_REGISTRY, dexpi?.customSuperType) ?? 'step');
  }
  return of(String(element.type ?? '').replace('bpmn:', '').replace(/([a-z])([A-Z])/g, '$1 $2'));
}
