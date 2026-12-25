import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EnvSchema, SecureReviewConfigSchema } from '../src/config/schema.js';
import { assertPreflight, preflightProblems } from '../src/util/preflight.js';

function fixture(): { dir: string; config: ReturnType<typeof SecureReviewConfigSchema.parse> } {
  const dir = mkdtempSync(join(tmpdir(), 'sr-preflight-'));
  writeFileSync(join(dir, 'skill.md'), '# skill\n');
  const config = SecureReviewConfigSchema.parse({
    writer: { provider: 'google', model: 'w', skill: 'missing-writer.md' },
    reviewers: [
      { name: 'claude', provider: 'anthropic', model: 'a', skill: 'skill.md' },
      { name: 'gpt', provider: 'openai', model: 'o', skill: 'skill.md' },
      { name: 'bundled', provider: 'anthropic', model: 'a', skill: 'node_modules/secure-review/skills/owasp-reviewer.md' },
    ],
  });
  return { dir, config };
}

describe('preflight', () => {
  it('passes when every reviewer has a key and a skill file', () => {
    const { dir, config } = fixture();
    const env = EnvSchema.parse({ ANTHROPIC_API_KEY: 'k-12345678', OPENAI_API_KEY: 'k-12345678' });
    expect(preflightProblems(config, dir, env)).toEqual([]);
    expect(() => assertPreflight(config, dir, env)).not.toThrow();
  });

  it('lists every missing key at once, not just the first', () => {
    const { dir, config } = fixture();
    const problems = preflightProblems(config, dir, EnvSchema.parse({}));
    expect(problems).toEqual([
      'reviewer claude: ANTHROPIC_API_KEY is not set',
      'reviewer gpt: OPENAI_API_KEY is not set',
      'reviewer bundled: ANTHROPIC_API_KEY is not set',
    ]);
  });

  it('checks the writer only when asked to', () => {
    const { dir, config } = fixture();
    const env = EnvSchema.parse({ ANTHROPIC_API_KEY: 'k-12345678', OPENAI_API_KEY: 'k-12345678' });
    const problems = preflightProblems(config, dir, env, { writer: true });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toBe('writer: GOOGLE_API_KEY is not set');
    expect(problems[1]).toMatch(/^writer: skill file not found: .*missing-writer\.md$/);
  });

  it('throws one error that names all problems', () => {
    const { dir, config } = fixture();
    expect(() => assertPreflight(config, dir, EnvSchema.parse({}), { writer: true })).toThrow(
      /5 configuration problems:[\s\S]*ANTHROPIC_API_KEY[\s\S]*OPENAI_API_KEY[\s\S]*GOOGLE_API_KEY/,
    );
  });
});
