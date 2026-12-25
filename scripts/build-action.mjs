#!/usr/bin/env node
// Builds the GitHub Action bundle into dist-action/ (committed, because
// Actions run it straight from the repository).
//
// Two things ncc does not do on its own:
//   - start from an empty directory, so chunks a previous build emitted and
//     this one no longer does are not left behind;
//   - leave out the TypeScript declaration files. tsconfig asks for them for
//     the library build, the Action never reads them, and their source maps
//     record the absolute path of the machine that built them.
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-action');

rmSync(out, { recursive: true, force: true });

const ncc = join(root, 'node_modules', '@vercel', 'ncc', 'dist', 'ncc', 'cli.js');
execFileSync(process.execPath, [ncc, 'build', 'src/cli.ts', '-o', 'dist-action', '--minify', '--source-map'], {
  cwd: root,
  stdio: 'inherit',
});

function stripDeclarations(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      stripDeclarations(full);
      if (readdirSync(full).length === 0) rmdirSync(full);
    } else if (/\.d\.ts(\.map)?$/.test(entry.name)) {
      rmSync(full);
    }
  }
}
stripDeclarations(out);
