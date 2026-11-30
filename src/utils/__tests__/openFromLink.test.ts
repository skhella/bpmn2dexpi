import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { diagramFromHash, diagramToPayload, LINK_PARAM } from '../openFromLink';

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D"><bpmn:process id="P" name="Feed → Reactor (Ø 2 m, 80 °C)"/></bpmn:definitions>';

// What a tool outside the browser (e.g. a Python script) writes: raw DEFLATE, base64url, no padding.
const fromPython = (xml: string) =>
  deflateRawSync(Buffer.from(xml, 'utf-8'), { level: 9 }).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('openFromLink', () => {
  it('reads back what it writes, non-ASCII text included', async () => {
    const payload = await diagramToPayload(XML);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await diagramFromHash(`#${LINK_PARAM}=${payload}`)).toBe(XML);
  });

  it('reads a payload written outside the browser (zlib raw deflate)', async () => {
    expect(await diagramFromHash('#bpmn=' + fromPython(XML))).toBe(XML);
  });

  it('finds the diagram beside other fragment parameters', async () => {
    expect(await diagramFromHash('#x=1&bpmn=' + fromPython(XML) + '&y=2')).toBe(XML);
  });

  it('returns null when the link carries no diagram', async () => {
    expect(await diagramFromHash('')).toBeNull();
    expect(await diagramFromHash('#view=2')).toBeNull();
  });

  it('refuses a payload that is not a compressed diagram', async () => {
    await expect(diagramFromHash('#bpmn=not-a-diagram')).rejects.toThrow(/readable diagram/);
    await expect(diagramFromHash('#bpmn=' + fromPython('<html></html>'))).rejects.toThrow(/no BPMN definitions/);
  });
});
