#!/usr/bin/env node
/**
 * bootstrap.mjs — 技能套件跨平台一键挂载与环境自检入口
 * 零依赖（仅 Node.js 内置模块），支持 Windows / macOS / Linux。
 *
 * 用法：
 *   node scripts/bootstrap.mjs install [--target <skills-dir>] [--copy] [--sync-workbuddy] [--replace]
 *   node scripts/bootstrap.mjs doctor  [--json]
 *   node scripts/bootstrap.mjs init-project --target <dir> [--kind mv3|web|cli] [--name "名称"]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SUITE_ROOT = path.resolve(__dirname, '..');
const SKILLS_SRC = path.join(SUITE_ROOT, 'skills');
const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';

const SUITE_SKILLS = [
  'cybernetic-tool-dev',
  'page-field-reverse-engineering',
  'chrome-mv3-jsdom-testing',
  'regression-guard-falsification',
];

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      o[k] = (argv[i + 1] && !argv[i + 1].startsWith('--')) ? argv[++i] : true;
    } else o._.push(a);
  }
  return o;
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function sameResolvedPath(a, b) {
  try {
    return fs.realpathSync(a).toLowerCase() === fs.realpathSync(b).toLowerCase();
  } catch (_) {
    return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  }
}

function mountSkillsTo(targetRoot, opts = {}) {
  fs.mkdirSync(targetRoot, { recursive: true });
  console.log(`\n== 挂载技能套件 -> ${targetRoot.replace(/\\/g, '/')} ==`);

  for (const name of SUITE_SKILLS) {
    const src = path.join(SKILLS_SRC, name);
    const dst = path.join(targetRoot, name);
    if (!fs.existsSync(path.join(src, 'SKILL.md'))) {
      console.error(`  [ERROR] 套件源目录缺少 ${name}/SKILL.md`);
      process.exit(1);
    }

    let dstStat = null;
    try { dstStat = fs.lstatSync(dst); } catch (_) {}

    if (dstStat) {
      if (dstStat.isSymbolicLink() && sameResolvedPath(src, dst)) {
        console.log(`  [OK]   ${name} (已挂载并指向当前仓库)`);
        continue;
      }
      if (!opts.replace) {
        console.log(`  [SKIP] ${name} 目标已存在 (${dst.replace(/\\/g, '/')})；如需备份并替换为本套件版本请加 --replace`);
        continue;
      }
      if (dstStat.isSymbolicLink()) {
        fs.unlinkSync(dst);
      } else {
        const bak = `${dst}.bak-${Date.now()}`;
        fs.renameSync(dst, bak);
        console.log(`  [BAK]  已将原目录无损备份至 ${bak.replace(/\\/g, '/')}`);
      }
    }

    if (opts.copy) {
      copyDirRecursive(src, dst);
      console.log(`  [COPY] ${name} -> 已复制`);
    } else {
      try {
        fs.symlinkSync(src, dst, IS_WIN ? 'junction' : 'dir');
        console.log(`  [LINK] ${name} -> ${IS_WIN ? 'Junction' : 'Symlink'} 挂载成功`);
      } catch (e) {
        copyDirRecursive(src, dst);
        console.log(`  [COPY] ${name} -> 链接受限 (${e.code || e.message})，已自动降级为目录复制`);
      }
    }
  }
}

function runSubScript(relScript, forwardArgs) {
  const scriptPath = path.join(SKILLS_SRC, 'cybernetic-tool-dev', 'scripts', relScript);
  const r = spawnSync(process.execPath, [scriptPath, ...forwardArgs], { stdio: 'inherit', windowsHide: true });
  process.exit(r.status == null ? 1 : r.status);
}

function main() {
  const raw = process.argv.slice(2);
  const argv = parseArgs(raw);
  const cmd = argv._[0] || 'doctor';

  if (cmd === 'doctor') {
    runSubScript('env-doctor.mjs', raw.slice(1));
    return;
  }

  if (cmd === 'init-project') {
    runSubScript('init-scaffold.mjs', raw.slice(1));
    return;
  }

  if (cmd === 'install') {
    const primaryTarget = argv.target ? path.resolve(String(argv.target)) : path.join(HOME, '.agents', 'skills');
    mountSkillsTo(primaryTarget, { copy: !!argv.copy, replace: !!argv.replace });

    const wbSkills = path.join(HOME, '.workbuddy-ai', 'skills');
    if (argv['sync-workbuddy']) {
      mountSkillsTo(wbSkills, { copy: !!argv.copy, replace: !!argv.replace });
    }

    console.log('');
    runSubScript('env-doctor.mjs', []);
    return;
  }

  console.log('用法:');
  console.log('  node scripts/bootstrap.mjs install [--target <dir>] [--copy] [--sync-workbuddy] [--replace]');
  console.log('  node scripts/bootstrap.mjs doctor  [--json]');
  console.log('  node scripts/bootstrap.mjs init-project --target <dir> [--kind mv3|web|cli] [--name "名称"]');
}

main();
