import type { SecureReviewConfig } from '../config/schema.js';
import type { Finding } from '../findings/schema.js';
import { normalizeFindingPaths } from '../util/files.js';
import { runEslint } from './eslint.js';
import { runNpmAudit } from './npm-audit.js';
import { runSemgrep } from './semgrep.js';

export interface SastSummary {
  findings: Finding[];
  semgrep: { ran: boolean; count: number; error?: string };
  eslint: { ran: boolean; count: number; error?: string };
  npmAudit: { ran: boolean; count: number; error?: string };
}

/**
 * Filter a SAST summary down to only findings whose `file` is in the given
 * set of scan-root-relative paths. Used by `--since` incremental mode in
 * review.ts and fix.ts to drop SAST findings outside the changed file set.
 *
 * SAST tools (semgrep / eslint / npm-audit) scan the entire scan root and
 * have no native --since support, so we run them full-tree and post-filter.
 * The per-tool counts in the summary are recomputed to match the filtered
 * findings so log output and JSON evidence stay consistent.
 *
 * Bug 9 (PR #3 audit).
 */
export function filterSastByPaths(summary: SastSummary, only: Set<string>): SastSummary {
  // Empty set means "scope to nothing" (consistent with readSourceTree's
  // empty-only semantics). Pre-fix this returned the unfiltered summary,
  // which silently inverted the user's intent under --since refs that
  // produced no changed files. Per Codex round-2 audit (Bug 8 follow-up).
  const filtered = only.size === 0 ? [] : summary.findings.filter((f) => only.has(f.file));
  // Recompute per-tool counts from the filtered findings. We use the
  // `reportedBy` field which carries the source tool name (e.g., "semgrep").
  let semgrepCount = 0;
  let eslintCount = 0;
  let npmAuditCount = 0;
  for (const f of filtered) {
    if (f.reportedBy.includes('semgrep')) semgrepCount += 1;
    if (f.reportedBy.includes('eslint')) eslintCount += 1;
    if (f.reportedBy.includes('npm-audit') || f.reportedBy.includes('npm_audit')) npmAuditCount += 1;
  }
  return {
    findings: filtered,
    semgrep: { ...summary.semgrep, count: semgrepCount },
    eslint: { ...summary.eslint, count: eslintCount },
    npmAudit: { ...summary.npmAudit, count: npmAuditCount },
  };
}

/** Reason recorded for a tool the config leaves out, so reports do not call it "not installed". */
export const SAST_DISABLED_REASON = 'disabled in config';

export async function runAllSast(path: string, config: SecureReviewConfig['sast']): Promise<SastSummary> {
  const off = (tool: 'semgrep' | 'eslint' | 'npm_audit'): { ran: boolean; count: number; error?: string } =>
    config.enabled && config.tools.includes(tool)
      ? { ran: false, count: 0 }
      : { ran: false, count: 0, error: SAST_DISABLED_REASON };
  const summary: SastSummary = {
    findings: [],
    semgrep: off('semgrep'),
    eslint: off('eslint'),
    npmAudit: off('npm_audit'),
  };
  if (!config.enabled) return summary;

  if (config.tools.includes('semgrep')) {
    const r = await runSemgrep(path);
    summary.semgrep = { ran: r.available, count: r.findings.length, error: r.error };
    summary.findings.push(...normalizeFindingPaths(r.findings, path));
  }
  if (config.tools.includes('eslint')) {
    const r = await runEslint(path);
    summary.eslint = { ran: r.available, count: r.findings.length, error: r.error };
    summary.findings.push(...normalizeFindingPaths(r.findings, path));
  }
  if (config.tools.includes('npm_audit')) {
    const r = await runNpmAudit(path);
    summary.npmAudit = { ran: r.available, count: r.findings.length, error: r.error };
    summary.findings.push(...normalizeFindingPaths(r.findings, path));
  }
  return summary;
}
