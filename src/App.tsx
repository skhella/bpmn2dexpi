import { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';
import dexpiExtension from './dexpi';
import dexpiDescriptor from './dexpi/moddle/dexpi.json';
import { DexpiPropertiesPanel, StreamPropertiesPanel } from './components/DexpiPropertiesPanel';
import { DataObjectPropertiesPanel } from './components/DataObjectPropertiesPanel';
import { MaterialLibraryPanel } from './components/MaterialLibraryPanel';
import { MaterialEditorPanel } from './components/MaterialEditorPanel';
import { Neo4jExportModal } from './components/Neo4jExportModal';
import { IntroGuide, StartPanel } from './components/IntroGuide';
import { GuidedTour } from './components/GuidedTour';
import { CiteDialog } from './components/CiteDialog';
import { BpmnToDexpiTransformer } from './transformer/BpmnToDexpiTransformer';
import { DexpiProcessClassRegistry } from './transformer/DexpiProcessClassRegistry';
import {
  DEFAULT_DEXPI_VERSION,
  DEXPI_VERSIONS,
  detectDexpiVersion,
  dexpiVersionInfo,
  isDexpiVersion,
  type DexpiVersion,
} from './transformer/dexpiVersions';
import { modelSourceList, modelSources } from './dexpi/modelSources';
import { generateProfileFromDexpiXml } from './transformer/DexpiProfileGenerator';
import { DexpiToBpmnTransformer, DexpiImportError } from './transformer/DexpiToBpmnTransformer';
import { PidImportDialog } from './components/PidImportDialog';
import tepExampleBpmn from '../examples/Tennessee_Eastman_Process.bpmn?raw';
import { exportToNeo4j } from './utils/neo4jExporter';
import { diagramFromHash, LINK_PARAM } from './utils/openFromLink';
import type { Neo4jConfig } from './utils/neo4jExporter';
import {
  isMaterialStatesContainer,
  isMaterialTemplatesContainer,
} from './utils/materialContainers';
import { sniffDiagram } from './utils/sniffDiagram';
import { TopBar } from './ui/TopBar';
import { ViewBar } from './ui/ViewBar';
import { Inspector } from './ui/Inspector';
import { Finder, type FinderCommand } from './ui/Finder';
import { Dialog } from './ui/Dialog';
import { ExportDialog, type ExportFormat } from './ui/ExportDialog';
import { FindingsDialog, type Findings } from './ui/FindingsDialog';
import { Icon } from './ui/icons';
import { describeElement } from './ui/describeElement';
import { fitView, revealElement } from './ui/fitView';
import { applyTheme, loadTheme, type Theme } from './ui/theme';
import { version as appVersion } from '../package.json';
import './ui/themes.css';
import './App.css';
import './ui/canvas.css';

// Quiet project links shown in the app chrome: repository, the article the
// tool accompanies, and a one-click issue form whose title is pre-tagged
// with the running release so bug reports arrive versioned.
const REPO_URL = 'https://github.com/skhella/bpmn2dexpi';
const PAPER_URL = 'https://doi.org/10.1016/j.dche.2026.100326';
const ISSUE_URL = `${REPO_URL}/issues/new?title=${encodeURIComponent(`[v${appVersion}] `)}`;

const AUTOSAVE_KEY = 'bpmn2dexpi_autosave';
// The DEXPI version chosen in the top bar or the export dialog, kept across
// visits like the diagram itself, because the property dropdowns follow it.
const DEXPI_VERSION_KEY = 'bpmn2dexpi_dexpi_version';

// localStorage helpers — wrap every access so disabled-storage contexts
// (Firefox strict-privacy, Safari ITP, sandboxed iframes, storage-quota
// errors) don't crash the modeler-init effect at app start.
const safeLocalGetItem = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const safeLocalSetItem = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* storage disabled or quota exceeded */ }
};
const safeLocalRemoveItem = (key: string): void => {
  try { localStorage.removeItem(key); } catch { /* storage disabled */ }
};

/**
 * Normalise BPMN XML before feeding it to bpmn-js so files from any source
 * (our UI, Camunda Modeler, hand-edited, legacy TEP) parse identically:
 *
 * 1. Inject xmlns:dexpi if missing — bpmn-js silently drops dexpi:* elements
 *    whose namespace URI isn't declared on the root, even if they look correct.
 * 2. Strip <dexpi:ports> wrappers — moddle descriptor expects port elements
 *    as direct children of <dexpi:element>. Kept as a backward-compat fallback
 *    for older files that used the wrapper; current canonical TEP is flat.
 * 3. Convert bare <port> elements (Camunda export of our annotations without
 *    a namespace prefix) to <dexpi:port> so they match the dexpi moddle type.
 *
 * Pure Camunda BPMNs (no ports, no dexpi content) pass through unchanged.
 */
function preprocessBpmnXml(xml: string): string {
  let result = xml;

  // 1. Ensure xmlns:dexpi is declared
  if (!result.includes('xmlns:dexpi=')) {
    result = result.replace(
      /(<(?:bpmn:)?definitions\b[^>]*?)(\/?>)/,
      `$1 xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"$2`
    );
  }

  // 2. Strip <dexpi:ports> / <ports> wrappers (legacy / Camunda formats)
  result = result
    .replace(/<dexpi:ports>/g, '')
    .replace(/<\/dexpi:ports>/g, '')
    .replace(/<ports>/g, '')
    .replace(/<\/ports>/g, '');

  // 3. Convert bare <port> → <dexpi:port>
  if (/<port\b/.test(result)) {
    result = result
      .replace(/<port\b/g, '<dexpi:port')
      .replace(/<\/port>/g, '</dexpi:port>');
  }

  return result;
}

const initialDiagram = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"\n' +
  '                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"\n' +
  '                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"\n' +
  '                  xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"\n' +
  '                  id="Definitions_1"\n' +
  '                  targetNamespace="http://bpmn.io/schema/bpmn">\n' +
  '  <bpmn:process id="Process_1" isExecutable="false">\n' +
  '  </bpmn:process>\n' +
  '  <bpmndi:BPMNDiagram id="BPMNDiagram_1">\n' +
  '    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">\n' +
  '    </bpmndi:BPMNPlane>\n' +
  '  </bpmndi:BPMNDiagram>\n' +
  '</bpmn:definitions>';

/**
 * Force the renderer to re-run drawShape on every visible element after an
 * importXML completes. Two reasons it's needed:
 *
 * 1. InformationPort positions are computed from live association waypoints
 *    in DexpiRenderer.drawShape. On the initial render during importXML the
 *    waypoints aren't yet propagated to the elementRegistry, so ports land at
 *    fallback (anchorX/anchorY) positions until a re-render is triggered.
 *
 * 2. applyDexpiTypeColor (the green/blue task fill based on
 *    InstrumentationActivity vs ProcessStep ancestry) runs in drawShape too —
 *    same issue, fills don't show on imported diagrams until a re-render.
 *
 * Firing element.changed for every visible shape forces the renderer to
 * recompute both. Mirrors the no-op the port-visibility toggle effect runs.
 */
function refreshAllElementsAfterImport(bpmnModelerInstance: any): void {
  if (!bpmnModelerInstance) return;
  try {
    const elementRegistry = bpmnModelerInstance.get('elementRegistry');
    const eventBus = bpmnModelerInstance.get('eventBus');
    const all = elementRegistry.filter((el: any) => {
      const gfx = elementRegistry.getGraphics(el);
      return gfx &&
        el.type !== 'label' &&
        el.type !== 'bpmn:DataObjectReference' &&
        el.type !== 'bpmn:DataInputAssociation' &&
        el.type !== 'bpmn:DataOutputAssociation' &&
        !el.labelTarget;
    });
    all.forEach((element: any) => eventBus.fire('element.changed', { element }));
  } catch (e) {
    console.warn('refreshAllElementsAfterImport (non-fatal):', e);
  }
}

