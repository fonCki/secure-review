import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runEslint, SKIP_ESLINT_ENV } from '../src/sast/eslint.js';
import { runNpmAudit } from '../src/sast/npm-audit.js';
import { runSemgrep } from '../src/sast/semgrep.js';
import { runAllSast, SAST_DISABLED_REASON } from '../src/sast/index.js';
import { sastToolsLabel } from '../src/sast/label.js';

const made: string[] = [];
function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  delete process.env[SKIP_ESLINT_ENV];
});

describe('runNpmAudit', () => {
  it('reports "could not audit" instead of a clean result when there is no lockfile', async () => {
    const dir = tmp('sr-audit-nolock-');
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'x', version: '1.0.0', dependencies: { lodash: '4.17.4' } }),
    );
    const result = await runNpmAudit(dir);
    expect(result.available).toBe(false);
    expect(result.findings).toEqual([]);
    expect(result.error).toMatch(/lockfile/);
  }, 60_000);

  it('fails cleanly on a path that does not exist', async () => {
    const result = await runNpmAudit(join(tmpdir(), 'sr-does-not-exist-xyz'));
    expect(result.available).toBe(false);
    expect(result.error).toBeDefined();
  });
});

describe('runSemgrep', () => {
  it('says "not installed" when the binary is missing', async () => {
    const savedPath = process.env.PATH;
    process.env.PATH = tmp('sr-empty-path-');
    try {
      const result = await runSemgrep('.');
      expect(result.available).toBe(false);
      expect(result.error).toMatch(/not installed/);
    } finally {
      process.env.PATH = savedPath;
    }
  });
});

describe('runEslint', () => {
  it(`is skipped when ${SKIP_ESLINT_ENV} is set, even with a config present`, async () => {
    const dir = tmp('sr-eslint-skip-');
    // If this config were loaded the test would fail loudly.
    writeFileSync(join(dir, 'eslint.config.mjs'), 'throw new Error("config must not be executed");\n');
    process.env[SKIP_ESLINT_ENV] = '1';
    const result = await runEslint(dir);
    expect(result.available).toBe(false);
    expect(result.error).toContain(SKIP_ESLINT_ENV);
  });

  it('runs ESLint from the directory that holds the config, whatever the caller directory is', async () => {
    // A stand-in `eslint` that reports the directory it was started in.
    const project = tmp('sr-eslint-cwd-');
    const src = join(project, 'src');
    mkdirSync(src);
    mkdirSync(join(project, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(join(project, 'package.json'), '{"name":"p","version":"1.0.0"}');
    writeFileSync(join(project, 'eslint.config.mjs'), 'export default [];\n');
    writeFileSync(join(src, 'a.js'), 'x\n');
    const bin = join(project, 'node_modules', '.bin', 'eslint');
    writeFileSync(
      bin,
      `#!/usr/bin/env node
const target = process.argv[process.argv.length - 1];
process.stdout.write(JSON.stringify([{ filePath: target + '/a.js', messages: [
  { ruleId: 'cwd', severity: 2, message: process.cwd(), line: 1 },
] }]));
`,
    );
    chmodSync(bin, 0o755);

    expect(realpathSync(process.cwd())).not.toBe(realpathSync(project));
    const result = await runEslint(src);

    expect(result.error).toBeUndefined();
    expect(result.available).toBe(true);
    expect(result.findings).toHaveLength(1);
    expect(realpathSync(result.findings[0]!.description)).toBe(realpathSync(project));
    expect(result.findings[0]!.file).toBe(join(src, 'a.js'));
  }, 60_000);
});

describe('runAllSast', () => {
  it('marks tools left out of the config as disabled, not as missing', async () => {
    const summary = await runAllSast('.', { enabled: true, tools: [], inject_into_reviewer_context: true });
    for (const tool of [summary.semgrep, summary.eslint, summary.npmAudit]) {
      expect(tool).toEqual({ ran: false, count: 0, error: SAST_DISABLED_REASON });
    }
  });

  it('marks everything disabled when sast.enabled is false', async () => {
    const summary = await runAllSast('.', {
      enabled: false,
      tools: ['semgrep', 'eslint', 'npm_audit'],
      inject_into_reviewer_context: true,
    });
    expect(summary.semgrep.error).toBe(SAST_DISABLED_REASON);
    expect(summary.findings).toEqual([]);
  });
});

describe('sastToolsLabel', () => {
  it('names only the configured tools', () => {
    expect(sastToolsLabel({ enabled: true, tools: ['semgrep', 'npm_audit'], inject_into_reviewer_context: true })).toBe(
      'semgrep + npm-audit',
    );
    expect(sastToolsLabel({ enabled: false, tools: ['semgrep'], inject_into_reviewer_context: true })).toBe('disabled');
  });
});
