/**
 * Shown when "Import DEXPI XML" is given a P&ID instead of a DEXPI Process
 * document: a DEXPI 2.0 Plant model, or a Proteus XML file (DEXPI 1.x) —
 * and, as 'mixed', when a document carries a P&ID beside the Process model
 * that was just imported (a DEXPI document may hold both, one per
 * EngineeringModel).
 *
 * Both are valid DEXPI, just a different part of the standard than this
 * tool draws, so the message explains the difference in plain words and
 * points at what the file needs instead. No third-party product is named —
 * the docs cite the standard, not tools.
 */

import { Dialog } from '../ui/Dialog';

interface PidImportDialogProps {
  kind: 'plant' | 'proteus' | 'mixed';
  /** Short factual observation the detection rests on (root element, imported model, object type). */
  detail: string;
  fileName?: string;
  onClose: () => void;
}

export function PidImportDialog({ kind, detail, fileName, onClose }: PidImportDialogProps) {
  const detected = kind === 'plant'
    ? 'a DEXPI 2.0 Plant model'
    : 'a Proteus XML P&ID, the DEXPI 1.x format';
  const mixed = kind === 'mixed';

  return (
    <Dialog
      title={mixed ? 'Only the process model was imported' : 'This is a P&ID, not a DEXPI Process file'}
      titleId="pid-import-dialog-title"
      onClose={onClose}
      footer={<button onClick={onClose} className="btn btn-primary" autoFocus>OK</button>}
    >
        <p>
          This app models block flow and process flow diagrams (BFD/PFD) and
          exchanges them as DEXPI Process files, which describe process steps,
          streams, ports and materials.
        </p>

        {mixed ? (
          <p>
            The file you chose{fileName ? <> (<code>{fileName}</code>)</> : null} holds
            both a DEXPI Process model and a P&amp;ID (a DEXPI Plant model). The
            process model is now on the canvas and can be edited. The P&amp;ID part
            is not shown, and an export from this diagram contains the process
            model only — keep the original file if you need the P&amp;ID.
          </p>
        ) : (
          <p>
            A P&amp;ID — a DEXPI Plant model, or the older Proteus XML — describes
            equipment, piping and instrumentation at the engineering-detail level,
            which this tool does not draw. The file you chose
            {fileName ? <> (<code>{fileName}</code>)</> : null} was detected as{' '}
            {detected}. Open it in a P&amp;ID viewer instead; to edit a process
            here, import a DEXPI Process document or start a new diagram.
          </p>
        )}

        <div style={{ fontSize: '0.8em', color: 'var(--ink-2)' }}>
          Detected from: {detail}.
        </div>
    </Dialog>
  );
}
