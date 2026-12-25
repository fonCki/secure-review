import { describe, expect, it, vi } from 'vitest';
import type { CompleteInput, CompleteOutput, ModelAdapter } from '../src/adapters/types.js';
import type { SecureReviewConfig } from '../src/config/schema.js';

let completeCalls = 0;

vi.mock('../src/adapters/factory.js', () => ({
  getAdapter: vi.fn((): ModelAdapter => ({
    provider: 'openai',
    mode: 'api',
    model: 'mock',
    async complete(_input: CompleteInput): Promise<CompleteOutput> {
      completeCalls += 1;
      return { text: '{"findings":[]}', usage: { inputTokens: 1, outputTokens: 1, costUSD: 1 }, durationMs: 1 };
    },
  })),
}));

vi.mock('../src/config/load.js', () => ({
  loadSkill: vi.fn(async () => '# Skill'),
  resolveSkillPath: vi.fn((skill: string) => skill),
  resolveSkillFile: vi.fn((skill: string) => skill),
}));

vi.mock('../src/sast/index.js', () => ({
  filterSastByPaths: vi.fn((s: unknown) => s),
  runAllSast: vi.fn(async () => ({
    findings: [],
    semgrep: { ran: false, count: 0 },
    eslint: { ran: false, count: 0 },
    npmAudit: { ran: false, count: 0 },
  })),
}));

vi.mock('../src/util/files.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/util/files.js')>();
  return { ...actual, readSourceTree: vi.fn(async () => []) };
});

const { runReviewMode } = await import('../src/modes/review.js');
const { runFixMode } = await import('../src/modes/fix.js');

const config = {
  writer: { provider: 'openai', model: 'mock', skill: 'writer.md' },
  reviewers: [{ name: 'a', provider: 'openai', model: 'mock', skill: 'a.md' }],
  sast: { enabled: false, tools: [], inject_into_reviewer_context: false },
  review: { parallel: true },
  fix: {
    mode: 'sequential_rotation',
    max_iterations: 3,
    final_verification: 'all_reviewers',
    min_confidence_to_fix: 0,
    min_severity_to_fix: 'INFO',
  },
  gates: { block_on_new_critical: true, block_on_new_high: false, max_cost_usd: 5, max_wall_time_minutes: 15 },
  output: { report: 'r.md', findings: 'f.json', diff: 'd.patch' },
} as unknown as SecureReviewConfig;

describe('no source files in scope (empty directory, or --since with no changes)', () => {
  it('review mode does not call any model', async () => {
    completeCalls = 0;
    const out = await runReviewMode({ root: '/repo', config, configDir: '/repo', env: {} as never, only: new Set() });
    expect(completeCalls).toBe(0);
    expect(out.findings).toEqual([]);
    expect(out.totalCostUSD).toBe(0);
    expect(out.reviewStatus).toBe('ok');
  });

  it('fix mode does not call any model and reports a clean no-op', async () => {
    completeCalls = 0;
    const out = await runFixMode({ root: '/repo', config, configDir: '/repo', env: {} as never, only: new Set() });
    expect(completeCalls).toBe(0);
    expect(out.iterations).toEqual([]);
    expect(out.gateBlocked).toBe(false);
    expect(out.totalCostUSD).toBe(0);
    expect(out.reviewStatus).toBe('ok');
  });
});
