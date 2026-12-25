# Changelog

All notable changes to `secure-review`. Newest first.

## [1.1.1] — 2026-12-25

Release-process change only; the CLI and the Action are identical to 1.1.0.

- **Token-free publishing.** The package is now published from a GitHub Actions workflow through npm trusted publishing. The workflow authenticates with its GitHub OIDC identity, no npm token is stored in the repository, and the published package carries a provenance statement. Source: `.github/workflows/npm-publish.yml`.

## [1.1.0] — 2026-12-25

Hardening and bug-fix release. The CLI and the Action keep their interface; everything that worked keeps working. New: one environment switch, findings in the `scan` output, and a generated config that runs without installing the package first.

### Security

- **SAST tools no longer receive secrets.** Semgrep, ESLint and `npm audit` run without the provider API keys and the GitHub token in their environment. An ESLint flat config is code and an `.npmrc` can interpolate any variable into a registry header. Source: `src/util/child-env.ts`.
- **`.env` is an allow-list.** Only the variables the tool reads are taken from `.env` in the working directory. `NODE_OPTIONS`, proxy and `*_BASE_URL` settings are ignored with a warning, a CLI binary may not be a relative path, and the file is not read inside GitHub Actions (there it is repository content). The shell/`.env` conflict warning no longer previews short values. Source: `src/cli.ts`.
- **`SECURE_REVIEW_SKIP_ESLINT=1`** leaves the ESLint layer out. ESLint executes the scanned project's config and plugins, so this is the switch for code you do not trust. It is read from the real environment only. The risk is now spelled out in the README ("Security notes"). Source: `src/sast/eslint.ts`.
- **The Claude CLI adapter runs with its tools off.** `ANTHROPIC_MODE=cli` now starts `claude` with `--tools "" --strict-mcp-config --disable-slash-commands`, in an empty scratch directory instead of the reviewed repository. A CLI too old for these flags still works (with a warning). The Gemini CLI has no equivalent flag; that is documented instead. Source: `src/adapters/anthropic-cli.ts`, `src/adapters/cli-runner.ts`.
- **Generated workflow and README example:** `checks: write` removed (never used), `persist-credentials: false` on checkout, `npm ci --ignore-scripts`, and third-party actions pinned to commit SHAs. The repository's own workflows are pinned the same way.
- **Dependencies:** `zod` 3 → 4 and `openai` 4 → 6 (clears the high-severity `zod` advisory for everyone installing the package), `vitest` 2 → 4 (dev; clears the `vite`/`esbuild`/`tinypool` advisories). `npm audit --omit=dev` reports 0 vulnerabilities; one low-severity development-only advisory remains (esbuild's dev server on Windows, pinned by `tsup`).

### Fixed

- **Fix loop blamed the writer for old findings.** With rotating verifiers, a finding from the initial scan that verifier A missed and verifier B reported again was counted as "introduced". With `block_on_new_critical` that rolled back a good fix and ended the run with exit code 2; the final verification had the same flaw. Findings an earlier scan already reported are now treated as re-reported: they stay in the list but do not trip the regression gates. Source: `src/modes/fix.ts`, `src/findings/identity.ts`.
- **`ANTHROPIC_MODE=cli` did not work with a Claude subscription.** `claude --bare` only authenticates with an API key, so a logged-in CLI answered "Not logged in". The adapter now retries without `--bare` in that case. CLI errors show the CLI's message instead of a JSON dump.
- **An empty scope still called (and billed) every reviewer.** `review` and `fix` on a directory without source files, or with a `--since` range that changed none, now make no model calls.
- **`npm audit` without a lockfile was reported as "ran, 0 findings".** It is now reported as skipped, with the reason. A missing `semgrep` is reported as `not installed` instead of an empty error.
- **ESLint used the wrong config when scanning another directory.** It is now started in the directory that holds the flat config, which is where ESLint looks for it and where the project's own ESLint is installed.
- **`scan <missing-path>` exited 0** with misleading tool errors. All path arguments are now checked first (`Path not found: …`, exit 1).
- **`--run abc` wrote `"run": null`** into the evidence JSON. The value must be a positive integer.
- **Tools switched off in the config were shown as "not installed"**, and the progress line always named all three tools. Both now follow `sast.tools`.
- **`init` output did not run under `npx`.** The generated config points at `node_modules/secure-review/skills/…`, which only exists when the package is a project dependency. Those paths now fall back to the skills shipped with the tool, so the config works with plain `npx secure-review` and in the Action. The generated workflow no longer claims to be pinned to a commit when it uses `@v1`.

### Improved

- **`scan` prints the findings**, as one JSON document on stdout (also under `--quiet`), so the SAST-only mode is usable on its own and can be piped to `jq`. Before, it printed counts only, behind a log prefix.
- **Missing API keys and skill files are reported up front, all at once** — before the cost prompt and before SAST runs — instead of one at a time after half a minute of scanning.
- **Config errors say what to do:** a missing config suggests `secure-review init`, invalid YAML names the file, an empty file is called empty.
- CI runs the linter. Test timeouts are sized for suites that build and spawn the CLI.
- The Action bundle no longer ships TypeScript declaration files (unused, and their source maps carried local build paths). `npm run build:action` now starts from a clean directory.

### Tests

- Test count: 230 → 281. New suites: `cli-adapters`, `sast-tools`, `preflight`, `fix-reappeared`, `no-source-files`; additions to `config-load`, `cli-options`, `cli-exit-codes`, `init`.

## [1.0.2] — 2026-05-14

Bug fixes and UX polish — surfaced by end-to-end testing on a fresh Condition A target (Claude Sonnet 4.6 + OWASP). No breaking changes; all working paths unaffected.

### Fixed

- **ESLint config-missing wall-of-text** — `src/sast/eslint.ts` now checks for `eslint.config.{js,mjs,cjs}` (walking up parent directories the same way ESLint v9 does) before invoking `npx eslint`. When no flat config is reachable, returns `available: false` with a one-line reason instead of dumping the v9 migration message to stderr (local) or producing a misleading `"Unexpected end of JSON input"` (CI).
- **`gemini-2.5-flash` missing from cost table** — `src/util/cost.ts` now includes the default Google reader model's real pricing (`$0.075`/M input, `$0.30`/M output). Previously the cost estimator silently used the `$5/$15` fallback rate, inflating estimates ~67×. `gemini-2.5-flash-lite` added at the same time.
- **`pr` mode local-invocation error is now helpful** — `src/cli.ts` now points users at the correct local subcommands (`review`, `scan`, `fix`) when `pr` is invoked without `GITHUB_EVENT_PATH`. Previously the error was a single terse line offering no recovery hint.

### Improved

- **`init` generates a Semgrep install step when SAST is enabled** — `src/commands/init.ts` `generateWorkflow` now conditionally adds `actions/setup-python@v5` + `pip install semgrep` before the secure-review action runs. Previously the generated workflow only did `npm ci`, so Semgrep silently degraded to `ran: false` in every CI run, leaving Layer 2 SAST to npm-audit only.
- **`init` defaults `githubAction` to `'active'`** (was `'example'`) for both `--yes` and interactive flows. The `.yml.example` mode was a silent footgun: GitHub Actions does not pick up `*.example` files, so users who took the default got a workflow that never triggered. The success message now reminds users to run `setup-secrets` before pushing if they chose `'active'`.
- **`defaultAnswers()` is now exported** from `src/commands/init.ts` so tests (and downstream consumers) can introspect the wizard's defaults.

### Tests

- +6 focused tests covering each fix area. Test count: 224 → 230.
  - `test/sast-eslint-config.test.ts` (new) — graceful skip when no `eslint.config.*`, parent-directory walk.
  - `test/cost.test.ts` — `gemini-2.5-flash` known + priced correctly.
  - `test/cli-exit-codes.test.ts` — `pr` local-invocation error contains hints to `review`/`scan`/`fix`.
  - `test/init.test.ts` — default `githubAction` is `'active'`; workflow includes `setup-python` + `pip install semgrep` when SAST enabled, omits when disabled.

### Cleanup

- Dropped unused imports `access` (test/bug3-rollback.test.ts) and `resolve` (test/bug3-rollback.test.ts, test/files-since.test.ts) that were tripping lint.

## [1.0.1] — 2026-05-04

Docs-only patch release. No code changes; npm tarball updated so the public README + WORKFLOW match v1.0.0 code.

### Fixed (Codex blind doc audit, post-1.0.0)

- **WORKFLOW.md** — fingerprint pseudocode updated to the actual v2 algorithm `${file}::${floor(lineStart/10)}::${cwe || titlePrefix24}` (pre-fix it still showed the v1-file-bucket form which contradicted both `src/findings/identity.ts` and the Bug 1 fix shipped in 1.0.0).
- **README.md** — reviewer config example corrected from `{provider, model, skill}` to `{name, provider, model, skill}` (the `name` field is required by `ReviewerRef` in `src/config/schema.ts:20`; appears in `reportedBy` and PR comments).
- **WORKFLOW.md** — gate-scope claim clarified: cost / wall-time bounds fire at any of three points (post-initial-scan, mid-loop, post-final-verification); `block_on_new_critical` / `block_on_new_high` only fire from iteration 1 onward (`src/gates/evaluate.ts:32`).
- **README.md** — PR failure description corrected: the gate fires on any CRITICAL in a **changed file** (not only commentable diff lines). Source: `evaluatePrGates` in `src/reporters/github-pr.ts:169` uses `severityCountsTouched.CRITICAL`.
- **WORKFLOW.md** — Semgrep configuration updated from "auto config" to the actual rulesets used (`p/javascript`, `p/typescript`, `p/nodejs`, `p/owasp-top-ten`). Source: `src/sast/semgrep.ts:18`.
- **WORKFLOW.md** — removed the `attack` / `attack-ai` row from the "Mapping to experiment conditions" table (the table is for THIS package's modes; runtime modes ship separately in `secure-review-runtime`, and the prose note below the table already conveys that).

## [1.0.0] — 2026-05-04

Breaking release: **runtime Layer 4 is split out** into the companion npm package **[`secure-review-runtime`](https://github.com/sstaempfli/secure-review-runtime)** (`attack`, `attack-ai`, ZAP/Nuclei, browser-login hooks, and runtime PR posting). This repo stays **static-only** (`scan`, `review`, `fix`, `pr`, benchmarks, etc.).

### Fixes (PR #3 audit campaign — 9 substantive bugs surfaced by triple-agent validation, 1 follow-up from blind round-2)

- **Bug 1 — finding fingerprint includes CWE** (`v1-file-bucket` → `v2-file-bucket-cwe`). Two genuinely-distinct vulnerabilities in the same 10-line bucket no longer silently merge with mismatched title vs description. CWE-less findings fall back to a 24-char title prefix. Source: `src/findings/identity.ts`.
- **Bug 2 — baseline suppression is severity-aware**. A stale `LOW` baseline can no longer hide a later `CRITICAL` in the same bucket. Auto-load now logs at `warn` level so users notice when a baseline silently affects their numbers (pass `--baseline none` to disable). New `severity` field on baseline entries; legacy entries without it are treated as `INFO` (most permissive). Source: `src/findings/baseline.ts`.
- **Bug 3 — `--since` rollback no longer deletes pre-existing files**. Pre-fix, the snapshot covered only `beforeFiles` (the `--since` subset), but `allowedFiles` could include paths from findings outside the subset. New `augmentSnapshot` reads on-disk content for the full `allowedFiles` set so writer-touched pre-existing files restore correctly; truly writer-created files still get cleaned up. Source: `src/modes/fix.ts`.
- **Bug 4 — `--since` path-rooting works on subdirectory scans**. Pre-fix, `getGitChangedFiles` returned git-root-relative paths but `readSourceTree` filtered by scan-root-relative paths, so `secure-review review ./src --since main` silently reviewed zero files. Now resolves both ends through `realpath` (handles macOS `/var → /private/var`), uses `git -z` for paths with spaces / non-ASCII / quote-escaped names, and `walk()` normalizes backslashes for Windows. Untracked files now also count as "changed since `<ref>`". Source: `src/util/files.ts`.
- **Bug 6 — divergence break runs AFTER gate evaluation**. Pre-fix the divergence detector exited the loop BEFORE `evaluateGates`, so a divergent iteration that introduced a new `CRITICAL` silently kept the writer's bad changes. Now records a flag, lets gates fire (and rollback) first, then breaks. Source: `src/modes/fix.ts`.
- **Bug 7 — evidence JSON now includes `tool_version` and `fingerprint_algorithm`** for cross-experiment reproducibility. Old runs (different algorithm) and new runs are distinguishable post-hoc. Source: `src/reporters/json.ts`, `src/findings/schema.ts`, `src/findings/identity.ts`.
- **Bug 8 — pre-run cost estimate respects `--since`**. Both `previewAndConfirmCost` (inline preview) and the standalone `estimate` subcommand now scope to the incremental file subset. The `--since` set is computed once per CLI invocation and threaded through both the estimate and the actual run (no double `git diff` shell-out, no TOCTOU between estimate and execution).
- **Bug 8 follow-up — empty `only` set means "scope to nothing"**. Both `readSourceTree` and `filterSastByPaths` short-circuit with empty results when `only` is provided AND empty (e.g., `--since HEAD` on a clean tree). Pre-fix this silently fell through to a full-tree scan.
- **Bug 9 — `--since` restricts SAST findings, not just LLM reader inputs**. New `filterSastByPaths` helper post-filters `runAllSast` output by the incremental set; new `runFilteredSast` wrapper deduplicates the call sites in `fix.ts`. Source: `src/sast/index.ts`.
- **Round-2 blind audit — `runFilteredSast` short-circuit fix**. `runFilteredSast` and `review.ts:64` previously had `if (only && only.size > 0)` checks that bypassed the strict empty-set helper; both now use `if (only)` so empty `only` consistently means "no-op". Source: `src/modes/fix.ts`, `src/modes/review.ts`.

### Tests

- Test count: **194 → 224** (+30 regression tests across 3 new test files):
  - `test/files-since.test.ts` — 8 tests for `--since` path resolution, paths-with-spaces, non-ASCII, untracked files, error cases, empty-set semantics
  - `test/sast-filter.test.ts` — 6 tests for SAST post-filter incl. the round-2 empty-set guard
  - `test/bug3-rollback.test.ts` — 4 tests for the snapshot-augment / rollback safety contract
- Existing test files updated for the v2 fingerprint (`identity`, `aggregate`, `baseline`, `reporter`, `improvements`).
- All 224 tests pass on `npm test`; `npm run typecheck` clean; `npm run build` + `npm run build:action` clean.

### Cleanup

- Removed orphan `dist-action/modes/attack*.d.ts` + `dist-action/pentest/*.d.ts` artifacts and the leftover `skills/authorized-attack-simulator.md` from the carve-out (the runtime repo has its own copy).
- Stripped `dynamic.attacker:` blocks from dogfood `.secure-review.yml` and `examples/.secure-review.yml`; replaced with a 4-line pointer to `secure-review-runtime`.
- Stripped seminar-context comments ("Meeting 3", "Condition F experimental design") from the example config.
- Moved 4 historical audit reports (`BUGHUNT_REPORT_*.md`, `TEST_GAPS_*.md`, `ROBUSTNESS_REPORT_*.md`, `CODEX_AUDIT_*.md`) from repo root into `docs/audits-archive/` and purged 10 stale `.tmp-attack-ai-*` tempdirs.
- Removed ~150 lines of stale `attack` / `attack-ai` / `--attack-target-url` documentation from `WORKFLOW.md` (modes carved out in this release; sections were "retained as methodology reference until they are fully relocated"). WORKFLOW.md down 695 → 524 lines. README + WORKFLOW dedup-rule + stable-ID-key prose updated to reflect the v2 fingerprint.

### Removed / breaking

- CLI subcommands **`attack`** and **`attack-ai`**; all **`--pentest-*`**, **`--browser-login-script`**, and **`fix`** flags that only served **`attack-ai`** (`--attack-*`, `--attack-every-iter`, …).
- GitHub Action inputs **`runtime-mode`**, **`target-url`**, **`pentest-scanners`**, **`browser-login-script`**, **`auth-headers-json`**, **`runtime-timeout-seconds`** — use **[`secure-review-runtime`](https://github.com/sstaempfli/secure-review-runtime)**’s Action for those workflows.
- Public exports **`runAttackMode`**, **`runAttackAiMode`**, attack types, and **`renderAttack*`** / **`renderAttack*Evidence`** from the main package.
- Source under **`src/modes/attack*.ts`** and **`src/pentest/`** (moved to **[`secure-review-runtime`](https://github.com/sstaempfli/secure-review-runtime)**).
- **`fix` mode** no longer runs an **attack-ai** hook; the loop is **static-only** (snapshot/rollback and divergence detection unchanged).

### Added (API for the runtime package)

- Re-exports: **`readSourceTree`**, **`serializeCodeContext`**, **`writeFileSafe`**, **`FileContent`**, **`agreementCount`**, **`log`** / **`setQuiet`** / **`setVerbose`**, **`mergeAuthHeaders`**.
- **`evaluateRuntimePrGate`** remains in core for shared gate logic.

### Docs

- README and WORKFLOW point to **[`secure-review-runtime`](https://github.com/sstaempfli/secure-review-runtime)** for live targets and external scanners.

## [0.5.13] — 2026-04-29

First external contribution. All three changes from PR #1 by [@sstaempfli](https://github.com/sstaempfli) (Shana Stampfli) — caught while she was using the tool on her own work.

### Fixes

- **Anthropic JSON mode no longer 400s on Claude 4.6+ writers.** The previous implementation used the assistant-prefill trick (`messages: [user, assistant: '{']`) to coerce JSON output. Newer Claude models (`claude-sonnet-4-6`, and others in that line) reject prefill with `invalid_request_error: "This model does not support assistant message prefill. The conversation must end with a user message."` — which broke fix-mode whenever the writer was a 4.6 model (the default in the init scaffold). Replaced with an explicit user-turn instruction (`Return ONLY a JSON object. Your response must start with { and end with }`). Works on every model in the matrix, no parser glue required. Reported and fixed by **@sstaempfli**.
- **`secure-review init` finds skills when run inside the repo itself.** When the CLI was invoked from a checkout of `secure-review` (rather than via `node_modules/secure-review`), the generated `.secure-review.yml` pointed at `node_modules/secure-review/skills/*.md` — paths that don't exist in that context. `generateConfig` now detects a local `skills/` directory and writes relative paths against it. Reported and fixed by **@sstaempfli**.
- **Self-review CI now has a config to load.** Added a root `.secure-review.yml` so the dogfood `Secure Review` GitHub Action workflow has something to load on incoming PRs. Without this, the workflow couldn't run on PR #1 itself. Added by **@sstaempfli**.

### Tests

- 124/124 still passing — no test changes required by the prefill swap (the JSON parser already tolerated both representations).

## [0.5.12] — 2026-04-28

Safety patch driven by three parallel post-publish audits (`BUGHUNT_REPORT_2026-04-28.md`, `TEST_GAPS_2026-04-28.md`, `ROBUSTNESS_REPORT_2026-04-28.md`). Six surgical fixes; 124/124 tests passing (up from 86/86).

### Behavior changes (worth flagging)

- **Exit code 3 now means "review unavailable."** When all configured reviewers fail (auth, rate limits, network), or final verification fails, `review` / `fix` / `pr` exit with code 3 instead of 0. Previous behavior — silently returning zero findings on a fully broken run — is the highest-risk failure mode for a CI security tool. Existing exit codes are unchanged: `1` = fatal, `2` = gate-blocked. Status check (exit 3) takes precedence over gates (exit 2).
- **`--max-iterations` and `--max-cost-usd` now validated at parse time.** Invalid values (`abc`, `-1`, `0`, `11`, `1.5`, `NaN`, etc.) are rejected with a clear commander error before config loading, instead of silently bypassing the schema and running zero iterations.
- **Writer is now constrained to a per-iteration allowlist** built from scanned source files plus files referenced by current findings. `.env*`, `.git/`, and `.github/` are refused outright even if accidentally on the allowlist. Brand-new files outside the allowlist are skipped (opt-in support deferred to 0.6.0).

### Fixes

- **Reviewer-health tracking.** New `reviewStatus: 'ok' | 'degraded' | 'failed'` plus `failedReviewers` / `succeededReviewers` lists in `ReviewModeOutput`, `FixModeOutput`, JSON evidence, Markdown reports, and PR summary bodies. A failed final-verification reviewer (or last-iteration verifier when `final_verification: 'none'`) forces `failed` regardless of initial scan health.
- **PR gate completeness.** `block_on_new_high` and `max_cost_usd` now actually fire in PR mode. Severity counts cover inline + summary-on-touched-files (a CRITICAL outside commentable diff lines but in a touched file no longer slips through). New pure helper `evaluatePrGates(prResult, totalCostUSD, gates)`.
- **Diff parser trailing-newline off-by-one.** `commentableLinesFromPatch('@@ -1,1 +1,1 @@\n line\n')` now returns `{1}` instead of `{1, 2}`. Eliminates a class of GitHub 422 errors when the patch ends with a newline.
- **Documentation accuracy.** `WORKFLOW.md` no longer documents the rejected `--max-iterations 0` value; `examples/.secure-review.yml` describes the actual SAST-runs-first semantics.

### Tests

- `test/reviewer-health.test.ts` (new), `test/fix-reviewer-health.test.ts` (new), `test/cli-exit-codes.test.ts` (new) — including a real-binary `spawnSync` test that asserts exit code 3 on all-fail.
- `test/writer-allowlist.test.ts` (new) — exercises real fs with `mkdtemp` for `.env`, `.git/`, `.github/` rejection.
- `test/cli-options.test.ts` (new) — `parseMaxIterations` and `parseMaxCostUsd` with 18 cases.
- `test/github-pr.test.ts` extended — `evaluatePrGates` cases for HIGH inline, CRITICAL summary-on-touched, cost overrun.
- `test/diff.test.ts` extended — terminal-newline patch, hunk-length-bounded, blank context preservation.
- Total: **124/124 passing** across 22 test files.

## [0.5.11] — 2026-04-28

End-to-end self-audit release. The full audit lives in `CODEX_AUDIT_2026-04-28.md`.

### Fixes

- **Writer path containment.** The fix-mode writer now refuses output paths that resolve outside the scan root, including absolute paths, `../` traversal, and symlink escape (`lstat` per segment + `realpath` against root, ENOENT-safe so newly-created files still work).
- **SAST path normalization.** Findings from semgrep, eslint, npm-audit, and AI reviewers are now normalized to scan-root-relative paths before aggregation and PR posting. This fixes silent dedup misses across tools and dropped PR comments for findings that arrived with absolute paths.
- **`review.parallel: false` actually serializes.** The previous implementation built every reviewer promise eagerly and then chose between `Promise.all` and sequential await — calls always started concurrently. Reviewer calls are now constructed only when awaited; a regression test asserts max 1 active call.
- **Gate ordering.** `evaluateGates` now runs after the initial scan, inside the iteration loop (existing), and around final verification. Cost / wall-time caps stop the run before mutation and before final verification, not just inside the loop.
- **PR file listing pagination.** Switched from a single `per_page: 300` request to `octokit.paginate(octokit.pulls.listFiles)`. PRs with more than 300 files now have full commentable-line maps.
- **Per-finding salvage on parse errors.** A single malformed model finding no longer discards an entire reviewer run. Parser validates each item independently, keeps the valid ones, and warns on the malformed ones.
- **Output paths honored.** `output.report`, `output.findings`, and `output.diff` config fields now route through the CLI write paths (were ignored — CLI hard-coded `reports/<mode>-<timestamp>.{md,json}`). `output.diff` is populated from `git diff --binary --no-ext-diff` after fix-mode writes.
- **Schema cleanup.** Removed the unused `scope` field from `ModelRef`. Zod strips unknown keys, so existing configs with `scope:` still parse.
- **`init` config validity.** `secure-review init` now writes `max_iterations` values in the schema-valid range (1-10) and the generated comment no longer claims `0` is valid.
- **Action inputs.** `max-cost-usd` is now wired through the CLI override; `mode: fix` in the GitHub Action is announced as a deprecated no-op (still review-only) so existing consumer workflows don't break.

### Documentation

- README and WORKFLOW.md validated end-to-end against source. 13 inaccuracies fixed (gate ordering, SAST timing, aggregation rules using `lineStart` instead of `line`, `first_reviewer` vs `first_only`, PR mode reviewing the full checkout, `assets/architecture.png` → `docs/images/architecture-overview.png`, etc.).
- 8 architecture diagrams generated via gpt-image-2 (built-in `image_gen`), replacing the previous Mermaid blocks: `architecture-overview`, `scan-mode`, `review-mode`, `fix-mode-loop`, `initial-union-scan`, `fix-iteration`, `reviewer-rotation`, `pr-mode`. Every label corresponds to a real module/function/field in the code.
- `docs/` now ships in the npm tarball.

### Breaking change

- `max_iterations: 0` in `.secure-review.yml` is now rejected by Zod (the schema always required min(1); only the `init` template incorrectly suggested 0). The `--max-iterations 0` CLI flag still works for an audit-only run.

### Tests

- 86/86 passing (was 76). New tests cover writer traversal/symlink rejection, sequential reviewer concurrency probe, gate timing for initial and final-verification overruns, octokit pagination shape, parser per-finding salvage, and SAST path normalization in aggregate.

## [0.5.10] — 2026-04-26

### Architecture diagram in the README

Replaced the ASCII-art Architecture block with a proper image (`assets/architecture.png`) — generated via Gemini. Same eight layers, same labels, but readable at a glance with iconography, color-coding by layer group (CLI/Modes blue, Roles purple, Adapters/SAST teal, Aggregator/Gates orange, Reporters green), and arrows showing the flow. Crisp at any GitHub viewport width.

### Dev tooling: pnpm → npm

The tool was always installed and consumed via npm (`npm install --save-dev secure-review`), but the dev workflow was pinned to pnpm via `packageManager` field. Confusing, no real benefit at this scale, and a friction barrier for new contributors.

Migration:
- Removed `"packageManager": "pnpm@10.33.0"` from `package.json`
- Deleted `pnpm-lock.yaml`, generated `package-lock.json` via `npm install`
- CI workflow (`.github/workflows/ci.yml`): dropped `pnpm/action-setup@v4`, switched to `npm ci` + `npm run X` for all steps
- README "Developing" section: `pnpm` commands replaced with `npm` equivalents

Net result: one package manager across user-facing flow (`npm install`), action runtime (`npm ci`), and contributor workflow (`npm install`). No behavior change for users; lower friction for contributors.

### Other

- 76 tests still pass under `npm test` (was already passing under `pnpm test`)
- Action bundle (`dist-action/index.js`) byte-identical for the published artifact

---

## [0.5.9] — 2026-04-26

### Skip lockfiles in source-tree scan (production-discovered bug)

`readSourceTree` was loading `package-lock.json` (114KB in the test case) into the reviewer prompt context. The serialization cap is 120,000 chars, so a single lockfile fills the entire budget — the actual source files (`src/server.js`, `src/auth.ts`, etc.) get truncated out and never reach any LLM reviewer.

Symptom in production: `secure-review-tutorial-app` PR #1 ran the GitHub Action with all 3 readers (anthropic-haiku, openai-mini, gemini-flash) on visibly vulnerable code (hardcoded secret, command injection, SQL injection) and **all 3 returned 0 findings in 1.2-3.3s with $0.000-0.005 cost**. Diagnostic timeline:

- LLMs were called (cost > 0)
- LLMs returned promptly (1.2-3.3s)
- LLMs returned `{"findings": []}` (the empty case)
- Total cost rounded to ~zero output tokens

This eliminated v1 tag staleness, parser bugs, skill loading, prompt structure — all healthy. The remaining hypothesis was prompt content. Confirmed by dumping file sizes: `package-lock.json` was 114,607 bytes, > 95% of the 120,000-char prompt budget.

Fix: explicit `LOCKFILE_NAMES` deny-list in `src/util/files.ts`, applied before the extension allowlist:

```
package-lock.json    pnpm-lock.yaml    yarn.lock
bun.lockb           bun.lock          npm-shrinkwrap.json
```

Lockfiles are auto-generated and contain no human-written code worth security-reviewing. SAST tools (npm-audit) already cover the dependency-vulnerability angle.

---

## [0.5.8] — 2026-04-26

### `secure-review setup-secrets` — automated GitHub secrets via `gh` CLI

Anyone running the tool in CI needs the same set of provider keys configured as GitHub Actions secrets. Previously this meant clicking through the web UI one-by-one or running `gh secret set` per key by hand. Now:

```bash
npx secure-review setup-secrets
```

What it does:
- Detects `gh` CLI is installed and authenticated; prints a clean install/login hint and exits if not
- Reads `.secure-review.yml` to learn which providers are enabled
- Pulls each enabled provider's `*_API_KEY` from the auto-loaded `.env`
- Pipes the value to `gh secret set <NAME>` via **stdin** (the secret never appears on a shell command line or in the process list)
- Skips silently for any key that's missing or matches placeholder patterns (`sk-ant-...`, `dummy`, etc.)
- Reports `N set · N skipped · N failed`; non-zero exit if any fail

Flags:
- `--repo owner/name` to override target (default: `gh` detects from current git remote)
- `-c, --config <file>` to point at a non-default `.secure-review.yml`

### init now hints about `setup-secrets` in next steps

After init scaffolds the workflow, the printed next-steps now mention:
```
After you push to GitHub, run: npx secure-review setup-secrets
   (sets API keys as GitHub secrets via gh CLI; or set them manually in repo Settings → Secrets)
```

### README documents the "one-key-is-enough" path

A new callout in the subcommands table makes it explicit: secure-review runs with as few as **one reader**. Disable any provider during init (or remove its entry from `.secure-review.yml`) and the tool simply skips it. Useful if you only have an OpenAI key, or want to keep cost down to a single provider.

The new "Setting GitHub Action secrets" section in README documents both the automated path (`setup-secrets` subcommand) and the manual fallbacks (`gh secret set` per key, or the GitHub web UI URL).

---

## [0.5.7] — 2026-04-26

### `init` now scaffolds the GitHub Actions workflow

A user shouldn't have to look up YAML and write `.github/workflows/secure-review.yml` by hand the first time they want to wire the tool into CI. `init` now asks:

```
GitHub Action:
  Auto-runs the tool on every PR and posts inline review comments.
  - active:  writes .github/workflows/secure-review.yml (runs on the next PR)
  - example: writes .github/workflows/secure-review.yml.example
             (you rename to .yml when you want to enable it)
  - skip:    no CI file written
  GitHub Action workflow? (active/example/skip) [example]
```

- Default = `example` (safer — won't auto-arm the action on the user's next PR push without an explicit rename)
- Generated YAML only includes env vars for **enabled** providers — if you said no to Google in init, you don't need to set up a `GOOGLE_API_KEY` GitHub secret
- Includes the `npm ci` step (without it, `node_modules/secure-review/skills/...` paths in the user's `.secure-review.yml` won't resolve in the runner — was a real foot-gun)
- Permissions block is minimal (`contents: read`, `pull-requests: write`, `checks: write`)
- Won't overwrite an existing workflow file unless `--force`

A new exported `generateWorkflow(answers)` function lets other tools generate the same YAML programmatically.

---

## [0.5.6] — 2026-04-26

### Sequence-diagram fixes (caught by Gemini validator on 0.5.5)

- Mermaid `sequenceDiagram` doesn't reliably support `<br/>` inside `participant ... as` aliases — they render as literal `<br/>` text in many viewers. Collapsed each participant alias to a single line.
- The 0.5.5 sequence diagram skipped the **pre-writer** SAST + file-read step. The actual code (`src/modes/fix.ts`) reads `beforeFiles` and runs `sastBefore` BEFORE the writer fires (recorded in `IterationRecord.sastBefore`), so the diagram was missing a load-bearing step. Added it back.

Pure docs accuracy. No behavior changes.

---

## [0.5.5] — 2026-04-26

### `init` asks for `max_iterations` (defaults to N)

Previously `max_iterations` was hardcoded to 3 in the generated YAML, which silently coupled the loop ceiling to the default reader count. With non-default reader counts, the "full-rotation-clean" early-exit could be structurally unreachable.

`init` now asks:
```
Fix mode behavior:
  Each iteration: writer fixes the current findings, then the next reader
  in rotation audits with fresh eyes. The "full-rotation-clean" early-exit
  only fires after N consecutive verifiers all see clean — so a meaningful
  default is N (= 3 for your setup).
  Max iterations of the fix loop? [3]
```

- Default = number of enabled readers (so the early-exit is always reachable)
- Free-form non-negative integer (1, 5, 10, etc.)
- `0` is allowed → skips the loop entirely; just initial scan + final verification (audit-only mode)
- Warns if user picks `max_iterations < N` that the early-exit can't fire
- Generated YAML now includes a comment block explaining the relationship

### WORKFLOW.md gets Mermaid diagrams

GitHub renders Mermaid natively; npm landing page only shows README so this doc is GitHub-first anyway. Added:
- `scan` mode: simple sequential SAST flowchart
- `review` mode: parallel reader fan-out + dedup flowchart
- `fix` mode: high-level 3-phase flowchart with all gates and decision diamonds
- `fix` mode iteration: sequence diagram showing the writer → verifier interaction in time
- `fix` mode rotation: state diagram showing verifier hopping A→B→C→A→…
- `pr` mode: bucket-split flowchart (inline / summary / dropped)

Pseudo-code retained as collapsible `<details>` blocks under each diagram for those who want to read precise logic.

### New "max_iterations vs N" section in WORKFLOW.md

Explains what happens when the loop ceiling is less than, equal to, or greater than the reader count, with a recommendation table.

---

## [0.5.4] — 2026-04-26

### Documentation accuracy fixes (caught by independent validator agents)

Two parallel validator agents (Gemini second-opinion + general-purpose) cross-checked the 0.5.3 docs against the actual TypeScript source. They found 9 real issues, all fixed here:

**README.md leaks** (seminar artifacts that survived the 0.5.3 cleanup):
- Architecture diagram: `markdown · json (cond-D) · github-pr` → `markdown · json (evidence) · github-pr`
- Evidence JSON example: `"task_id": "01-auth"` → `"task_id": "my-app"`
- Evidence JSON example: `"condition": "F-fix"` → `"mode": "fix"` (matches what the tool actually emits)

**WORKFLOW.md inaccuracies vs source**:
- SAST tools were described as "parallel" — they actually run **sequentially** (`semgrep` → `eslint` → `npm-audit` in `runAllSast`). Wording corrected for `scan`, `review`, and `fix` initial-scan sections.
- `review` mode reader parallelism was presented as unconditional — it's actually gated by `config.review.parallel` (defaults true). Note added.
- `fix` mode rotation was presented as unconditional — `config.fix.mode === 'parallel_aggregate'` skips rotation entirely (verifier always = readers[0]). Now documented.
- Aggregation algorithm claimed "sorted by severity desc, then reportedBy desc" — `aggregate()` returns insertion order with no sort. Corrected to "insertion-ordered; callers sort if they want order".
- Aggregation grouping key: clarified that `cwe` falls back to a 24-char title prefix when missing, and that finding IDs are synthesized "F-NN" in iteration order.
- Resilience layer retry timing claimed "1.5s → 3s → exit" — that's only the Anthropic adapter's override. Default `withRetry` is 1s → 2s → exit. Now distinguishes default from per-adapter overrides.
- `pr` mode bucketing logic was attributed to the CLI — it actually lives in `postPrReview()` (`src/reporters/github-pr.ts`). Attribution corrected.

No code changes — pure documentation accuracy. Underlying behavior unchanged from 0.5.3.

---

## [0.5.3] — 2026-04-26

### Documentation overhaul

- **`fix` mode in README was stale** — described pre-0.5.0 behavior (single-reviewer pre-scan, single-reviewer-zero exit, initial scan as vanity metric). Now correctly describes the 0.5.0+ rotating-verifier loop with initial union, full-rotation-clean exit, and all three phases.
- **New `WORKFLOW.md`** with the full per-mode pseudo-code (scan, review, fix, pr) — adapted from the internal methodology doc, scrubbed of seminar-specific notes. Read this if you're evaluating the methodology rather than just running the tool.
- **README opening rewritten**: now lists all four modes (`scan`, `review`, `fix`, `pr`) instead of misleadingly saying "two modes". Quick start moved to the top with the npm install command and badges.
- **Per-mode summaries in README** rewritten to be accurate and link to WORKFLOW.md for depth.
- **npm badges added** to README (version, downloads, license).

### License

- **Co-author added**: Shana Stampfli.

### README cleanup

- Removed the "Research context" / "Phase 5 deliverable" / supervisor / cited-papers section — the README is now framed as a tool for users, not as a research artifact. Academic context belongs in a separate paper, not in the npm landing page.
- Intro paragraph trimmed to drop the seminar reference.

---

## [0.5.2] — 2026-04-25

### Anthropic prefill `{` for JSON-mode (Bug #11 hard fix)

The Anthropic API has no native "structured output" flag, so previously when the writer was set to a Claude model, ~60-70% of responses contained prose around the JSON ("Sure, here's the fix..." then JSON, or sometimes just prose with no JSON at all). The 4-strategy parser couldn't recover and the writer changed 0 files.

`src/adapters/anthropic-api.ts` now prepends an `{ role: 'assistant', content: '{' }` turn to the request when `jsonMode=true`. The model literally cannot emit prose because it has to continue from inside an open JSON object. We re-prepend `{` to the response text so the parser sees a complete object.

Empirical: validation run with Sonnet writer went from **0/3 successful writer attempts → 2/3 successful**. The remaining failure is recovered by the next layer.

### Writer retry on parse failure (Bug #11 fallback)

`src/roles/writer.ts` now retries the LLM call ONCE with an explicit "PREVIOUS RESPONSE WAS NOT VALID JSON. Return ONLY a JSON object. NO prose. NO markdown fences." appended when `extractJson` fails on attempt 1. Cost: at most one extra LLM call per failed iteration.

### Transient-error classifier extended

`src/util/retry.ts` now classifies these as retriable (was missing them, so a `fetch failed` from a llm-proxy hiccup or extension cold-start would fail the whole run instead of retrying):

- Error codes: `EPIPE`, `ECONNABORTED`
- Message patterns: `fetch failed`, `connect timeout`, `socket hang up`, `network error`, `econnreset`, `econnrefused`, `econnaborted`, `etimedout`
- Now also peeks through `err.cause` (Node global fetch / undici wraps the real network error there)

---

## [0.5.1] — 2026-04-25

### Live progress spinner during long-running operations

LLM calls take 10-90s and previously the terminal looked frozen between log lines, making it hard to tell if the tool was working or stalled. Now there's a live braille spinner with elapsed-seconds counter on every long-running step:

- Initial scan: SAST spinner + parallel reviewer-count spinner ("Reviewers: 2/3 done")
- Each iteration: writer spinner + verifier spinner
- Final verification: parallel reviewer-count spinner

Behavior:
- TTY: animated spinner with elapsed time, 80ms redraw cadence
- Non-TTY (CI, pipes, redirected output): single "started" + "done" lines, no animation, log-friendly
- `--quiet`: spinner suppressed entirely, only final lines

Zero new dependencies — ~150 lines in `src/util/spinner.ts`.

---

## [0.5.0] — 2026-04-25

### Fix-mode loop redesign (semantic change — see notes below)

`fix` mode now uses the **initial union scan as the writer's first to-do list** and rotates the **verifier** per iteration (instead of having each iteration's reviewer scan first and act as both pre-scanner and verifier).

**Before 0.5.0** (problems):
- Each iteration's reviewer scanned alone → writer fixed only that single reviewer's view
- Loop terminated on **single-reviewer-zero** — one lenient reader could end the loop while others still saw issues
- Initial parallel scan was a vanity baseline metric, never fed the writer

**After 0.5.0** (fixes both):
- Initial union (all readers + SAST in parallel) **is** the writer's iter-1 input — no reader's blind spots get a free pass
- Each iter: writer fixes current findings → next reader (rotation) audits with fresh eyes → that audit becomes next iter's input
- Loop only exits when **N consecutive verifiers** all see clean (full rotation), or gates fire
- All initial reviewer costs are now correctly counted toward `totalCostUSD` (was counting only the first reviewer's cost — a long-standing accounting bug)

### Reporter changes

- Markdown table columns renamed for clarity:
  - `Reviewer` → `Verifier` (the rotating reader that audits each iteration's writer output)
  - `Before` → `Findings In` (what the writer was asked to fix this iteration)
  - `After` → `Findings Out` (what the verifier saw post-writer)
  - Footnote added explaining iter 1 (initial union) vs iter 2+ (previous verifier's audit)
- JSON `per_iteration` adds new fields (`verifier`, `findings_in`, `findings_out`, `findings_resolved`) while keeping old field names (`reviewer`, `findings_found`, `findings_severity`) as aliases for backward compatibility

### Trigger

A real run on a Sonnet-generated tutorial app where iter-1 anthropic-haiku reported "0 findings" → loop terminated → final verification (all 3 readers parallel) revealed 6 issues openai+gemini saw. Single-reader-zero is no longer a sufficient termination signal.

### Migration

No config changes required — your existing `.secure-review.yml` works as-is. Just upgrade and run:

```bash
npm install --save-dev secure-review@latest
npx secure-review fix ./src
```

Output table headers will look different, but the JSON evidence schema is backward-compatible (additive only).

### Known issue surfaced during validation

When `writer = anthropic / claude-sonnet-4-6` is used via the local `llm-proxy` (Claude Max routing), the writer's response often doesn't parse as JSON → `Writer failed: No parseable JSON in model response`. The 0.5.0 loop logic itself is fine; the writer just doesn't produce file changes for that combination. Workaround: switch `writer.model` to `gpt-4o-mini` or `claude-haiku-4-5` until this is fixed in 0.5.1.

---

## [0.4.0] — 2026-04-25

### `init` asks for writer provider + free-form model name

Previously, `init` silently defaulted the writer to `gpt-4o-mini` because OpenAI was the cheapest enabled provider. For a tool studying AI-generated code, this is a model-quality choice that the user should make consciously — not a hidden default.

- New "Writer" section in interactive `init`: pick provider, then type any model name (free-form text accepted)
- Default writer is now `anthropic / claude-sonnet-4-6` — strong reasoning, good for fixing AI-generated code
- Up-front notice tells the user every model name in the generated YAML is just a string and can be edited later
- Generated YAML has explanatory comments on writer + reader blocks
- Validates the chosen writer provider is in the enabled set; errors out with a clear message if not
- `WRITER_MODEL_DEFAULTS` and `READER_MODEL_DEFAULTS` exposed as exported constants

---

## [0.3.5] — 2026-04-25

- Auto-load `.env` from CWD via `process.loadEnvFile` (Node 20.12+) — no more manual `set -a; source .env; set +a`

## [0.3.4] — 2026-04-25

- `init` output hints that models in `.secure-review.yml` are editable (e.g. switch to stronger models for stronger audits)

## [0.3.3] — 2026-04-25

- `--version` reads our own `package.json` via `import.meta.url` (was reading the user's CWD `package.json`)

## [0.3.1] — 2026-04-25

- Removed leaked llm-proxy question from `init` (it's a private dev workflow, not for public users)

## [0.3.0] — 2026-04-25

- `secure-review init` subcommand — interactive scaffold for `.secure-review.yml` + `.env`

## [0.2.x] — 2026-04-25

- Initial public publish to npm
- `prepare` script so installing from GitHub builds `dist/` on the user's machine

## [0.1.0] — 2026-04-24

- First public release
- Multi-model security review with rotating fix loop
- GitHub Action with line-anchored PR comments
- SAST integration (semgrep + eslint + npm-audit)
- Diff-aware filtering for PR comments (`c55d17a`)
- Exponential-backoff retry for transient provider errors (`f46ba78`)
- Writer NUL/control-char sanitization (`438e3ef`)
- 4-strategy JSON extractor with jsonrepair fallback (`0b524ca`)