function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [modeler, setModeler] = useState<BpmnModeler | null>(null);
  const [selectedElement, setSelectedElement] = useState<any>(null);
  const [validationMessage, setValidationMessageText] = useState<string>('');
  // Toast tone. Failures used to paint in the same green as successes; the
  // tone keeps "import failed" visibly red without a second toast element.
  const [validationTone, setValidationTone] = useState<'success' | 'error'>('success');
  const setValidationMessage = (text: string, tone: 'success' | 'error' = 'success') => {
    setValidationMessageText(text);
    setValidationTone(tone);
  };
  const setValidationError = (text: string) => setValidationMessage(text, 'error');
  // A P&ID handed to "Import DEXPI XML" gets a dialog, not a toast — the
  // explanation is longer than a one-liner and the file is valid DEXPI,
  // just the wrong part of the standard for this tool.
  const [pidImport, setPidImport] = useState<{ kind: 'plant' | 'proteus' | 'mixed'; detail: string; fileName: string } | null>(null);
  const [showPorts, setShowPorts] = useState<boolean>(false);
  // True while the diagram holds nothing but the root plane — a structural
  // registry check, so autosave restores, imports, and element creation all
  // flip it without extra wiring. An empty canvas shows the start panel,
  // until the user picks "Blank canvas".
  const [canvasEmpty, setCanvasEmpty] = useState<boolean>(false);
  const [startDismissed, setStartDismissed] = useState<boolean>(false);
  const [showMaterialLibrary, setShowMaterialLibrary] = useState<boolean>(false);
  // Strict-mode property-name fidelity validation toggle. Off by default
  // (DEXPI 2.0's permissive philosophy: any XSD-valid output is exchangeable,
  // so the user-facing default is XSD-only). When on, the next DEXPI export
  // additionally validates property names against Process.xml + Core.xml and
  // surfaces violations as warnings — but the export file is still produced
  // unconditionally.
  const [strictMode, setStrictMode] = useState<boolean>(false);

  // Loaded DEXPI Profile extensions (per-session only — not persisted to
  // localStorage; users must re-import after page reload). Each entry is
  // one Profile XML in the same DEXPI metamodel grammar Process.xml uses.
  // Profile classes are recognized as valid dexpiType targets in both
  // strict and non-strict mode, so importing a Profile silences the
  // "not a recognised DEXPI 2.0 Process class" warning for its classes.
  const [loadedProfiles, setLoadedProfiles] = useState<{ name: string; xml: string }[]>([]);
  // Hidden file-input ref for the "Import DEXPI Profile" button.
  const profileFileInputRef = useRef<HTMLInputElement>(null);
  // Guide dialog (what each shape becomes in DEXPI), from the Help menu.
  const [showIntroGuide, setShowIntroGuide] = useState<boolean>(false);

  // Ctrl+K finder over the model's elements and the app's commands.
  const [showFinder, setShowFinder] = useState<boolean>(false);

  // Asks before "New diagram" throws the current one away.
  const [confirmNew, setConfirmNew] = useState<boolean>(false);

  // Dashes running along the streams, in flow direction.
  const [flowing, setFlowing] = useState<boolean>(false);

  // A file is being dragged over the window.
  const [fileOver, setFileOver] = useState<boolean>(false);

  const [theme, setTheme] = useState<Theme>(loadTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);

  // Citation dialog, opened from the Help menu.
  const [showCiteDialog, setShowCiteDialog] = useState<boolean>(false);

  // Interactive step-by-step tour, entered from the intro guide.
  const [showTour, setShowTour] = useState<boolean>(false);

  // Strict-mode export-time warning modal. Populated by handleExportDexpi
  // when strict mode is on and the property-name validator finds
  // violations. Per the design contract the export still succeeds (file is
  // already downloaded by the time this populates); the modal exists so
  // the user knows the deliverable has fidelity gaps and can take a
  // one-click action (Generate Profile) to close them.
  const [strictWarning, setStrictWarning] = useState<Findings | null>(null);
  const [materialLibraryTab, setMaterialLibraryTab] = useState<'templates' | 'components' | 'states'>('templates');
  const [selectedMaterialItem, setSelectedMaterialItem] = useState<{type: 'template' | 'component' | 'state', data: any} | null>(null);
  const [showNeo4jModal, setShowNeo4jModal] = useState(false);
  const [neo4jExporting, setNeo4jExporting] = useState(false);
  const [neo4jProgress, setNeo4jProgress] = useState<{ current: number; total: number; stage: string } | null>(null);

  // Export dialog: the chosen format while it is open, null while closed. For
  // DEXPI it collects
  // the filename + model-metadata fields (projectName / projectDescription /
  // author) that previously hardcoded into handleExportDexpi. Values persist
  // across exports within the session so re-exports don't require retyping.
  const [exportFormat, setExportFormat] = useState<ExportFormat | null>(null);
  const [exportOptions, setExportOptions] = useState<{
    filename: string;
    projectName: string;
    projectDescription: string;
    author: string;
    /** Version to export; also decides what the property dropdowns offer. */
    dexpiVersion: DexpiVersion;
  }>(() => {
    const savedVersion = safeLocalGetItem(DEXPI_VERSION_KEY);
    return {
      filename: 'process-model-dexpi.xml',
      projectName: 'DEXPI Process Model',
      projectDescription: 'Generated from BPMN.io',
      author: 'bpmn2dexpi',
      dexpiVersion: isDexpiVersion(savedVersion) ? savedVersion : DEFAULT_DEXPI_VERSION,
    };
  });
  const dexpiVersion = exportOptions.dexpiVersion;
  const setDexpiVersion = (version: DexpiVersion) => {
    safeLocalSetItem(DEXPI_VERSION_KEY, version);
    setExportOptions(prev => ({ ...prev, dexpiVersion: version }));
  };

  const [bpmnExportFilename, setBpmnExportFilename] = useState<string>('process-model.bpmn');

  const [svgExportFilename, setSvgExportFilename] = useState<string>('process-diagram.svg');

  // Generate-Profile filename dialog. Derived output (not a user model
  // export) so it lives in its own state alongside the other filename
  // dialogs for consistency.
  const [showProfileExportDialog, setShowProfileExportDialog] = useState<boolean>(false);
  const [profileExportFilename, setProfileExportFilename] = useState<string>('generated-profile.xml');
  
  // Suppress native text selection for the duration of any diagram drag.
  // Safari anchors a page-wide selection when a drag that starts on an
  // unselectable element (a palette entry) sweeps across selectable text
  // (hints, panel copy, toasts) — the whole page paints as selected
  // mid-drag. diagram-js brackets every drag with drag.init/drag.cleanup;
  // a body class turns off user-select in between, and any selection
  // Safari already anchored is cleared on entry.
  useEffect(() => {
    if (!modeler) return;
    const eventBus = modeler.get('eventBus') as any;
    const onDragInit = () => {
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('dexpi-dragging');
    };
    const onDragCleanup = () => {
      document.body.classList.remove('dexpi-dragging');
    };
    eventBus.on('drag.init', onDragInit);
    eventBus.on('drag.cleanup', onDragCleanup);
    return () => {
      eventBus.off('drag.init', onDragInit);
      eventBus.off('drag.cleanup', onDragCleanup);
      onDragCleanup();
    };
  }, [modeler]);

  // Update global flag for port visibility
  useEffect(() => {
    (window as any).__dexpi_show_ports__ = showPorts;
    
    // Force canvas re-render when port visibility changes
    if (modeler) {
      const elementRegistry = modeler.get('elementRegistry') as any;
      const eventBus = modeler.get('eventBus') as any;
      
      // Get all elements to trigger re-render
      const allElements = elementRegistry.filter((el: any) => {
        // Only include elements that have graphics rendered
        const gfx = elementRegistry.getGraphics(el);
        return gfx && 
          el.type !== 'label' &&
          el.type !== 'bpmn:DataObjectReference' &&
          el.type !== 'bpmn:DataInputAssociation' &&
          el.type !== 'bpmn:DataOutputAssociation' &&
          !el.labelTarget;
      });
      
      // Trigger render events for all elements (shapes and connections)
      allElements.forEach((element: any) => {
        eventBus.fire('element.changed', { element });
      });
      
      // After re-render, directly update SequenceFlow graphics
      setTimeout(() => {
        // Helper function to check if an event is a port proxy
        const isPortProxyEvent = (element: any): boolean => {
          if (!element || (element.type !== 'bpmn:StartEvent' && element.type !== 'bpmn:EndEvent')) {
            return false;
          }
          
          const businessObject = element.businessObject;
          const extensionElements = businessObject?.extensionElements;
          
          // Check for port-based proxy (events WITH ports matching parent)
          if (extensionElements && extensionElements.values) {
            const portsContainer = extensionElements.values.find((e: any) => {
              const type = (e.$type || '').toLowerCase();
              return type === 'ports' || type.includes('ports') || e.port !== undefined;
            });
            
            if (portsContainer) {
              // Extract port name
              let portName: string | null = null;
              if (Array.isArray(portsContainer.port) && portsContainer.port.length > 0) {
                portName = portsContainer.port[0].name || portsContainer.port[0].label;
              } else if (portsContainer.port) {
                portName = portsContainer.port.name || portsContainer.port.label;
              } else if (portsContainer.$children && portsContainer.$children.length > 0) {
                portName = portsContainer.$children[0].name || portsContainer.$children[0].label;
              }
              
              if (portName) {
                // Check if parent has matching port
                const parent = element.parent;
                if (parent && (parent.type === 'bpmn:SubProcess' || parent.type === 'bpmn:Process')) {
                  const parentExtensions = parent.businessObject?.extensionElements;
                  if (parentExtensions && parentExtensions.values) {
                    const parentPortsContainer = parentExtensions.values.find((e: any) => {
                      const type = (e.$type || '').toLowerCase();
                      return type === 'ports' || type.includes('ports') || e.port !== undefined;
                    });
                    
                    if (parentPortsContainer) {
                      // Extract parent ports
                      let parentPorts: any[] = [];
                      if (Array.isArray(parentPortsContainer.port)) {
                        parentPorts = parentPortsContainer.port;
                      } else if (parentPortsContainer.port) {
                        parentPorts = [parentPortsContainer.port];
                      } else if (parentPortsContainer.$children) {
                        parentPorts = parentPortsContainer.$children;
                      }
                      
                      // Check if parent has matching port
                      const hasMatchingParentPort = parentPorts.some((port: any) => {
                        const pName = port.name || port.label;
                        return pName === portName;
                      });
                      
                      if (hasMatchingParentPort) {
                        return true;
                      }
                    }
                  }
                }
              }
            }
          }
          
          // Check for portless proxy (events WITHOUT ports connecting to activities with matching ports)
          // This handles legacy BPMN files where events don't have extensionElements
          const eventName = businessObject?.name;
          if (!eventName || !eventName.trim()) {
            return false;
          }
          
          // Get all incoming/outgoing sequence flows
          const flows = [...(element.incoming || []), ...(element.outgoing || [])];
          
          for (const flow of flows) {
            // Get the other end of the connection
            const otherElement = flow.source?.id === element.id ? flow.target : flow.source;
            
            // Check if other element is an Activity (Task or SubProcess)
            if (otherElement && (
              otherElement.type === 'bpmn:Task' ||
              otherElement.type === 'bpmn:SubProcess' ||
              otherElement.type === 'bpmn:ServiceTask' ||
              otherElement.type === 'bpmn:UserTask' ||
              otherElement.type === 'bpmn:ManualTask' ||
              otherElement.type === 'bpmn:ScriptTask' ||
              otherElement.type === 'bpmn:BusinessRuleTask' ||
              otherElement.type === 'bpmn:SendTask' ||
              otherElement.type === 'bpmn:ReceiveTask'
            )) {
              const activityExtensions = otherElement.businessObject?.extensionElements;
              if (activityExtensions && activityExtensions.values) {
                const activityPortsContainer = activityExtensions.values.find((e: any) => {
                  const type = (e.$type || '').toLowerCase();
                  return type === 'ports' || type.includes('ports') || e.port !== undefined;
                });
                
                if (activityPortsContainer) {
                  let activityPorts: any[] = [];
                  if (Array.isArray(activityPortsContainer.port)) {
                    activityPorts = activityPortsContainer.port;
                  } else if (activityPortsContainer.port) {
                    activityPorts = [activityPortsContainer.port];
                  } else if (activityPortsContainer.$children) {
                    activityPorts = activityPortsContainer.$children;
                  }
                  
                  // Check if any activity port matches the event name
                  const hasMatchingPort = activityPorts.some((port: any) => {
                    const portName = port.name || port.label;
                    return portName === eventName;
                  });
                  
                  if (hasMatchingPort) {
                    return true;
                  }
                }
              }
            }
          }
          
          return false;
        };
        
        const allFlows = elementRegistry.filter((el: any) => el.type === 'bpmn:SequenceFlow');
        allFlows.forEach((flow: any) => {
          const gfx = elementRegistry.getGraphics(flow);
          if (!gfx) return;
          
          const source = flow.source;
          const target = flow.target;
          
          // Use proper proxy detection
          const isSourceProxy = isPortProxyEvent(source);
          const isTargetProxy = isPortProxyEvent(target);
          
          if (showPorts && (isSourceProxy || isTargetProxy)) {
            // Apply dimming to entire connection
            gfx.setAttribute('opacity', '0.1');
            
            // Also dim the label if it exists
            if (flow.label) {
              const labelGfx = elementRegistry.getGraphics(flow.label);
              if (labelGfx) {
                labelGfx.setAttribute('opacity', '0.1');
              }
            }
          } else {
            // Reset styling
            gfx.removeAttribute('opacity');
            
            // Reset label opacity
            if (flow.label) {
              const labelGfx = elementRegistry.getGraphics(flow.label);
              if (labelGfx) {
                labelGfx.removeAttribute('opacity');
              }
            }
          }
        });
      }, 100);
      
    }
  }, [showPorts, modeler]);

  /**
   * Back to the whole process, from the name in the top bar: shows the top
   * plane, fits it and closes every panel. The model is untouched, so this
   * needs no confirmation.
   */
  const handleHomeReset = () => {
    if (!modeler) return;
    const canvas = modeler.get('canvas') as any;
    // Planes of collapsed subprocesses are the roots of type SubProcess.
    const top = canvas.getRootElements().find((r: any) => r.type !== 'bpmn:SubProcess');
    if (top && top !== canvas.getRootElement()) canvas.setRootElement(top);
    closeInspector();
    setShowMaterialLibrary(false);
    window.requestAnimationFrame(() => fitView(modeler));
  };

  const closeInspector = () => {
    setSelectedMaterialItem(null);
    if (modeler) (modeler.get('selection') as any).select(null);
  };

  useEffect(() => {
    if (!containerRef.current) return;

    let isDestroyed = false;

    const bpmnModeler = new BpmnModeler({
      container: containerRef.current,
      moddleExtensions: {
        dexpi: dexpiDescriptor
      },
      additionalModules: [
        dexpiExtension
      ]
    });
    // Debug/automation handle, same pattern as __dexpi_show_ports__.
    (window as any).__bpmn_modeler__ = bpmnModeler;

    const eventBus = bpmnModeler.get('eventBus') as any;

    eventBus.on('selection.changed', (e: any) => {
      if (isDestroyed) return;
      const element = e.newSelection[0];
      setSelectedElement(element || null);
      
      // Close material editor when selecting a diagram element
      if (element) {
        setSelectedMaterialItem(null);
      }
      
      // Auto-open Material Library when clicking a DataObjectReference
      // that actually carries materials data. Content-based detection
      // (the same helper the panel and transformer use) — so a renamed
      // container still triggers the auto-open, matching the materials-
      // routing contract introduced in PR #61.
      if (element?.type === 'bpmn:DataObjectReference') {
        if (isMaterialTemplatesContainer(element)) {
          setMaterialLibraryTab('templates');
          setShowMaterialLibrary(true);
        } else if (isMaterialStatesContainer(element)) {
          setMaterialLibraryTab('states');
          setShowMaterialLibrary(true);
        }
      }
    });

    // Restore autosaved diagram or use initial empty diagram
    const savedXml = safeLocalGetItem(AUTOSAVE_KEY);
    const diagramToLoad = savedXml || initialDiagram;

    const preprocessedToLoad = preprocessBpmnXml(diagramToLoad);
    bpmnModeler.importXML(preprocessedToLoad).then(() => {
      if (isDestroyed) return;

      refreshAllElementsAfterImport(bpmnModeler);

      fitView(bpmnModeler);

      // Entering or leaving a subprocess shows all of that plane. Runs after
      // bpmn-js has put its own scroll position back.
      eventBus.on('root.set', () => {
        // Two frames, so that a side panel closed by the same click is gone.
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          if (!isDestroyed) fitView(bpmnModeler);
        }));
      });

      // Auto-save on every diagram change
      eventBus.on('commandStack.changed', () => {
        bpmnModeler.saveXML({ format: true }).then(({ xml }) => {
          if (xml) safeLocalSetItem(AUTOSAVE_KEY, xml);
        });
      });

      // Now set the modeler state - the app is ready
      setModeler(bpmnModeler);
      if (savedXml) setValidationMessage('Restored previous session');
    }).catch((err: any) => {
      if (isDestroyed) return;
      console.error('Failed to import BPMN:', err);
      // If autosaved data was corrupted, fall back to empty diagram
      if (savedXml) {
        safeLocalRemoveItem(AUTOSAVE_KEY);
        bpmnModeler.importXML(preprocessBpmnXml(initialDiagram)).then(() => {
          refreshAllElementsAfterImport(bpmnModeler);
          setModeler(bpmnModeler);
        });
      } else {
        setModeler(bpmnModeler);
      }
    });

    return () => {
      isDestroyed = true;
      bpmnModeler.destroy();
    };
  }, []);

  // Track whether the canvas is empty. Only root planes register without a
  // parent, so "no element has a parent" is exactly "nothing modeled yet" —
  // across drilled-down subprocess planes too. commandStack.changed covers
  // every model edit (create, delete, undo, redo); import.done covers
  // importXML calls, which bypass the command stack.
  useEffect(() => {
    if (!modeler) return;
    const eventBus = modeler.get('eventBus') as any;
    const elementRegistry = modeler.get('elementRegistry') as any;
    const recompute = () => {
      setCanvasEmpty(!elementRegistry.getAll().some((el: any) => el.parent));
    };
    recompute();
    eventBus.on('import.done', recompute);
    eventBus.on('commandStack.changed', recompute);
    return () => {
      eventBus.off('import.done', recompute);
      eventBus.off('commandStack.changed', recompute);
    };
  }, [modeler]);

  /**
   * Run the full strict-mode validation pipeline against the current model
   * without producing a download. Mirrors the strict half of handleExportDexpi
   * — same registry, same transformer, same five-tier grouping — but skips
   * the Blob/download step and shows the strictWarning modal so users get
   * fidelity feedback on demand instead of having to export-then-read.
   * Produces a success banner when zero findings.
   */
  const handleValidateNow = async () => {
    if (!modeler) return;
    try {
      const result = await modeler.saveXML({ format: true });
      const bpmnXml = result.xml;
      if (!bpmnXml) {
        setValidationError('No BPMN XML to validate.');
        return;
      }
      const xmlForTransform = preprocessBpmnXml(bpmnXml);
      // Per-call transformer instance — see the same rationale in
      // handleExportDexpi. Without this, a concurrent Validate-now +
      // Export DEXPI XML would race on the module-singleton's
      // last*Validation fields and surface the wrong findings.
      const t = new BpmnToDexpiTransformer();
      await t.transform(xmlForTransform, {
        dexpiVersion,
        ...modelSources(dexpiVersion),
        profileXmls: loadedProfiles,
        strict: true,
      });
      const tierResults: { tier: string; result: typeof t.lastPropertyNameValidation }[] = [
        { tier: 'property-name + kind',  result: t.lastPropertyNameValidation },
        { tier: 'data-type',             result: t.lastDataTypeValidation },
        { tier: 'reference target-class',result: t.lastReferenceValidation },
        { tier: 'cardinality',           result: t.lastCardinalityValidation },
        { tier: 'class existence',       result: t.lastClassExistenceValidation },
      ];
      const groupList: { tier: string; key: string; count: number; sample: string }[] = [];
      let total = 0;
      for (const { tier, result: tierResult } of tierResults) {
        if (!tierResult || tierResult.valid) continue;
        const groups = new Map<string, { count: number; sample: string }>();
        for (const err of tierResult.errors) {
          total++;
          const colon = err.indexOf(':');
          const key = colon >= 0 ? err.slice(0, colon) : err;
          const sample = colon >= 0 ? err.slice(colon + 1).trim() : '';
          const g = groups.get(key);
          if (g) g.count++;
          else groups.set(key, { count: 1, sample });
        }
        for (const [key, { count, sample }] of groups) {
          groupList.push({ tier, key, count, sample });
        }
      }
      if (total === 0) {
        setValidationMessage('✓ No strict-mode fidelity findings on the current model.');
      } else {
        setStrictWarning({ totalCount: total, groups: groupList });
      }
    } catch (err) {
      setValidationError(`Validation failed: ${(err as Error).message}`);
    }
  };

  const handleExportBpmn = async () => {
    if (!modeler) return;

    try {
      const result = await modeler.saveXML({ format: true });
      const xml = result.xml;

      const blob = new Blob([xml || ''], { type: 'application/xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const rawName = (bpmnExportFilename || '').trim() || 'process-model.bpmn';
      a.download = /\.bpmn$/i.test(rawName) ? rawName : `${rawName}.bpmn`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

      setValidationMessage('BPMN XML exported successfully!');
    } catch (err) {
      console.error('Export failed:', err);
      setValidationError('Export failed: ' + (err as Error).message);
    }
  };

  /**
   * Trigger a browser download of `content` as an XML file named `filename`.
   *
   * The anchor is attached to the document for the click and the object URL
   * is revoked only after a delay: revoking in the same tick as the click can
   * abort the download, and when two downloads are started in one tick the
   * browser keeps only the last one — which is how an export with a profile
   * used to deliver the profile and lose the document.
   */
  const downloadXml = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  // Opens the export-options dialog. The user-supplied filename and metadata
  // fields are then passed into the actual transform via handleExportDexpi.
  const openExportDexpiDialog = () => {
    if (!modeler) return;
    setExportFormat('dexpi');
  };

  const handleExportDexpi = async () => {
    if (!modeler) return;

    try {
      // Step 1: Generate BPMN XML with DEXPI extensions
      const result = await modeler.saveXML({ format: true });
      const bpmnXml = result.xml;

      if (!bpmnXml) {
        setValidationError('No BPMN XML to transform');
        return;
      }


      // Step 2: Transform BPMN to DEXPI XML
      // preprocessBpmnXml ensures xmlns:dexpi is declared and bare <port> elements
      // are converted — needed because saveXML output may vary
      // Step 2: Transform BPMN to DEXPI XML
      // saveXML() output is now reliable — moddle descriptor properly preserves
      // dexpi:element content on round-trip. preprocessBpmnXml normalizes any
      // legacy port wrappers to flat ports.
      const xmlForTransform = preprocessBpmnXml(bpmnXml);

      // Trim whitespace and ensure a .xml suffix so users can paste a bare
      // name in the dialog without remembering the extension. The profile
      // takes the same base name: model.xml → model.profile.xml.
      const rawName = (exportOptions.filename || '').trim() || 'process-model-dexpi.xml';
      const dexpiFilename = /\.xml$/i.test(rawName) ? rawName : `${rawName}.xml`;
      const profileFilename = dexpiFilename.replace(/\.xml$/i, '') + '.profile.xml';

      // Per-call transformer instance instead of the module singleton —
      // isolates this handler's strict-mode validation reads from any
      // concurrent transform() (e.g. a parallel Generate Profile, or a
      // future on-demand Validate-now button) that would otherwise
      // overwrite the shared last*Validation fields between this
      // handler's await and the modal-population code below.
      const t = new BpmnToDexpiTransformer();
      const dexpiXml = await t.transform(xmlForTransform, {
        projectName: exportOptions.projectName,
        projectDescription: exportOptions.projectDescription,
        author: exportOptions.author,
        dexpiVersion,
        // Process.xml and Core.xml of the chosen version. Strict mode needs
        // Core.xml in the registry too so the validator can walk supertype
        // chains across Process → Core. Always pass it so flipping the
        // toggle without a re-import works.
        ...modelSources(dexpiVersion),
        // Per-session DEXPI Profile extensions; empty array if none loaded.
        // Profile classes are recognized as dexpiType targets in both
        // strict and non-strict mode.
        profileXmls: loadedProfiles,
        // Declare each loaded profile as an <Import> by its file name, so
        // the exported document names the profiles it was written against
        // (keep the profile files next to the export).
        profileImports: loadedProfiles.map(p => ({
          prefix: p.name.replace(/\.xml$/i, ''),
          source: p.name,
        })),
        // The export's own profile: generated from the emitted document and
        // downloaded alongside it (same base name, .profile.xml) whenever
        // the model uses anything the DEXPI 2.0 vocabulary plus the loaded
        // profiles do not declare. The document then imports it by that
        // file name, so the two files travel together.
        generateProfile: { prefix: 'Profile', source: profileFilename },
        strict: strictMode,
      });


      // Step 3: Download DEXPI XML — happens unconditionally. Strict-mode
      // findings (if any) surface as a warning afterwards but never block
      // file production: DEXPI 2.0 permissive philosophy says any XSD-valid
      // output is exchangeable, and we don't want strict mode to gate users
      // out of getting a deliverable.
      downloadXml(dexpiFilename, dexpiXml);

      // The profile, when the document imports one (declarations > 0). No
      // second dialog: it is part of the export, not a separate action.
      const generated = t.lastGeneratedProfile;
      const profileNote =
        generated && generated.declarations > 0
          ? ` Profile ${profileFilename} downloaded alongside (${generated.declarations} declaration${
              generated.declarations === 1 ? '' : 's'
            } on ${generated.classCount} class${generated.classCount === 1 ? '' : 'es'}); keep the two files together.${strictMode ? ' Strict checks ran with it loaded.' : ''}`
          : '';
      if (generated && generated.declarations > 0) {
        // Separate task from the document's download: two downloads started
        // in the same tick collapse into one in Chrome and Safari.
        await new Promise(resolve => window.setTimeout(resolve, 400));
        downloadXml(profileFilename, generated.xml);
      }

      // Surface strict-mode validation results across all five post-XSD tiers.
      // Per the DEXPI permissive philosophy the export already succeeded — the
      // dialog informs the user about fidelity gaps so they can take a one-click
      // Generate-Profile action to close them.
      if (strictMode) {
        const tierResults: { tier: string; result: typeof t.lastPropertyNameValidation }[] = [
          { tier: 'property-name + kind',  result: t.lastPropertyNameValidation },
          { tier: 'data-type',             result: t.lastDataTypeValidation },
          { tier: 'reference target-class',result: t.lastReferenceValidation },
          { tier: 'cardinality',           result: t.lastCardinalityValidation },
          { tier: 'class existence',       result: t.lastClassExistenceValidation },
        ];
        // Group identical "ClassName.PropertyName" prefixes per tier so the modal
        // shows a compact list with counts rather than every single occurrence.
        const groupList: { tier: string; key: string; count: number; sample: string }[] = [];
        let total = 0;
        for (const { tier, result } of tierResults) {
          if (!result || result.valid) continue;
          const groups = new Map<string, { count: number; sample: string }>();
          for (const err of result.errors) {
            total++;
            const colon = err.indexOf(':');
            const key = colon >= 0 ? err.slice(0, colon) : err;
            const sample = colon >= 0 ? err.slice(colon + 1).trim() : '';
            const g = groups.get(key);
            if (g) g.count++;
            else groups.set(key, { count: 1, sample });
          }
          for (const [key, { count, sample }] of groups) {
            groupList.push({ tier, key, count, sample });
          }
        }
        if (groupList.length > 0) {
          groupList.sort((a, b) =>
            a.tier === b.tier ? a.key.localeCompare(b.key) : a.tier.localeCompare(b.tier),
          );
          setStrictWarning({ totalCount: total, groups: groupList });
          setValidationMessage(`${dexpiVersionInfo(dexpiVersion).label} XML exported with strict-mode warnings — see dialog.${profileNote}`);
          console.warn('DEXPI strict-mode fidelity findings (all tiers):');
          for (const g of groupList) console.warn(`  [${g.tier}] ✗ ${g.key} ×${g.count}`);
        } else {
          setValidationMessage(`${dexpiVersionInfo(dexpiVersion).label} XML exported successfully!${profileNote}`);
        }
      } else {
        // Non-strict mode: surface transformer logger warnings (unmapped types,
        // fallback-to-ProcessStep, missing supertypes) so the user knows their
        // export carries an advisory before the next strict-mode run flags it.
        // Reads the per-call instance's logger (see comment above on the
        // per-call transformer rationale).
        const warnings = t.logger.warnings;
        if (warnings.length > 0) {
          setValidationMessage(
            `${dexpiVersionInfo(dexpiVersion).label} XML exported with ${warnings.length} transformer warning${warnings.length === 1 ? '' : 's'} — see browser console.${profileNote}`,
          );
          console.warn('DEXPI transformer warnings:');
          for (const w of warnings) console.warn(`  • ${w}`);
        } else {
          setValidationMessage(`${dexpiVersionInfo(dexpiVersion).label} XML exported successfully!${profileNote}`);
        }
      }
    } catch (err) {
      console.error('DEXPI transformation failed:', err);
      setValidationError('DEXPI export failed: ' + (err as Error).message);
    }
  };

  const handleExportSvg = async () => {
    if (!modeler) return;

    try {
      const { svg } = await modeler.saveSVG();

      const blob = new Blob([svg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const rawName = (svgExportFilename || '').trim() || 'process-diagram.svg';
      a.download = /\.svg$/i.test(rawName) ? rawName : `${rawName}.svg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

      setValidationMessage('SVG exported successfully!');
    } catch (err) {
      console.error('SVG export failed:', err);
      setValidationError('SVG export failed: ' + (err as Error).message);
    }
  };

  const handleExportNeo4j = async (config: Neo4jConfig, options: { clearDatabase: boolean }) => {
    if (!modeler) return;

    setNeo4jExporting(true);
    setNeo4jProgress({ current: 0, total: 100, stage: 'Starting...' });

    try {
      // Generate BPMN XML then transform to DEXPI
      const result = await modeler.saveXML({ format: true });
      const bpmnXml = result.xml;
      
      if (!bpmnXml) {
        setValidationError('No BPMN XML to export');
        setNeo4jExporting(false);
        return;
      }

      // Transform to DEXPI XML (per-call instance so a concurrent
      // export / generate doesn't race on the singleton's logger and
      // last*Validation fields).
      const t = new BpmnToDexpiTransformer();
      // coreXml is required so the canonical QualifiedValue emitter can resolve
      // units + enum references from Core.xml; without it units fail closed.
      const dexpiXml = await t.transform(bpmnXml, { dexpiVersion, ...modelSources(dexpiVersion) });

      // Export to Neo4j
      const exportResult = await exportToNeo4j(dexpiXml, config, (current: number, total: number) => {
        setNeo4jProgress({ current, total, stage: 'Executing queries...' });
      }, { clearDatabase: options.clearDatabase });

      if (exportResult.success) {
        setValidationMessage(`✓ ${exportResult.message}`);
        setShowNeo4jModal(false);
      } else {
        setValidationError(`✗ ${exportResult.message}`);
      }
    } catch (err) {
      console.error('Neo4j export failed:', err);
      setValidationError('Neo4j export failed: ' + (err as Error).message);
    } finally {
      setNeo4jExporting(false);
      setNeo4jProgress(null);
    }
  };

  /**
   * DEXPI Profile import — per-session only.
   *
   * Pre-flight: build a registry from Process.xml + Core.xml +
   * already-loaded Profiles + the candidate Profile. Two registry
   * outcomes are surfaced:
   *
   *   - Throw → unresolved supertype, OR divergent supertypes/property
   *     kinds across same-name redeclarations. We catch and surface
   *     the error to the user; the Profile is NOT added to state.
   *
   *   - Non-blocking warnings (registry.mergeWarnings) → additive
   *     same-name merges (the normal extension case). We filter to
   *     warnings naming this file and prepend them to the success
   *     message so unintended collisions stay visible.
   *
   * On success, append to loadedProfiles. Subsequent DEXPI exports
   * include the Profile automatically. Profiles are NOT persisted to
   * localStorage — a page reload clears them and the user must re-import.
   */
  const handleImportProfile = (file: File) => {
    file.text().then(xml => {
      const candidate = { name: file.name, xml };
      let mergeWarnings: ReadonlyArray<string> = [];
      try {
        const reg = DexpiProcessClassRegistry.fromXmlSources([
          ...modelSourceList(dexpiVersion),
          ...loadedProfiles,
          candidate,
        ]);
        // Filter to warnings caused by *this* Profile so users only see
        // collisions introduced by the file they just imported (warnings
        // from prior loads are already known to them).
        mergeWarnings = reg.mergeWarnings.filter(w => w.includes(`"${file.name}"`));
      } catch (err) {
        // Registry already produces clear, actionable messages naming the
        // unresolved supertype — surface verbatim.
        setValidationError(`✗ Profile "${file.name}" rejected: ${(err as Error).message}`);
        return;
      }
      setLoadedProfiles(prev => [...prev, candidate]);
      const writtenFor = detectDexpiVersion(xml);
      const versionNote = writtenFor && writtenFor !== dexpiVersion
        ? ` It imports the ${dexpiVersionInfo(writtenFor).label} models, while ${dexpiVersionInfo(dexpiVersion).label} is chosen for the export.`
        : '';
      if (mergeWarnings.length > 0) {
        // Same-name class redeclarations merge additively but are surfaced
        // here so users notice unintended collisions (e.g. a typo of a
        // standard class name).
        setValidationMessage(
          `✓ Profile "${file.name}" loaded (per-session) — ${mergeWarnings.length} same-name merge${mergeWarnings.length === 1 ? '' : 's'}: ${mergeWarnings.join('; ')}.${versionNote}`
        );
      } else {
        setValidationMessage(`✓ Profile "${file.name}" loaded (per-session).${versionNote}`);
      }
    }).catch(err => {
      setValidationError(`✗ Profile "${file.name}" read failed: ${err.message}`);
    });
  };

  const handleClearProfiles = () => {
    setLoadedProfiles([]);
    setValidationMessage('Profiles cleared.');
  };

  /**
   * Generate a DEXPI Profile from the current model — walks the emitted
   * DEXPI XML + the source BPMN's extension elements, identifies every
   * (class, property) gap not resolved by the currently loaded schemas
   * (Process.xml + Core.xml + already-imported Profiles), and downloads
   * a Profile XML that fills them. Iterates internally until convergence
   * so deeply-nested project extensions are captured in one pass.
   *
   * The download happens unconditionally; output is deterministic so
   * users can commit the file to source control. Generated Profiles are
   * NOT auto-loaded into the current session — the user is expected to
   * re-import via the Import Profile button if they want strict-mode
   * validation to pass against this model in this session. That keeps
   * generation observable / reviewable rather than silent.
   */
  const openGenerateProfileDialog = () => {
    if (!modeler) return;
    setShowProfileExportDialog(true);
  };

  const handleGenerateProfile = async () => {
    if (!modeler) return;
    try {
      const result = await modeler.saveXML({ format: true });
      const bpmnXml = result.xml;
      if (!bpmnXml) {
        setValidationError('No BPMN XML to analyze.');
        return;
      }
      const xmlForTransform = preprocessBpmnXml(bpmnXml);
      // Run a regular (non-strict) transform to obtain the emitted DEXPI XML
      // we'll walk for gaps. Per-call instance so a concurrent DEXPI
      // export doesn't race on the singleton's state. profileXmls is
      // included so the generator only surfaces NEW gaps not already
      // covered by loaded Profiles.
      const t = new BpmnToDexpiTransformer();
      const dexpiXml = await t.transform(xmlForTransform, {
        projectName: 'DEXPI Process Model',
        author: 'bpmn2dexpi',
        dexpiVersion,
        ...modelSources(dexpiVersion),
        profileXmls: loadedProfiles,
      });
      const reg = DexpiProcessClassRegistry.fromXmlSources([
        ...modelSourceList(dexpiVersion),
        ...loadedProfiles,
      ]);
      const generated = generateProfileFromDexpiXml(dexpiXml, reg, { bpmnXml: xmlForTransform });

      const blob = new Blob([generated.xml], { type: 'application/xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const rawName = (profileExportFilename || '').trim() || 'generated-profile.xml';
      a.download = /\.xml$/i.test(rawName) ? rawName : `${rawName}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

      setValidationMessage(
        generated.declarations === 0
          ? '✓ Generated empty Profile (no fidelity gaps found in current model).'
          : `✓ Generated Profile downloaded: ${generated.classCount} class${
              generated.classCount === 1 ? '' : 'es'
            }, ${generated.declarations} declaration${
              generated.declarations === 1 ? '' : 's'
            }, converged in ${generated.iterationsUsed} pass${
              generated.iterationsUsed === 1 ? '' : 'es'
            }. Re-import to apply in this session.`
      );
    } catch (err) {
      setValidationError(`Profile generation failed: ${(err as Error).message}`);
    }
  };

  // Shared BPMN-loading path for the file-picker import and the intro
  // guide's bundled example — identical sequence, only the source of the
  // XML and the success message differ.
  const loadBpmnXml = async (text: string, message = 'BPMN imported successfully!') => {
    if (!modeler) return;
    try {
      const preprocessedText = preprocessBpmnXml(text);
      await modeler.importXML(preprocessedText);
      refreshAllElementsAfterImport(modeler);
      // Save imported diagram immediately
      const { xml } = await modeler.saveXML({ format: true });
      if (xml) safeLocalSetItem(AUTOSAVE_KEY, xml);
      setValidationMessage(message);
      fitView(modeler);
    } catch (err) {
      console.error('Import failed:', err);
      setValidationError('Import failed: ' + (err as Error).message);
    }
  };

  // A file from the picker or dropped on the window. BPMN and DEXPI are told
  // apart by their root element, so there is one way to open either.
  const openDiagramFile = async (file: File) => {
    if (!modeler) return;
    if (sniffDiagram(await file.text()) === 'bpmn') await loadBpmnXml(await file.text());
    else await importDexpiFile(file);
  };

  const handleOpenFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.bpmn,.xml,.dexpi';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void openDiagramFile(file);
    };
    input.click();
  };

  const importDexpiFile = async (file: File) => {
      if (!modeler) return;

      try {
        const dexpiXml = await file.text();
        // DEXPI → BPMN using the importer's own heuristic layout
        // (obstacle-aware routing, port anchoring, collision avoidance).
        // Pass the bundled DEXPI schema so the class registry loads in the
        // browser. Without it registry.size === 0 (the disk loader relies on
        // __dirname, which doesn't exist in the browser), so instrumentation
        // subclasses like MeasuringProcessVariable are not recognized as
        // InstrumentationActivity and the data-object/association
        // reconstruction is silently skipped.
        const importer = new DexpiToBpmnTransformer();
        const fileVersion = detectDexpiVersion(dexpiXml);
        const bpmnXml = await importer.transform(dexpiXml, modelSources(fileVersion ?? dexpiVersion));
        const preprocessedText = preprocessBpmnXml(bpmnXml);
        await modeler.importXML(preprocessedText);
        refreshAllElementsAfterImport(modeler);
        // Save imported diagram immediately
        const { xml } = await modeler.saveXML({ format: true });
        if (xml) safeLocalSetItem(AUTOSAVE_KEY, xml);
        // The editor continues in the version of the file, so its classes and
        // properties are the ones the dropdowns offer and the export writes.
        if (fileVersion) setDexpiVersion(fileVersion);
        setValidationMessage(
          ['DEXPI imported successfully!' + (fileVersion ? ` The file is ${dexpiVersionInfo(fileVersion).label}.` : ''),
            ...importer.lastImportNotices].join(' '),
        );
        // A P&ID beside the process model: say so in a dialog, since a toast
        // line is easy to miss and the P&ID part is not carried into exports.
        if (importer.lastImportCompanion) {
          setPidImport({ kind: 'mixed', detail: importer.lastImportCompanion.detail, fileName: file.name });
        }
        fitView(modeler);
      } catch (err) {
        console.error('DEXPI import failed:', err);
        if (err instanceof DexpiImportError && (err.kind === 'plant' || err.kind === 'proteus')) {
          setPidImport({ kind: err.kind, detail: err.detail, fileName: file.name });
        } else {
          setValidationError('DEXPI import failed: ' + (err as Error).message);
        }
      }
  };

  // A diagram handed over in the link (#bpmn=…, see utils/openFromLink):
  // loaded once the modeler is ready, like a BPMN file import, then the
  // fragment is removed so a reload does not import it again.
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (!modeler || openedFromLink.current) return;
    if (!new URLSearchParams(window.location.hash.replace(/^#/, '')).has(LINK_PARAM)) return;
    openedFromLink.current = true;
    const hash = window.location.hash;
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch { /* history not writable: the fragment stays, the import still runs once */ }
    diagramFromHash(hash).then(async (xml) => {
      if (!xml) return;
      await loadBpmnXml(xml, 'Diagram opened from the link');
    }).catch((err: Error) => {
      setValidationError('Could not open the diagram from the link: ' + err.message);
    });
    // loadBpmnXml is recreated each render; the ref keeps this to one run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeler]);

  const handleLoadExample = async () => {
    await loadBpmnXml(tepExampleBpmn, 'Tennessee Eastman example loaded');
  };

  const handleStartTour = () => {
    setShowIntroGuide(false);
    setShowTour(true);
  };

  const handleNewDiagram = async () => {
    if (!modeler) return;
    setConfirmNew(false);
    await modeler.importXML(preprocessBpmnXml(initialDiagram));
    refreshAllElementsAfterImport(modeler);
    safeLocalRemoveItem(AUTOSAVE_KEY);
    setSelectedElement(null);
    setStartDismissed(true);
    fitView(modeler);
    setValidationMessage('New diagram created');
  };

  const askForNew = () => { if (canvasEmpty) setStartDismissed(false); else setConfirmNew(true); };

  // Ctrl+K / Cmd+K opens the finder from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowFinder((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const closeFinder = useCallback(() => setShowFinder(false), []);

  // Keep a selected shape clear of the panel that opens for it.
  useEffect(() => {
    if (!modeler || !selectedElement) return;
    const frame = window.requestAnimationFrame(() => revealElement(modeler, selectedElement));
    return () => window.cancelAnimationFrame(frame);
  }, [modeler, selectedElement]);

  // The heading of the inspector follows renames and class changes.
  const [, setModelRevision] = useState(0);
  useEffect(() => {
    if (!modeler) return;
    const eventBus = modeler.get('eventBus') as any;
    const bump = () => setModelRevision((n) => n + 1);
    eventBus.on('commandStack.changed', bump);
    return () => eventBus.off('commandStack.changed', bump);
  }, [modeler]);

  // Good news leaves by itself, after time to read it; errors stay.
  useEffect(() => {
    if (!validationMessage || validationTone === 'error') return;
    const timer = window.setTimeout(() => setValidationMessageText(''), Math.max(6000, validationMessage.length * 70));
    return () => window.clearTimeout(timer);
  }, [validationMessage, validationTone]);

  const latest = {
    new: askForNew, open: handleOpenFile, example: handleLoadExample, export: openExportDexpiDialog,
    validate: handleValidateNow, profile: () => profileFileInputRef.current?.click(), generate: openGenerateProfileDialog,
    guide: () => setShowIntroGuide(true), tour: handleStartTour,
  };
  const latestRef = useRef(latest);
  useEffect(() => { latestRef.current = latest; });
  const commands = useMemo<FinderCommand[]>(() => [
    { label: 'Export', icon: 'export', run: () => latestRef.current.export() },
    { label: 'Validate now', icon: 'check', run: () => latestRef.current.validate() },
    { label: 'Open file', icon: 'open', run: () => latestRef.current.open() },
    { label: 'New diagram', icon: 'blank', run: () => latestRef.current.new() },
    { label: 'Open the example', icon: 'example', run: () => latestRef.current.example() },
    { label: 'Show or hide ports', icon: 'ports', run: () => setShowPorts((v) => !v) },
    { label: 'Material library', icon: 'materials', run: () => setShowMaterialLibrary((v) => !v) },
    { label: 'Import Profile', icon: 'profile', run: () => latestRef.current.profile() },
    { label: 'Generate Profile', icon: 'profile', run: () => latestRef.current.generate() },
    { label: 'Let the streams flow', icon: 'play', run: () => setFlowing((v) => !v) },
    { label: 'Guide', icon: 'help', run: () => latestRef.current.guide() },
    { label: 'Take the tour', icon: 'tour', run: () => latestRef.current.tour() },
  ], []);

  const version = {
    versions: DEXPI_VERSIONS,
    value: dexpiVersion,
    onChange: (id: string) => { if (isDexpiVersion(id)) setDexpiVersion(id); },
  };
  const showStart = canvasEmpty && !startDismissed && !showTour;

  const runExport = () => {
    const format = exportFormat;
    setExportFormat(null);
    if (format === 'dexpi') void handleExportDexpi();
    else if (format === 'bpmn') void handleExportBpmn();
    else if (format === 'svg') void handleExportSvg();
  };

  // What every property list is read from.
  const model = { loadedProfiles, dexpiVersion };

  const inspector = () => {
    if (selectedMaterialItem) {
      return (
        <Inspector
          kind={`Material ${selectedMaterialItem.type}`}
          name={selectedMaterialItem.data.label || selectedMaterialItem.data.identifier || ''}
          onClose={() => setSelectedMaterialItem(null)}
        >
          <MaterialEditorPanel item={selectedMaterialItem} modeler={modeler} onClose={() => setSelectedMaterialItem(null)} {...model} />
        </Inspector>
      );
    }
    if (!selectedElement) return null;
    const info = describeElement(selectedElement);
    const type = selectedElement.type;
    const isData = type === 'bpmn:DataObjectReference' || type === 'bpmn:DataObject';
    const isStream = ['bpmn:SequenceFlow', 'bpmn:Association', 'bpmn:DataOutputAssociation', 'bpmn:DataInputAssociation'].includes(type);
    return (
      <Inspector kind={info.kind} name={info.name} figure={info.figure} onClose={closeInspector}>
        {isData ? <DataObjectPropertiesPanel element={selectedElement} modeler={modeler} {...model} />
          : isStream ? <StreamPropertiesPanel element={selectedElement} modeler={modeler} {...model} />
            : <DexpiPropertiesPanel element={selectedElement} modeler={modeler} {...model} />}
      </Inspector>
    );
  };

  return (
    <div
      className={`app${flowing ? ' is-flowing' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setFileOver(true);
      }}
      onDragLeave={(e) => { if (!e.relatedTarget) setFileOver(false); }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setFileOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void openDiagramFile(file);
      }}
    >
      <div
        className="canvas-container"
        ref={containerRef}
        onClick={() => {
          // Close material editor panel when clicking on canvas
          if (selectedMaterialItem) {
            setSelectedMaterialItem(null);
          }
        }}
      />

      <TopBar
        onHome={handleHomeReset}
        onNew={askForNew}
        onOpenFile={handleOpenFile}
        onOpenExample={handleLoadExample}
        onImportProfile={() => profileFileInputRef.current?.click()}
        onGenerateProfile={openGenerateProfileDialog}
        onClearProfiles={handleClearProfiles}
        loadedProfiles={loadedProfiles}
        strictMode={strictMode}
        onStrictModeChange={setStrictMode}
        onValidate={handleValidateNow}
        onSearch={() => setShowFinder(true)}
        showPorts={showPorts}
        onTogglePorts={() => setShowPorts(!showPorts)}
        showMaterials={showMaterialLibrary}
        onToggleMaterials={() => setShowMaterialLibrary(!showMaterialLibrary)}
        theme={theme}
        onThemeChange={setTheme}
        onGuide={() => setShowIntroGuide(true)}
        onTour={handleStartTour}
        onCite={() => setShowCiteDialog(true)}
        onExport={openExportDexpiDialog}
        version={version}
        links={[
          { label: 'GitHub', href: REPO_URL },
          { label: 'Paper', href: PAPER_URL },
          { label: 'Report an issue', href: ISSUE_URL },
        ]}
        appVersion={appVersion}
      />
      <input
        ref={profileFileInputRef}
        type="file"
        accept=".xml"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportProfile(f);
          // Reset value so re-importing the same file re-fires onChange.
          e.target.value = '';
        }}
      />

      {showStart && (
        <StartPanel
          onStartTour={handleStartTour}
          onLoadExample={handleLoadExample}
          onOpenFile={handleOpenFile}
          onBlank={() => setStartDismissed(true)}
        />
      )}
      {canvasEmpty && startDismissed && !showTour && (
        <p className="empty-hint">Drag a source from the left to begin.</p>
      )}

      {showMaterialLibrary && (
        <aside className="library" aria-label="Material library">
          <button className="icon-btn library-close" onClick={() => setShowMaterialLibrary(false)} aria-label="Close" title="Close"><Icon name="close" /></button>
          <MaterialLibraryPanel
            modeler={modeler}
            initialTab={materialLibraryTab}
            onSelectItem={setSelectedMaterialItem}
            selectedItemId={selectedMaterialItem?.data.uid}
            {...model}
          />
        </aside>
      )}

      {inspector()}

      <ViewBar modeler={modeler} flowing={flowing} onToggleFlowing={() => setFlowing(!flowing)} />

      {fileOver && <div className="drop-target">Drop a BPMN or DEXPI file to open it</div>}

      {validationMessage && (
        <div className={`toast${validationTone === 'error' ? ' toast-error' : ''}`} role={validationTone === 'error' ? 'alert' : 'status'}>
          <span>{validationMessage}</span>
          <button onClick={() => setValidationMessage('')} className="icon-btn" aria-label="Close"><Icon name="close" /></button>
        </div>
      )}

      {showFinder && <Finder modeler={modeler} commands={commands} onClose={closeFinder} />}

      {exportFormat && (
        <ExportDialog
          format={exportFormat}
          onFormatChange={setExportFormat}
          dexpi={exportOptions}
          onDexpiChange={(patch) => setExportOptions({ ...exportOptions, ...patch })}
          bpmnFilename={bpmnExportFilename}
          onBpmnFilenameChange={setBpmnExportFilename}
          svgFilename={svgExportFilename}
          onSvgFilenameChange={setSvgExportFilename}
          version={version}
          onNeo4j={() => { setExportFormat(null); setShowNeo4jModal(true); }}
          onExport={runExport}
          onClose={() => setExportFormat(null)}
        />
      )}

      {confirmNew && (
        <Dialog
          title="Start a new diagram?"
          titleId="new-dialog-title"
          onClose={() => setConfirmNew(false)}
          width={420}
          footer={<>
            <button className="btn" onClick={() => setConfirmNew(false)}>Keep this one</button>
            <button className="btn btn-primary" onClick={handleNewDiagram}>Start new</button>
          </>}
        >
          <p>The diagram on the canvas will be gone. Export it as BPMN first if you still need it.</p>
        </Dialog>
      )}

      {pidImport && (
        <PidImportDialog
          kind={pidImport.kind}
          detail={pidImport.detail}
          fileName={pidImport.fileName}
          onClose={() => setPidImport(null)}
        />
      )}

      {strictWarning && (
        <FindingsDialog
          findings={strictWarning}
          onClose={() => setStrictWarning(null)}
          onGenerateProfile={() => { setStrictWarning(null); openGenerateProfileDialog(); }}
        />
      )}

      <Neo4jExportModal
        isOpen={showNeo4jModal}
        onClose={() => setShowNeo4jModal(false)}
        onExport={handleExportNeo4j}
        isExporting={neo4jExporting}
        progress={neo4jProgress}
      />

      {showIntroGuide && <IntroGuide onClose={() => setShowIntroGuide(false)} onStartTour={handleStartTour} />}

      <GuidedTour
        active={showTour}
        modeler={modeler}
        onExit={() => setShowTour(false)}
      />

      <CiteDialog open={showCiteDialog} onClose={() => setShowCiteDialog(false)} />

      {showProfileExportDialog && (
        <Dialog
          title="Generate a Profile"
          titleId="profile-export-dialog-title"
          onClose={() => setShowProfileExportDialog(false)}
          width={460}
          footer={<>
            <button className="btn" onClick={() => setShowProfileExportDialog(false)}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={() => { setShowProfileExportDialog(false); handleGenerateProfile(); }}
              data-tour="profile-generate-confirm"
            >
              Generate
            </button>
          </>}
        >
          <p>Writes an XML file that declares every class and property this model uses beyond DEXPI. Import it to use it here.</p>
          <label className="field">
            <span>File name</span>
            <input
              type="text"
              value={profileExportFilename}
              onChange={(e) => setProfileExportFilename(e.target.value)}
              placeholder="generated-profile.xml"
            />
          </label>
        </Dialog>
      )}
    </div>
  );
}

export default App;
