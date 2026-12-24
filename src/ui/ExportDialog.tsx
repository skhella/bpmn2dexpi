/** One export dialog: pick the format, then the few things that format asks. */
import type { ReactNode } from 'react';
import { Dialog } from './Dialog';
import { VersionSelect, type VersionSelectProps } from './VersionSelect';

export type ExportFormat = 'dexpi' | 'bpmn' | 'svg';

export interface DexpiFields {
  filename: string;
  projectName: string;
  projectDescription: string;
  author: string;
}

interface ExportDialogProps {
  format: ExportFormat;
  onFormatChange: (format: ExportFormat) => void;
  dexpi: DexpiFields;
  onDexpiChange: (patch: Partial<DexpiFields>) => void;
  bpmnFilename: string;
  onBpmnFilenameChange: (name: string) => void;
  svgFilename: string;
  onSvgFilenameChange: (name: string) => void;
  version: VersionSelectProps;
  onNeo4j: () => void;
  onExport: () => void;
  onClose: () => void;
}

const FORMATS: { id: ExportFormat; name: string; note: string }[] = [
  { id: 'dexpi', name: 'DEXPI XML', note: 'To exchange the process model. A Profile comes with it when the model needs one.' },
  { id: 'bpmn', name: 'BPMN', note: 'To keep editing later. Nothing is lost.' },
  { id: 'svg', name: 'SVG', note: 'A picture for papers and slides, in the standard colours.' },
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function ExportDialog(p: ExportDialogProps) {
  const text = (value: string, onChange: (v: string) => void, placeholder?: string) => (
    <input type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  );
  return (
    <Dialog
      title="Export"
      titleId="export-dialog-title"
      onClose={p.onClose}
      width={640}
      footer={<>
        <button className="btn" onClick={p.onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={p.onExport}>Export {FORMATS.find((f) => f.id === p.format)?.name}</button>
      </>}
    >
      <div className="export">
        <div className="formats" role="radiogroup" aria-label="Format">
          {FORMATS.map((f) => (
            <button key={f.id} role="radio" aria-checked={f.id === p.format} className="format" onClick={() => p.onFormatChange(f.id)}>
              {f.name}
            </button>
          ))}
          <button className="format" onClick={p.onNeo4j}>Neo4j…</button>
        </div>
        <div className="export-fields">
          <p>{FORMATS.find((f) => f.id === p.format)?.note}</p>
          {p.format === 'dexpi' && <>
            <Field label="Version"><VersionSelect {...p.version} /></Field>
            <Field label="File name">{text(p.dexpi.filename, (filename) => p.onDexpiChange({ filename }), 'process-model-dexpi.xml')}</Field>
            <Field label="Project">{text(p.dexpi.projectName, (projectName) => p.onDexpiChange({ projectName }))}</Field>
            <Field label="Description">{text(p.dexpi.projectDescription, (projectDescription) => p.onDexpiChange({ projectDescription }))}</Field>
            <Field label="Author">{text(p.dexpi.author, (author) => p.onDexpiChange({ author }))}</Field>
          </>}
          {p.format === 'bpmn' && <Field label="File name">{text(p.bpmnFilename, p.onBpmnFilenameChange, 'process-model.bpmn')}</Field>}
          {p.format === 'svg' && <Field label="File name">{text(p.svgFilename, p.onSvgFilenameChange, 'process-diagram.svg')}</Field>}
        </div>
      </div>
    </Dialog>
  );
}
