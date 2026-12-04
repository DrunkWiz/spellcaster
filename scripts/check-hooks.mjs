// Validates .kiro/hooks/*.json against the hook file format documented at
// https://kiro.dev/docs/hooks/ (schema table) and the trigger list at
// https://kiro.dev/docs/hooks/types/ (both read 2026-12-04), then checks that
// each matcher selects the intended project files and that each command maps
// to an existing npm script.
//
// This does NOT prove the hooks fire: per the docs, File Create / File Save
// triggers run in the Kiro IDE and CLI V3, not in Kiro Web sessions.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const hooksDir = join(root, '.kiro', 'hooks');
const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};

// Documented hooks[] fields (kiro.dev/docs/hooks, "full schema" table).
const HOOK_FIELDS = new Set(['name', 'description', 'trigger', 'matcher', 'action', 'timeout', 'enabled', 'confirm']);
// PascalCase trigger names used in standalone hook files.
const TRIGGERS = new Set([
  'UserPromptSubmit', 'Stop', 'SubagentStop', 'SessionStart', 'SessionEnd', 'PreCompact', 'PostCompact',
  'PreToolUse', 'PermissionRequest', 'PostToolUse', 'PostFileCreate', 'PostFileSave', 'PostFileDelete',
  'PreTaskExec', 'PostTaskExec',
]);
const FILE_TRIGGERS = new Set(['PostFileCreate', 'PostFileSave', 'PostFileDelete']);

// Intended behaviour per hook file: paths that must match and must not match.
const EXPECT = {
  'core-tests-on-change.json': {
    script: 'test:core',
    yes: ['src/core/rot.ts', 'tests/core/rot.test.ts', '/abs/repo/src/core/config.ts'],
    no: ['src/shell/render.ts', 'src/main.ts', 'tests/ui/contrast.test.ts', 'README.md'],
  },
  'core-purity-check.json': {
    script: 'check:purity',
    yes: ['src/core/gestures.ts', '/abs/repo/src/core/layout.ts'],
    no: ['tests/core/gestures.test.ts', 'src/shell/camera.ts', 'src/background.ts'],
  },
  'trademark-scan.json': {
    script: 'check:trademarks',
    yes: ['console.html', 'README.md', 'CREDITS.md', 'src/shell/hud.ts', 'public/manifest.json', 'assets/x.svg', '/abs/repo/README.md'],
    no: ['package.json', 'tests/core/rot.test.ts', 'scripts/check-dist.mjs', '.kiro/steering/product.md'],
  },
};

const problems = [];
const report = [];
const files = readdirSync(hooksDir).filter((f) => f.endsWith('.json')).sort();
for (const want of Object.keys(EXPECT)) if (!files.includes(want)) problems.push(`missing .kiro/hooks/${want}`);

for (const file of files) {
  const where = `.kiro/hooks/${file}`;
  let doc;
  try {
    doc = JSON.parse(readFileSync(join(hooksDir, file), 'utf8'));
  } catch (e) {
    problems.push(`${where}: invalid JSON (${e.message})`);
    continue;
  }
  if (doc.version !== 'v1') problems.push(`${where}: "version" must be "v1"`);
  if (!Array.isArray(doc.hooks) || doc.hooks.length === 0) {
    problems.push(`${where}: "hooks" must be a non-empty array`);
    continue;
  }
  const exp = EXPECT[file];
  doc.hooks.forEach((h, i) => {
    const at = `${where} hooks[${i}]`;
    for (const k of Object.keys(h)) if (!HOOK_FIELDS.has(k)) problems.push(`${at}: undocumented field "${k}"`);
    if (typeof h.name !== 'string' || !h.name) problems.push(`${at}: "name" is required`);
    if (!TRIGGERS.has(h.trigger)) problems.push(`${at}: unknown trigger "${h.trigger}"`);
    if (h.timeout !== undefined && !(Number.isInteger(h.timeout) && h.timeout >= 0)) problems.push(`${at}: "timeout" must be a non-negative integer (seconds)`);
    if (h.action?.type !== 'command' && h.action?.type !== 'agent') problems.push(`${at}: action.type must be "command" or "agent"`);
    if (h.action?.type === 'command' && typeof h.action.command !== 'string') problems.push(`${at}: command actions need action.command`);
    let re = null;
    if (h.matcher !== undefined) {
      try {
        re = new RegExp(h.matcher);
      } catch (e) {
        problems.push(`${at}: matcher is not a valid regex (${e.message})`);
      }
    }
    if (exp) {
      const m = /^npm run (?:--silent )?([\w:-]+)$/.exec(h.action?.command ?? '');
      if (!m || m[1] !== exp.script) problems.push(`${at}: command should be "npm run --silent ${exp.script}"`);
      else if (!scripts[exp.script]) problems.push(`${at}: npm script "${exp.script}" does not exist`);
      if (FILE_TRIGGERS.has(h.trigger) && re) {
        for (const p of exp.yes) if (!re.test(p)) problems.push(`${at}: matcher misses ${p}`);
        for (const p of exp.no) if (re.test(p)) problems.push(`${at}: matcher wrongly matches ${p}`);
      }
    }
    report.push(`${file}: ${h.trigger} → ${h.action?.command}`);
  });
}

if (problems.length) {
  console.error(`check-hooks: FAILED\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
console.log(`check-hooks: ${report.length} hook definitions match the documented v1 format and intended paths.\n  ${report.join('\n  ')}`);
