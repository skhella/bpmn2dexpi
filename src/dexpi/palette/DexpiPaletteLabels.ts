/**
 * Writes the DEXPI name under the palette entries that create elements, so
 * the palette reads as the vocabulary of the model rather than as BPMN shapes.
 * Runs last, over whatever entries the other providers left in the palette.
 */
const LABELS: Record<string, string> = {
  'create.start-event': 'Source',
  'create.end-event': 'Sink',
  'create.task': 'Step',
  'create.subprocess-expanded': 'Open step',
  'create.subprocess-collapsed': 'Nested step',
  'create.data-object': 'Data',
  'create.participant-expanded': 'Pool',
};

const VERY_LOW_PRIORITY = 250;

type Entries = Record<string, Record<string, unknown>>;

export default class DexpiPaletteLabels {
  static $inject = ['palette'];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(palette: any) {
    palette.registerProvider(VERY_LOW_PRIORITY, {
      getPaletteEntries: () => (entries: Entries) => {
        const out: Entries = { ...entries };
        for (const [id, label] of Object.entries(LABELS)) {
          if (!out[id]) continue;
          out[id] = {
            ...out[id],
            html: `<div class="entry has-label" draggable="true"><span class="entry-label">${label}</span></div>`,
          };
        }
        return out;
      },
    });
  }
}
