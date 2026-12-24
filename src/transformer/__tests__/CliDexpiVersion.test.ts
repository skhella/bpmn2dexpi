/**
 * cli.js --dexpi-version chooses the version of the export, and --validate
 * takes the version from the document it is given. Runs the real CLI.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const REPO_ROOT = join(__dirname, '../../..');
const BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:dexpi="http://dexpi.org/schema/bpmn-extension"
                  id="defs_1" targetNamespace="https://example.org/test">
  <bpmn:process id="proc_1"><bpmn:task id="task_1" name="Feed"><bpmn:extensionElements>
    <dexpi:element dexpiType="SupplyingMaterial" identifier="F-1" uid="f1"/>
  </bpmn:extensionElements></bpmn:task></bpmn:process>
</bpmn:definitions>`;

function runCli(args: string[]): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'cli.js', ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    let stderr = '';
    child.stderr.on('data', d => { stderr += d; });
    child.stdout.resume();
    child.on('error', reject);
    child.on('close', code => resolve({ code, stderr }));
  });
}

const CLI_TIMEOUT = 90_000;

describe('cli: DEXPI version', () => {
  let dir: string;
  let input: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'bpmn2dexpi-cli-version-'));
    input = join(dir, 'in.bpmn');
    writeFileSync(input, BPMN);
  });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

  it('exports the version asked for, and validates against the version of the document', async () => {
    const out = join(dir, 'v201.xml');
    const exported = await runCli(['--strict', '--dexpi-version', '2.0.1', input, out]);
    expect(exported.code, exported.stderr).toBe(0);
    const doc = readFileSync(out, 'utf-8');
    expect(doc).toContain('https://data.dexpi.org/models/2.0.1/Process.xml');
    expect(doc).toContain('Process/Process.SupplyingMaterial');

    // SupplyingMaterial does not exist in 2.0, so this only passes when the
    // 2.0.1 models are the ones the check runs against.
    const checked = await runCli(['--validate', out]);
    expect(checked.stderr).toContain('Checked against the DEXPI 2.0.1 models');
    expect(checked.stderr).toContain('class existence: no findings');

    const later = join(dir, 'later.xml');
    writeFileSync(later, doc.replaceAll('models/2.0.1/', 'models/2.0.9/'));
    expect((await runCli(['--validate', later])).stderr)
      .toContain('imports the DEXPI 2.0.9 models, which are not bundled — checked against DEXPI 2.0.1');
  }, CLI_TIMEOUT);

  it('exports 2.0 by default and refuses an unknown version', async () => {
    const out = join(dir, 'v20.xml');
    const exported = await runCli([input, out]);
    expect(exported.code, exported.stderr).toBe(0);
    expect(readFileSync(out, 'utf-8')).toContain('https://data.dexpi.org/models/2.0.0/Process.xml');
    expect(exported.stderr).toContain('SupplyingMaterial only exists from DEXPI 2.0.1 on');

    for (const args of [['--dexpi-version', '3.0', input], ['--dexpi-version']]) {
      const refused = await runCli(args);
      expect(refused.code).toBe(1);
      expect(refused.stderr).toContain('--dexpi-version requires one of: 2.0, 2.0.1');
    }
  }, CLI_TIMEOUT);
});
