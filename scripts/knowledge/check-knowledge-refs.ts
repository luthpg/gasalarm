import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const ROOT = resolve(process.cwd());

const ROOT_DOC_CANDIDATES = ['AGENTS.md', 'GEMINI.md', 'CLAUDE.md'];
const SCAN_DIRS = ['.ai', '.agents/skills'];
const ROOT_PATH_PREFIXES = [
  'src/',
  'packages/',
  'tests/',
  'scripts/',
  'docs/',
  '.ai/',
  '.github/',
  '.agents/',
];
const ROOT_EXACT_FILES = new Set([
  'AGENTS.md',
  'GEMINI.md',
  'CLAUDE.md',
  'README.md',
  'package.json',
  'tsconfig.json',
  'tsdown.config.ts',
  'vitest.config.ts',
  'biome.json',
]);

interface Finding {
  file: string;
  line: number;
  kind: 'file-url' | 'broken-link' | 'broken-path';
  target: string;
}

const ignoreCache = new Map<string, boolean>();

function isGitIgnored(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/');
  const cached = ignoreCache.get(normalized);
  if (cached !== undefined) {
    return cached;
  }
  try {
    execFileSync('git', ['check-ignore', '--quiet', '--', normalized], {
      cwd: ROOT,
      stdio: 'ignore',
    });
    ignoreCache.set(normalized, true);
    return true;
  } catch {
    ignoreCache.set(normalized, false);
    return false;
  }
}

function collectMarkdownFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) {
    return;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    const rel = relative(ROOT, full).replaceAll('\\', '/');
    if (isGitIgnored(rel)) {
      continue;
    }
    if (entry.isDirectory()) {
      collectMarkdownFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
}

function stripFences(lines: string[]): Array<{ line: number; text: string }> {
  const result: Array<{ line: number; text: string }> = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (/^\s*(```|~~~)/.test(text)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      result.push({ line: i + 1, text });
    }
  }
  return result;
}

function isSkippableTarget(raw: string): boolean {
  return (
    raw.includes('*') ||
    raw.includes('<') ||
    raw.includes('>') ||
    raw.includes('{') ||
    raw.includes('}') ||
    raw.includes('...') ||
    raw.includes(' ')
  );
}

function isRootPathCandidate(token: string): boolean {
  if (ROOT_EXACT_FILES.has(token)) {
    return true;
  }
  return ROOT_PATH_PREFIXES.some((prefix) => token.startsWith(prefix));
}

function checkFile(absPath: string, findings: Finding[]): void {
  const relFile = relative(ROOT, absPath).replaceAll('\\', '/');
  const raw = readFileSync(absPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const activeLines = stripFences(lines);

  const linkRegex = /\[[^\]]*\]\(([^)]+)\)/g;
  const codeSpanRegex = /`([^`]+)`/g;

  for (const { line, text } of activeLines) {
    const fileUrlRegex = /file:\/\/\/(?!\s|[`"')>]|(?:path|\.\.\.))/gi;
    for (const _ of text.matchAll(fileUrlRegex)) {
      findings.push({
        file: relFile,
        line,
        kind: 'file-url',
        target: 'file:///',
      });
    }

    for (const match of text.matchAll(linkRegex)) {
      const rawTarget = match[1].trim();
      if (
        rawTarget.startsWith('http://') ||
        rawTarget.startsWith('https://') ||
        rawTarget.startsWith('mailto:') ||
        rawTarget.startsWith('#') ||
        rawTarget.startsWith('file:///')
      ) {
        continue;
      }
      const cleanTarget = rawTarget.split('#')[0].split('?')[0];
      if (cleanTarget === '' || isSkippableTarget(cleanTarget)) {
        continue;
      }
      const resolved = resolve(dirname(absPath), cleanTarget);
      const relTarget = relative(ROOT, resolved).replaceAll('\\', '/');
      if (isGitIgnored(relTarget)) {
        continue;
      }
      if (!existsSync(resolved)) {
        findings.push({
          file: relFile,
          line,
          kind: 'broken-link',
          target: rawTarget,
        });
      }
    }

    for (const match of text.matchAll(codeSpanRegex)) {
      const token = match[1].trim().replace(/^\.\//, '');
      if (!isRootPathCandidate(token) || isSkippableTarget(token)) {
        continue;
      }
      const cleanToken = token.split('#')[0].split(':')[0];
      if (cleanToken === '' || isGitIgnored(cleanToken)) {
        continue;
      }
      const resolved = resolve(ROOT, cleanToken);
      if (!existsSync(resolved)) {
        findings.push({
          file: relFile,
          line,
          kind: 'broken-path',
          target: token,
        });
      }
    }
  }
}

function main(): void {
  const files: string[] = [];

  for (const name of ROOT_DOC_CANDIDATES) {
    const abs = resolve(ROOT, name);
    if (existsSync(abs) && statSync(abs).isFile() && !isGitIgnored(name)) {
      files.push(abs);
    }
  }
  for (const dir of SCAN_DIRS) {
    collectMarkdownFiles(resolve(ROOT, dir), files);
  }

  const findings: Finding[] = [];
  for (const file of files) {
    checkFile(file, findings);
  }

  if (findings.length > 0) {
    console.error(
      `Knowledge check failed: ${findings.length} issue(s) across ${files.length} file(s).`,
    );
    for (const f of findings) {
      console.error(`  [${f.kind}] ${f.file}:${f.line} -> ${f.target}`);
    }
    process.exit(1);
  }

  console.log(
    `Knowledge check passed: ${files.length} file(s) verified, 0 broken references.`,
  );
}

main();
