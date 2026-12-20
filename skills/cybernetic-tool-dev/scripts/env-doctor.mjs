#!/usr/bin/env node
/**
 * env-doctor.mjs — 跨平台主机工具链、四级自动化探针与主辅技能挂载自检器
 * 零第三方依赖（仅使用 Node.js 内置模块）。
 *
 * 用法：
 *   node env-doctor.mjs [--json]
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SUITE_ROOT = path.resolve(__dirname, '..', '..', '..');
const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

const REQUIRED_SKILLS = [
  'cybernetic-tool-dev',
  'page-field-reverse-engineering',
  'chrome-mv3-jsdom-testing',
  'regression-guard-falsification',
];

function runCmd(bin, args, timeout = 4000) {
  try {
    const r = spawnSync(bin, args, { encoding: 'utf8', timeout, windowsHide: true });
    if (r.error) return { ok: false, err: r.error.message };
    return {
      ok: r.status === 0,
      status: r.status,
      stdout: (r.stdout || '').trim(),
      stderr: (r.stderr || '').trim(),
    };
  } catch (e) {
    return { ok: false, err: String(e && e.message ? e.message : e) };
  }
}

function httpGetLocalJson(port, urlPath, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(
      { hostname: '127.0.0.1', port, path: urlPath, agent: false, timeout: timeoutMs },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          try { resolve({ ok: res.statusCode === 200, data: JSON.parse(raw) }); }
          catch (_) { resolve({ ok: false }); }
        });
      }
    );
    req.on('error', () => resolve({ ok: false }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false }); });
  });
}

function findFirstExisting(candidates) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

function whichBin(name) {
  const cmd = IS_WIN ? 'where.exe' : 'which';
  const r = runCmd(cmd, [name]);
  if (!r.ok || !r.stdout) return null;
  return r.stdout.split(/\r?\n/)[0].trim() || null;
}

function detectGit() {
  const sysWinGit = IS_WIN ? findFirstExisting([
    'C:/Program Files/Git/cmd/git.exe',
    'C:/Program Files (x86)/Git/cmd/git.exe',
  ]) : null;
  const pathGit = whichBin('git');
  const chosen = sysWinGit || pathGit;
  if (!chosen) {
    return { ok: false, path: null, version: null, warnings: ['未检测到 git，请先安装 Git。'] };
  }
  const ver = runCmd(chosen, ['--version']);
  const ac = runCmd(chosen, ['config', '--get', 'core.autocrlf']);
  const warnings = [];
  if (IS_WIN && pathGit && /PortableGit|workbuddy/i.test(pathGit)) {
    warnings.push(`默认 PATH 中的 git 为内置 PortableGit (${pathGit})，存在斜杠分支名不建 ref 与 git rm 误删目录风险；建议显式调用系统 Git: ${sysWinGit || '安装 Git for Windows'}`);
  }
  if ((ac.stdout || '').toLowerCase() === 'true') {
    warnings.push('全局 core.autocrlf=true，新项目务必保留 .gitattributes (* -text) 防止跨平台字节改写。');
  }
  return {
    ok: ver.ok,
    recommendedBin: chosen.replace(/\\/g, '/'),
    pathGit: pathGit ? pathGit.replace(/\\/g, '/') : null,
    version: ver.stdout || null,
    autocrlf: ac.stdout || 'unset',
    warnings,
  };
}

function detectTabbit() {
  const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const candidates = IS_WIN
    ? [path.join(localAppData, 'Tabbit', 'LocalAgent', 'bin', 'tabbit-cli.exe'), whichBin('tabbit-cli')]
    : [path.join(HOME, '.local', 'bin', 'tabbit-cli'), whichBin('tabbit-cli')];
  const cli = findFirstExisting(candidates);
  if (!cli) {
    return {
      available: false,
      running: false,
      cliPath: null,
      hint: '未检测到 Tabbit CLI（可选：安装 Tabbit 浏览器并在设置中开启 LocalAgent，或直接走 Tier 2 Chrome/Edge 官方 CDP 自动化）。',
    };
  }
  const diag = runCmd(cli, ['diagnose'], 5000);
  let parsed = null;
  if (diag.stdout) {
    try { parsed = JSON.parse(diag.stdout); } catch (_) {}
  }
  const running = !!(parsed && parsed.ok && parsed.controller === 'running');
  return {
    available: true,
    running,
    cliPath: cli.replace(/\\/g, '/'),
    hint: running ? 'Tabbit 在线，可直接复用已登录标签页执行全自动探针。' : 'Tabbit CLI 已安装（执行任务时启动器会自动拉起浏览器）。',
  };
}

async function detectChromeCdp() {
  const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const candidates = IS_WIN
    ? [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        path.join(localAppData, 'Google/Chrome/Application/chrome.exe'),
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      ]
    : IS_MAC
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          whichBin('google-chrome'),
          whichBin('google-chrome-stable'),
          whichBin('chromium'),
          whichBin('chromium-browser'),
          whichBin('microsoft-edge'),
        ];

  const browserBin = findFirstExisting(candidates);
  const hasNativeWs = typeof globalThis.WebSocket === 'function';
  const cdpLive = await httpGetLocalJson(9222, '/json/version');
  const cdpScript = path.resolve(__dirname, 'cdp-probe.mjs').replace(/\\/g, '/');

  return {
    available: !!(browserBin && hasNativeWs),
    browserBin: browserBin ? browserBin.replace(/\\/g, '/') : null,
    hasNativeWebSocket: hasNativeWs,
    port9222Live: cdpLive.ok,
    browserVersion: cdpLive.ok && cdpLive.data ? cdpLive.data.Browser : null,
    launchCmd: browserBin ? `node "${cdpScript}" launch` : null,
    hint: browserBin && hasNativeWs
      ? (cdpLive.ok ? 'CDP 端口 9222 已就绪，可直接运行 cdp-probe.mjs 全自动取证。' : `可执行 node "${cdpScript}" launch 拉起持久化调试浏览器（零 npm 依赖）。`)
      : (!browserBin ? '未找到 Chrome/Edge 浏览器。' : '当前 Node 版本低于 22，缺少内置全局 WebSocket（建议升级 Node >= 22 或使用 Playwright）。'),
  };
}

function detectTestPackages() {
  const probeDirs = [
    process.cwd(),
    path.join(HOME, '.agents', 'test-runtime'),
  ];
  let jsdomFrom = null;
  let playwrightFrom = null;
  for (const d of probeDirs) {
    if (!fs.existsSync(d)) continue;
    try {
      const req = createRequire(path.join(d, '_noop_.js'));
      if (!jsdomFrom) { try { req.resolve('jsdom'); jsdomFrom = d.replace(/\\/g, '/'); } catch (_) {} }
      if (!playwrightFrom) { try { req.resolve('playwright'); playwrightFrom = d.replace(/\\/g, '/'); } catch (_) {} }
    } catch (_) {}
  }
  const runtimeDir = path.join(HOME, '.agents', 'test-runtime').replace(/\\/g, '/');
  return {
    jsdomReady: !!jsdomFrom,
    jsdomFrom,
    playwrightReady: !!playwrightFrom,
    playwrightFrom,
    installHint: jsdomFrom
      ? null
      : `如需跑 MV3 JSDOM 界面集成测试，可一次性执行: mkdir -p "${runtimeDir}" && cd "${runtimeDir}" && npm init -y && npm i jsdom`,
  };
}

function detectMountedSkills() {
  const skillsRoot = path.join(HOME, '.agents', 'skills');
  const items = {};
  for (const name of [...REQUIRED_SKILLS, 'tabbit']) {
    const p = path.join(skillsRoot, name);
    const skillMd = path.join(p, 'SKILL.md');
    let state = 'missing';
    let target = null;
    if (fs.existsSync(skillMd)) {
      try {
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) {
          state = 'linked';
          target = fs.readlinkSync(p).replace(/\\/g, '/');
        } else {
          state = 'directory';
        }
      } catch (_) {
        state = 'present';
      }
    }
    items[name] = { required: REQUIRED_SKILLS.includes(name), state, path: p.replace(/\\/g, '/'), target };
  }
  const allRequiredMounted = REQUIRED_SKILLS.every((k) => items[k].state !== 'missing');
  return {
    skillsRoot: skillsRoot.replace(/\\/g, '/'),
    allRequiredMounted,
    items,
    fixCmd: allRequiredMounted ? null : `node "${path.join(SUITE_ROOT, 'scripts', 'bootstrap.mjs').replace(/\\/g, '/')}" install`,
  };
}

function detectPython() {
  for (const name of ['python', 'python3', 'py']) {
    const bin = whichBin(name);
    if (!bin) continue;
    const r = runCmd(bin, ['--version']);
    const ver = r.stdout || r.stderr;
    if (r.ok && /^Python\s+\d+/i.test(ver)) {
      return { path: bin.replace(/\\/g, '/'), version: ver.split(/\r?\n/)[0] };
    }
  }
  return { path: null, version: null };
}

async function main() {
  const asJson = process.argv.includes('--json');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const pyInfo = detectPython();
  const py = pyInfo.path;
  const pyVer = pyInfo.version;

  const git = detectGit();
  const tabbit = detectTabbit();
  const chromeCdp = await detectChromeCdp();
  const testPkgs = detectTestPackages();
  const skills = detectMountedSkills();

  let recommendedProbeTier = 'tier4-console-dl';
  if (tabbit.available) recommendedProbeTier = 'tier1-tabbit';
  else if (chromeCdp.available) recommendedProbeTier = 'tier2-chrome-cdp';

  const report = {
    at: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    runtime: {
      nodeVersion: process.version,
      nodePath: process.execPath.replace(/\\/g, '/'),
      nodeOk: nodeMajor >= 18,
      hasNativeFetch: typeof globalThis.fetch === 'function',
      hasNativeWebSocket: typeof globalThis.WebSocket === 'function',
      pythonPath: py ? py.replace(/\\/g, '/') : null,
      pythonVersion: pyVer,
    },
    git,
    probing: {
      recommendedProbeTier,
      tier1Tabbit: tabbit,
      tier2ChromeCdp: chromeCdp,
      tier4ConsoleFallback: { available: true, note: '内置 Blob 下载型控制台探针随时可用' },
    },
    testing: testPkgs,
    skills,
  };

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('============================================================');
  console.log(' Cybernetic Tool Dev — 主机环境与全自动探针能力自检报告');
  console.log('============================================================');
  console.log(`平台与运行时 : ${report.platform} | Node ${report.runtime.nodeVersion} (fetch=${report.runtime.hasNativeFetch}, WebSocket=${report.runtime.hasNativeWebSocket})`);
  console.log(`Python 环境  : ${pyVer || '未检测到（不影响纯 Node 门禁与变异测试）'}`);
  console.log(`推荐 Git     : ${git.recommendedBin || '缺失'} (${git.version || 'N/A'}, core.autocrlf=${git.autocrlf})`);
  for (const w of git.warnings) console.log(`  [WARN] ${w}`);

  console.log('\n-- 四级探针自动选路 --');
  console.log(`  当前推荐通道 : ${recommendedProbeTier}`);
  console.log(`  Tier 1 Tabbit: ${tabbit.available ? (tabbit.running ? '[在线]' : '[已安装待拉起]') : '[未安装]'} ${tabbit.hint}`);
  console.log(`  Tier 2 CDP   : ${chromeCdp.available ? (chromeCdp.port9222Live ? `[9222 已就绪: ${chromeCdp.browserVersion}]` : '[浏览器就绪，可一键拉起]') : '[不可用]'} ${chromeCdp.hint}`);

  console.log('\n-- 离线仿真依赖 --');
  console.log(`  jsdom        : ${testPkgs.jsdomReady ? `[就绪 @ ${testPkgs.jsdomFrom}]` : '[按需安装]'}`);
  if (testPkgs.installHint) console.log(`  提示         : ${testPkgs.installHint}`);

  console.log(`\n-- 通用技能目录挂载 (${skills.skillsRoot}) --`);
  for (const [name, info] of Object.entries(skills.items)) {
    const tag = info.state === 'missing' ? (info.required ? '[MISSING]' : '[OPTIONAL]') : `[OK:${info.state}]`;
    console.log(`  ${tag.padEnd(14)} ${name}${info.target ? ' -> ' + info.target : ''}`);
  }
  if (skills.fixCmd) {
    console.log(`\n  [修复命令] 执行以下命令一键挂载全部主+辅技能:\n    ${skills.fixCmd}`);
  } else {
    console.log('\n✅ 主技能与 3 个核心辅技能均已就绪，可按工程控制论全流程执行研发任务。');
  }
}

main().catch((e) => {
  console.error('[ERROR]', e && e.message ? e.message : e);
  process.exit(1);
});
