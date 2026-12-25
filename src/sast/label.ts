import type { SecureReviewConfig } from '../config/schema.js';

/** Human-readable list of the SAST tools the config asks for, e.g. "semgrep + npm-audit". */
export function sastToolsLabel(config: SecureReviewConfig['sast']): string {
  if (!config.enabled || config.tools.length === 0) return 'disabled';
  return config.tools.map((t) => (t === 'npm_audit' ? 'npm-audit' : t)).join(' + ');
}
