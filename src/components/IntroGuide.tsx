/**
 * The way in: what the tool does, as a picture, and three ways to start.
 * Shown on the empty canvas (StartPanel) and, with the full BPMN → DEXPI
 * mapping, as the Guide dialog from the Help menu.
 */
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/icons';

const MAPPING: [string, string][] = [
  ['Start event', 'Source'],
  ['End event', 'Sink'],
  ['Task', 'ProcessStep, or an InstrumentationActivity'],
  ['Subprocess', 'ProcessStep with SubProcessSteps'],
  ['Sequence flow', 'Stream (material, energy or information)'],
  ['Ports on an element', 'MaterialPort, energy ports, InformationPort'],
  ['Data object', 'Material library, or a measured process variable'],
  ['Pool', 'ProcessModel'],
];

/**
 * The mapping as a picture: feed → step → product on the main line, an
 * instrument above the step with its variable carrier. Colours come from the
 * theme, through the classes.
 */
function MappingStrip() {
  return (
    <svg className="mapping" viewBox="0 0 560 190" role="img" aria-label="BPMN elements and the DEXPI Process concepts they become">
      <path className="m-stream" d="M77,140 L230,140" />
      <path className="m-stream" d="M328,140 L481,140" />
      <path className="m-head" d="M222,134.500 L232,140 L222,145.500 z" />
      <path className="m-head" d="M473,134.500 L483,140 L473,145.500 z" />
      <circle className="m-source" cx="60" cy="140" r="17" />
      <circle className="m-sink" cx="500" cy="140" r="17" />
      <rect className="m-step" x="232" y="116" width="96" height="48" rx="8" />
      <rect className="m-instrument" x="236" y="14" width="88" height="40" rx="8" />
      <path className="m-link" d="M280,54 L280,70 M280,100 L280,114" />
      <path className="m-data" d="M268,70 h18 l8,8 v22 h-26 z M286,70 v8 h8" />
      <circle className="m-port" cx="232" cy="140" r="4" />
      <circle className="m-port" cx="328" cy="140" r="4" />
      <text className="m-on-step" x="280" y="145">Reactor</text>
      <text className="m-on-instrument" x="280" y="38">TI 101</text>
      <text x="152" y="128">Stream</text>
      <text x="403" y="128">Stream</text>
      <text className="m-dexpi" x="60" y="180">Source</text>
      <text className="m-dexpi" x="280" y="184">ProcessStep</text>
      <text className="m-dexpi" x="500" y="180">Sink</text>
      <text className="m-dexpi m-start" x="334" y="38">MeasuringProcessVariable</text>
      <text className="m-dexpi m-start" x="306" y="90">Process variable</text>
    </svg>
  );
}

interface StartPanelProps {
  onStartTour: () => void;
  onLoadExample: () => void;
  onOpenFile: () => void;
  onBlank: () => void;
}

export function StartPanel({ onStartTour, onLoadExample, onOpenFile, onBlank }: StartPanelProps) {
  return (
    <section className="start" aria-labelledby="start-title">
      <h1 id="start-title">Draw a process. Get DEXPI.</h1>
      <p>Block flow and process flow diagrams, exchanged as DEXPI Process XML. Nothing leaves your browser.</p>
      <MappingStrip />
      <div className="start-ways">
        <button onClick={onStartTour}><Icon name="tour" size={24} />Take the tour</button>
        <button onClick={onLoadExample}><Icon name="example" size={24} />See an example</button>
        <button onClick={onOpenFile}><Icon name="open" size={24} />Open a file</button>
        <button onClick={onBlank}><Icon name="blank" size={24} />Blank canvas</button>
      </div>
    </section>
  );
}

interface IntroGuideProps {
  onClose: () => void;
  onStartTour: () => void;
}

export function IntroGuide({ onClose, onStartTour }: IntroGuideProps) {
  return (
    <Dialog
      title="What each shape becomes"
      titleId="intro-guide-title"
      onClose={onClose}
      width={620}
      footer={<>
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn btn-primary" onClick={onStartTour}>Take the tour</button>
      </>}
    >
      <MappingStrip />
      <table className="mapping-table">
        <thead><tr><th>You draw</th><th>DEXPI gets</th></tr></thead>
        <tbody>
          {MAPPING.map(([bpmn, dexpi]) => <tr key={bpmn}><td>{bpmn}</td><td>{dexpi}</td></tr>)}
        </tbody>
      </table>
    </Dialog>
  );
}
