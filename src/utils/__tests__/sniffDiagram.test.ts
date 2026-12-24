import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sniffDiagram } from '../sniffDiagram';

describe('sniffDiagram', () => {
  it('recognises BPMN with any prefix or none', () => {
    expect(sniffDiagram('<?xml version="1.0"?>\n<bpmn:definitions xmlns:bpmn="x"/>')).toBe('bpmn');
    expect(sniffDiagram('<definitions/>')).toBe('bpmn');
    expect(sniffDiagram(readFileSync('examples/Tennessee_Eastman_Process.bpmn', 'utf8'))).toBe('bpmn');
  });

  it('looks at the root element only, not at comments or children', () => {
    expect(sniffDiagram('<!-- <definitions/> --><Model name="P"><definitions/></Model>')).toBe('dexpi');
  });

  it('leaves everything else to the DEXPI importer', () => {
    expect(sniffDiagram('<Model name="process-model"/>')).toBe('dexpi');
    expect(sniffDiagram('not xml')).toBe('dexpi');
  });
});
