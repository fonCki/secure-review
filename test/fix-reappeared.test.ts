import { describe, expect, it, vi } from 'vitest';
import type { CompleteInput, CompleteOutput, ModelAdapter } from '../src/adapters/types.js';
import type { SecureReviewConfig } from '../src/config/schema.js';
import type { Finding } from '../src/findings/schema.js';

/** Scripted answers per model, consumed in call order. */
const script: Record<string, string[]> = {};

vi.mock('../src/adapters/factory.js', () => ({
  getAdapter: vi.fn((spec: { model: string }): ModelAdapter => ({
    provider: 'openai',
    mode: 'api',
    model: spec.model,
    async complete(_input: CompleteInput): Promise<CompleteOutput> {
      const text = script[spec.model]?.shift();
      if (text === undefined) throw new Error(`no scripted answer left for ${spec.model}`);
      return { text, usage: { inputTokens: 1, outputTokens: 1, costUSD: 0 }, durationMs: 1 };
    },
  })),
}));

vi.mock('../src/config/load.js', () => ({
  loadSkill: vi.fn(async () => '# Skill'),
  resolveSkillPath: vi.fn((skill: string) => skill),
  resolveSkillFile: vi.fn((skill: string) => skill),
}));

vi.mock('../src/sast/index.js', () => ({
  runAllSast: vi.fn(async () => ({
    findings: [],
    semgrep: { ran: false, count: 0 },
    eslint: { ran: false, count: 0 },
    npmAudit: { ran: false, count: 0 },
  })),
}));

vi.mock('../src/util/files.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/util/files.js')>();
  return {
    ...actual,
    readSourceTree: vi.fn(async () => [
      { path: '/repo/app.ts', relPath: 'app.ts', content: 'export const x = 1;', lines: 1 },
    ]),
  };
});

const { runFixMode, splitIntroduced } = await import('../src/modes/fix.js');
const { findingFingerprint } = await import('../src/findings/identity.js');

const EVAL = { severity: 'CRITICAL', cwe: 'CWE-95', file: 'app.ts', line_start: 5, line_end: 5, title: 'eval', description: 'd' };
const CMD = { severity: 'CRITICAL', cwe: 'CWE-78', file: 'app.ts', line_start: 30, line_end: 30, title: 'exec', description: 'd' };
const NEW = { severity: 'CRITICAL', cwe: 'CWE-22', file: 'app.ts', line_start: 60, line_end: 60, title: 'path', description: 'd' };
const answer = (...findings: object[]): string => JSON.stringify({ findings });
const NO_CHANGES = JSON.stringify({ changes: [] });

function config(): SecureReviewConfig {
  return {
    writer: { provider: 'openai', model: 'writer', skill: 'writer.md' },
    reviewers: [
      { name: 'a', provider: 'openai', model: 'a', skill: 'a.md' },
      { name: 'b', provider: 'openai', model: 'b', skill: 'b.md' },
    ],
    sast: { enabled: false, tools: [], inject_into_reviewer_context: false },
    review: { parallel: true },
    fix: {
      mode: 'sequential_rotation',
      max_iterations: 2,
      final_verification: 'all_reviewers',
      min_confidence_to_fix: 0,
      min_severity_to_fix: 'INFO',
    },
    gates: { block_on_new_critical: true, block_on_new_high: false, max_cost_usd: 100, max_wall_time_minutes: 15 },
    output: {
      report: './reports/report-{timestamp}.md',
      findings: './reports/findings-{timestamp}.json',
      diff: './reports/diff-{timestamp}.patch',
    },
  } as SecureReviewConfig;
}

describe('fix loop: a finding re-reported by the next verifier is not "introduced"', () => {
  it('does not block or roll back when verifier B repeats a finding verifier A missed', async () => {
    // Initial union: a sees EVAL, b sees CMD.
    // Iteration 1: verifier a sees nothing (it never saw CMD in the first place).
    // Iteration 2: verifier b reports CMD again — old news, not a regression.
    // Final verification: b reports CMD once more.
    script.a = [answer(EVAL), answer(), answer()];
    script.b = [answer(CMD), answer(CMD), answer(CMD)];
    script.writer = [NO_CHANGES];

    const out = await runFixMode({ root: '/repo', config: config(), configDir: '/repo', env: {} as never });

    expect(out.gateBlocked).toBe(false);
    expect(out.gateReasons).toEqual([]);
    expect(out.iterations).toHaveLength(2);
    expect(out.iterations[1]!.introducedFindings).toEqual([]);
    expect(out.iterations[1]!.newCritical).toBe(0);
    // The finding is still reported: it just is not blamed on the writer.
    expect(out.finalFindings.map((f) => f.cwe)).toEqual(['CWE-78']);
  });

  it('still blocks on a CRITICAL that no earlier scan had reported', async () => {
    script.a = [answer(EVAL), answer(EVAL, NEW)];
    script.b = [answer()];
    script.writer = [NO_CHANGES];

    const out = await runFixMode({ root: '/repo', config: config(), configDir: '/repo', env: {} as never });

    expect(out.gateBlocked).toBe(true);
    expect(out.gateReasons.join(' ')).toMatch(/1 new CRITICAL/);
    expect(out.iterations[0]!.introducedFindings.map((f) => f.cwe)).toEqual(['CWE-22']);
  });
});

describe('splitIntroduced', () => {
  const f = (cwe: string, line: number): Finding => ({
    id: 'F-01',
    severity: 'HIGH',
    cwe,
    file: 'a.ts',
    lineStart: line,
    lineEnd: line,
    title: 't',
    description: 'd',
    reportedBy: ['r'],
    confidence: 0.5,
  });

  it('separates findings seen earlier in the session from new ones', () => {
    const old = f('CWE-1', 5);
    const fresh = f('CWE-2', 5);
    const { introduced, reappeared } = splitIntroduced([old, fresh], new Set([findingFingerprint(old)]));
    expect(introduced).toEqual([fresh]);
    expect(reappeared).toEqual([old]);
  });
});
