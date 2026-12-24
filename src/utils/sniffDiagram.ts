/**
 * Tells a BPMN diagram from a DEXPI document, so one "Open file" command can
 * take both. BPMN 2.0 files have a `definitions` root, with any prefix or
 * none; everything else goes to the DEXPI importer, which explains by itself
 * why a file is not something it can read.
 */
export function sniffDiagram(xml: string): 'bpmn' | 'dexpi' {
  const body = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '');
  const root = /<([A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)/.exec(body);
  return root?.[2] === 'definitions' ? 'bpmn' : 'dexpi';
}
