import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadConfig, loadSkill, resolveSkillFile } from '../src/config/load.js';

describe('loadConfig', () => {
  it('loads and validates a YAML config file', async () => {
    const dir = join(tmpdir(), `secure-review-test-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, '.secure-review.yml');
    await writeFile(
      path,
      `writer:
  provider: anthropic
  model: claude-sonnet-4-6
  skill: skills/w.md
reviewers:
  - name: a
    provider: openai
    model: gpt-5
    skill: skills/a.md
`,
      'utf8',
    );
    const loaded = await loadConfig(path);
    expect(loaded.config.reviewers).toHaveLength(1);
    expect(loaded.config.reviewers[0].name).toBe('a');
    expect(loaded.config.fix.max_iterations).toBe(3);
    expect(loaded.configDir).toBe(dir);
  });

  it('throws on invalid config', async () => {
    const dir = join(tmpdir(), `secure-review-test-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, '.secure-review.yml');
    await writeFile(path, `reviewers: []\n`, 'utf8');
    await expect(loadConfig(path)).rejects.toThrow(/Invalid config/);
  });
});

describe('loadConfig error messages', () => {
  it('points at `init` when the config file does not exist', async () => {
    const missing = join(tmpdir(), `secure-review-missing-${Date.now()}`, '.secure-review.yml');
    await expect(loadConfig(missing)).rejects.toThrow(/Config file not found: .*\n.*secure-review init/);
  });

  it('names the file when the YAML does not parse', async () => {
    const dir = join(tmpdir(), `secure-review-badyaml-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, '.secure-review.yml');
    await writeFile(path, 'a: [unclosed\n', 'utf8');
    await expect(loadConfig(path)).rejects.toThrow(`Invalid YAML in config ${path}`);
  });

  it('says so when the file is empty', async () => {
    const dir = join(tmpdir(), `secure-review-empty-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, '.secure-review.yml');
    await writeFile(path, '# only a comment\n', 'utf8');
    await expect(loadConfig(path)).rejects.toThrow(/Config file is empty/);
  });
});

describe('resolveSkillFile', () => {
  it('serves the bundled skill when the path written by `init` is not installed', async () => {
    const dir = join(tmpdir(), `secure-review-skill-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    const file = resolveSkillFile('node_modules/secure-review/skills/owasp-reviewer.md', dir);
    expect(file).toBe(resolve('skills', 'owasp-reviewer.md'));
    expect(await loadSkill(file)).toContain('OWASP');
  });

  it('prefers the file on disk when it exists', async () => {
    const dir = join(tmpdir(), `secure-review-skill-local-${Date.now()}`);
    const local = join(dir, 'node_modules', 'secure-review', 'skills');
    await mkdir(local, { recursive: true });
    await writeFile(join(local, 'owasp-reviewer.md'), '# mine\n', 'utf8');
    const file = resolveSkillFile('node_modules/secure-review/skills/owasp-reviewer.md', dir);
    expect(file).toBe(join(local, 'owasp-reviewer.md'));
  });

  it('does not fall back for other missing paths, or for skills the package does not ship', async () => {
    const dir = join(tmpdir(), `secure-review-skill-none-${Date.now()}`);
    await mkdir(dir, { recursive: true });
    expect(resolveSkillFile('skills/owasp-reviewer.md', dir)).toBe(join(dir, 'skills', 'owasp-reviewer.md'));
    expect(resolveSkillFile('node_modules/secure-review/skills/nope.md', dir)).toBe(
      join(dir, 'node_modules', 'secure-review', 'skills', 'nope.md'),
    );
    await expect(loadSkill(join(dir, 'skills', 'owasp-reviewer.md'))).rejects.toThrow(/Skill file not found/);
  });

  it('keeps refusing paths outside the config directory', () => {
    expect(() => resolveSkillFile('../node_modules/secure-review/skills/owasp-reviewer.md', '/tmp/x')).toThrow(
      /outside the config directory/,
    );
    expect(() => resolveSkillFile('/etc/passwd', '/tmp/x')).toThrow(/not absolute/);
  });
});
