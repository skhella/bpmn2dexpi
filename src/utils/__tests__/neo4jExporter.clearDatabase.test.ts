import { afterEach, describe, it, expect, vi } from 'vitest';
import { exportToNeo4j } from '../neo4jExporter';

const DEXPI = `<Model xmlns="http://sandbox.dexpi.org/xml"><Object type="Core/EngineeringModel">
  <Components property="ConceptualModel"><Object id="pm" type="Process/ProcessModel">
    <Components property="ProcessSteps"><Object id="a" type="Process/Process.ReactingChemicals"/></Components>
  </Object></Components></Object></Model>`;

describe('exportToNeo4j: clearing the database', () => {
  afterEach(() => vi.unstubAllGlobals());

  const statementsSent = async (options?: { clearDatabase: boolean }) => {
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(...JSON.parse(init.body).statements.map((s: { statement: string }) => s.statement));
      return { ok: true, json: async () => ({ errors: [] }) };
    });
    const config = { uri: 'http://localhost:7474', username: 'u', password: 'p', database: 'neo4j' };
    const result = await exportToNeo4j(DEXPI, config, undefined, options);
    expect(result.success).toBe(true);
    return sent;
  };

  it('deletes nothing when the box is not ticked', async () => {
    const sent = await statementsSent({ clearDatabase: false });
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(s => /DELETE/i.test(s))).toEqual([]);
  });

  it('clears first when the box is ticked', async () => {
    const sent = await statementsSent({ clearDatabase: true });
    expect(sent[0]).toBe('MATCH (n) DETACH DELETE n');
  });
});
