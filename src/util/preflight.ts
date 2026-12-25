import { existsSync } from 'node:fs';
import { getAdapter } from '../adapters/factory.js';
import { resolveSkillFile } from '../config/load.js';
import type { Env, ModelRef, SecureReviewConfig } from '../config/schema.js';

export interface PreflightOptions {
  /** Also check the writer (and the benchmark `writers`, when present). */
  writer?: boolean;
}

/**
 * Check, before anything slow or billable starts, that every configured model
 * can be constructed (API key present, CLI mode allowed) and that every skill
 * file exists. Returns one message per problem; an empty array means ready.
 *
 * Without this a run would spend half a minute on SAST and then stop at the
 * first missing key, reporting only that one.
 */
export function preflightProblems(
  config: SecureReviewConfig,
  configDir: string,
  env: Env,
  options: PreflightOptions = {},
): string[] {
  const problems = new Set<string>();
  const check = (label: string, ref: ModelRef): void => {
    try {
      getAdapter({ provider: ref.provider, model: ref.model }, env);
    } catch (err) {
      problems.add(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const file = resolveSkillFile(ref.skill, configDir);
      if (!existsSync(file)) problems.add(`${label}: skill file not found: ${file}`);
    } catch (err) {
      problems.add(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  for (const r of config.reviewers) check(`reviewer ${r.name}`, r);
  if (options.writer) {
    check('writer', config.writer);
    for (const w of config.writers ?? []) check(`writer ${w.name ?? w.model}`, w);
  }
  return Array.from(problems);
}

/** Throw one error that lists every preflight problem. */
export function assertPreflight(
  config: SecureReviewConfig,
  configDir: string,
  env: Env,
  options: PreflightOptions = {},
): void {
  const problems = preflightProblems(config, configDir, env, options);
  if (problems.length === 0) return;
  throw new Error(
    `Cannot start — ${problems.length} configuration problem${problems.length === 1 ? '' : 's'}:\n` +
      problems.map((p) => `  - ${p}`).join('\n') +
      '\nSet the missing keys in your environment or .env, or remove the entries from .secure-review.yml.',
  );
}
