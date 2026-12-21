#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');

const repoRoot = path.resolve(__dirname, '..');
const testsDir = path.join(repoRoot, 'tests');

function discoverTestFiles(cliArgs) {
  if (cliArgs.length > 0) {
    return cliArgs.map((arg) => {
      const resolved = path.resolve(process.cwd(), arg);
      if (!fs.existsSync(resolved)) {
        throw new Error(`Test file not found: ${arg}`);
      }
      if (!resolved.endsWith('.ts') && !resolved.endsWith('.tsx')) {
        throw new Error(`Unsupported test file extension (expected .ts or .tsx): ${arg}`);
      }
      return resolved;
    });
  }

  return fs
    .readdirSync(testsDir)
    .filter((entry) => entry.endsWith('.test.ts') || entry.endsWith('.test.tsx'))
    .sort()
    .map((entry) => path.join(testsDir, entry));
}

async function main() {
  const testFiles = discoverTestFiles(process.argv.slice(2));
  if (testFiles.length === 0) {
    console.error(`No test files (*.test.ts, *.test.tsx) found in ${testsDir}`);
    process.exitCode = 1;
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dining-rewards-tests-'));

  try {
    const outfiles = [];

    for (const entryPath of testFiles) {
      const isTsx = entryPath.endsWith('.tsx');
      const stem = path.basename(entryPath, isTsx ? '.tsx' : '.ts');
      const outfile = path.join(tempDir, `${stem}${isTsx ? '.cjs' : '.mjs'}`);

      await esbuild.build(
        isTsx
          ? {
              entryPoints: [entryPath],
              bundle: true,
              platform: 'node',
              format: 'cjs',
              packages: 'external',
              jsx: 'automatic',
              outfile,
            }
          : {
              entryPoints: [entryPath],
              bundle: true,
              platform: 'node',
              format: 'esm',
              outfile,
            }
      );

      outfiles.push(outfile);
    }

    const nodeModulesPath = path.join(repoRoot, 'node_modules');
    const existingNodePath = process.env.NODE_PATH;
    const env = {
      ...process.env,
      NODE_PATH: existingNodePath
        ? `${nodeModulesPath}${path.delimiter}${existingNodePath}`
        : nodeModulesPath,
    };

    const result = spawnSync(process.execPath, ['--test', ...outfiles], {
      cwd: repoRoot,
      env,
      stdio: 'inherit',
    });

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
