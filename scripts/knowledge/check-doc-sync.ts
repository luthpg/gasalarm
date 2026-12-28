import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

type RuleSeverity = 'REQUIRED' | 'RECOMMENDED' | 'CHECK_IF_SPEC_CHANGED';

interface SyncRule {
  id: string;
  severity: RuleSeverity;
  match: (file: string) => boolean;
  targets: string[];
}

const RULES: SyncRule[] = [
  {
    id: 'public-api',
    severity: 'REQUIRED',
    match: (f) =>
      f === 'package.json' ||
      f === 'biome-manifest.json' ||
      f === 'src/index.ts' ||
      f === 'src/spec.ts',
    targets: ['README.md', '.ai/api-contract.md', '.ai/invariants.md'],
  },
  {
    id: 'core-impl',
    severity: 'RECOMMENDED',
    match: (f) =>
      f.startsWith('src/estree/') ||
      f.startsWith('src/biome/') ||
      f === 'scripts/generate-biome-plugins.ts',
    targets: ['.ai/architecture.md', '.ai/patterns.md'],
  },
  {
    id: 'build-config',
    severity: 'REQUIRED',
    match: (f) =>
      f === 'tsconfig.json' ||
      f === 'tsdown.config.ts' ||
      f === 'biome.json' ||
      f === 'vitest.config.ts',
    targets: ['.ai/invariants.md', '.ai/pitfalls/packaging-and-types.md'],
  },
  {
    id: 'tests',
    severity: 'CHECK_IF_SPEC_CHANGED',
    match: (f) => f.startsWith('tests/'),
    targets: ['.ai/testing.md'],
  },
  {
    id: 'ci-workflows',
    severity: 'REQUIRED',
    match: (f) =>
      f.startsWith('.github/workflows/') &&
      (f.endsWith('.yml') || f.endsWith('.yaml')),
    targets: ['.ai/pitfalls/workflow-ci.md'],
  },
];

const ROOT = resolve(process.cwd());

function parseArgs(argv: string[]): { base: string; ci: boolean } {
  let base = 'origin/main';
  let ci = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--ci') {
      ci = true;
    } else if (arg === '--base' && i + 1 < argv.length) {
      base = argv[i + 1];
      i++;
    } else if (arg.startsWith('--base=')) {
      base = arg.slice('--base='.length);
    }
  }
  return { base, ci };
}

function hasGitRef(ref: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd: ROOT,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function collectChangedFiles(base: string, ci: boolean): string[] {
  const files = new Set<string>();

  if (hasGitRef('HEAD') && hasGitRef(base)) {
    const diffOut = execFileSync(
      'git',
      ['diff', '--name-only', '--no-renames', `${base}...HEAD`],
      { cwd: ROOT, encoding: 'utf8' },
    );
    for (const line of diffOut.split(/\r?\n/)) {
      const trimmed = line.trim().replaceAll('\\', '/');
      if (trimmed !== '') {
        files.add(trimmed);
      }
    }
  } else if (ci) {
    console.log(
      `Doc-sync note: base ref '${base}' or HEAD not found; checking working tree status only.`,
    );
  }

  if (!ci || !hasGitRef('HEAD') || !hasGitRef(base)) {
    const statusOut = execFileSync(
      'git',
      ['status', '--porcelain=v1', '-uall'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    for (const line of statusOut.split(/\r?\n/)) {
      if (line.length < 4) {
        continue;
      }
      let pathPart = line.slice(3).trim();
      if (pathPart.startsWith('"') && pathPart.endsWith('"')) {
        pathPart = pathPart.slice(1, -1);
      }
      if (pathPart !== '') {
        files.add(pathPart.replaceAll('\\', '/'));
      }
    }
  }

  return Array.from(files).sort();
}

function main(): void {
  const { base, ci } = parseArgs(process.argv.slice(2));
  const changedFiles = collectChangedFiles(base, ci);

  if (changedFiles.length === 0) {
    console.log('Doc-sync check passed: no changed files detected.');
    return;
  }

  const changedSet = new Set(changedFiles);
  let hasMissingRequired = false;

  console.log(`Doc-sync check: inspecting ${changedFiles.length} file(s).`);

  for (const rule of RULES) {
    const matched = changedFiles.filter((f) => rule.match(f));
    if (matched.length === 0) {
      continue;
    }
    const missingTargets = rule.targets.filter((t) => !changedSet.has(t));
    if (missingTargets.length === 0) {
      console.log(
        `  [OK] ${rule.id} (${rule.severity}): targets synced (${rule.targets.join(', ')})`,
      );
      continue;
    }

    const prefix = rule.severity === 'REQUIRED' ? '[WARN]' : '[INFO]';
    console.log(
      `  ${prefix} ${rule.id} (${rule.severity}): changed [${matched.slice(0, 3).join(', ')}${matched.length > 3 ? ', ...' : ''}] -> review/update: ${missingTargets.join(', ')}`,
    );

    if (rule.severity === 'REQUIRED') {
      hasMissingRequired = true;
    }
  }

  if (ci && hasMissingRequired) {
    console.error(
      'Doc-sync check failed in CI mode: one or more REQUIRED target docs were not updated.',
    );
    process.exit(1);
  }

  console.log(
    hasMissingRequired
      ? 'Doc-sync check completed with REQUIRED reminders (review before commit/PR).'
      : 'Doc-sync check passed.',
  );
}

main();
