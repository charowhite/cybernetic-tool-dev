#!/usr/bin/env node
/**
 * cdp-probe.mjs — 零依赖 Chrome / Edge 官方 CDP 全自动只读探针工具
 * 仅依赖 Node.js >= 22 内置模块与原生全局 WebSocket（无需安装 Playwright / Puppeteer / npm 包）。
 *
 * 子命令：
 *   node cdp-probe.mjs launch [--port 9222] [--profile <dir>] [--url <https://...>]
 *   node cdp-probe.mjs tabs   [--port 9222]
 *   node cdp-probe.mjs dom    --match <urlSubstr> [--out tmp/cdp-dom.json] [--port 9222]
 *   node cdp-probe.mjs sniff  --match <urlSubstr> [--seconds 15] [--out tmp/cdp-network.json] [--port 9222]
 *   node cdp-probe.mjs eval   --match <urlSubstr> (--expr "<js>" | --script <file.js>) [--out tmp/cdp-eval.json] [--port 9222]
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const eq = k.indexOf('=');
      if (eq >= 0) o[k.slice(0, eq)] = k.slice(eq + 1);
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) o[k] = argv[++i];
      else o[k] = true;
    } else o._.push(a);
  }
  return o;
}

/** 直连 127.0.0.1，显式绕过任何系统 HTTP_PROXY 环境变量 */
function cdpHttpJson(port, urlPath, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { hostname: '127.0.0.1', port: Number(port), path: urlPath, agent: false, timeout: timeoutMs },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 200)}`));
          try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('CDP HTTP 请求超时')); });
  });
}

function findBrowserBin() {
  const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const list = IS_WIN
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
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];

  for (const c of list) {
    if (!c) continue;
    if (c.includes('/') || c.includes('\\')) {
      if (fs.existsSync(c)) return c;
    } else {
      const r = spawnSync('which', [c], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
    }
  }
  return null;
}

class CdpSession {
  constructor(wsUrl) {
    if (typeof globalThis.WebSocket !== 'function') {
      throw new Error('当前 Node 版本缺少全局 WebSocket，请使用 Node.js >= 22。');
    }
    this.wsUrl = wsUrl;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }

  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch (_) {}
        reject(new Error(`连接 CDP WebSocket 超时: ${this.wsUrl}`));
      }, timeoutMs);

      ws.addEventListener('open', () => { clearTimeout(timer); resolve(this); });
      ws.addEventListener('error', (err) => { clearTimeout(timer); reject(new Error(`WebSocket 错误: ${err && err.message ? err.message : 'connect failed'}`)); });
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(String(ev.data)); } catch (_) { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(`${msg.error.message} (${msg.error.code})`));
          else res(msg.result);
        } else if (msg.method && this.handlers.has(msg.method)) {
          for (const fn of this.handlers.get(msg.method)) {
            try { fn(msg.params || {}); } catch (_) {}
          }
        }
      });
    });
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  send(method, params = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 调用超时: ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { if (this.ws) this.ws.close(); } catch (_) {}
  }
}

function writeOut(outFile, payload) {
  const txt = JSON.stringify(payload, null, 2);
  if (outFile) {
    const abs = path.resolve(outFile);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, txt, 'utf8');
    console.log(`✅ 已写入探针产物: ${abs} (${Buffer.byteLength(txt)} bytes)`);
  } else {
    console.log(txt);
  }
}

async function pickTarget(port, match) {
  const list = await cdpHttpJson(port, '/json/list');
  const pages = list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!match) return pages[0] || null;
  const hit = pages.find((t) => (t.url && t.url.includes(match)) || (t.title && t.title.includes(match)));
  if (!hit) {
    const avail = pages.map((p) => `  - [${p.title}] ${p.url}`).join('\n');
    throw new Error(`未找到匹配 "${match}" 的标签页。当前已打开:\n${avail || '  (空)'}`);
  }
  return hit;
}

async function cmdLaunch(argv) {
  const port = Number(argv.port || 9222);
  try {
    const live = await cdpHttpJson(port, '/json/version', 1200);
    console.log(`✅ CDP 端口 ${port} 已在线 (${live.Browser})，直接复用现有调试浏览器。`);
    return;
  } catch (_) {}

  const bin = argv.bin || findBrowserBin();
  if (!bin) throw new Error('未找到 Chrome 或 Edge，可通过 --bin 指定可执行文件路径。');

  const profileDir = path.resolve(argv.profile || path.join(HOME, '.agents', 'chrome-probe-profile'));
  fs.mkdirSync(profileDir, { recursive: true });

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (argv.url) args.push(String(argv.url));

  const child = spawn(bin, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();

  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const v = await cdpHttpJson(port, '/json/version', 1000);
      console.log(`✅ 已拉起持久化调试浏览器: ${v.Browser}`);
      console.log(`   Profile 目录 : ${profileDir}（首次登录后会话将持久保存）`);
      console.log(`   CDP 端点     : http://127.0.0.1:${port}`);
      return;
    } catch (_) {}
  }
  throw new Error(`浏览器已启动，但在 ${port} 端口等待 CDP 就绪超时。`);
}

async function cmdTabs(argv) {
  const port = Number(argv.port || 9222);
  const list = await cdpHttpJson(port, '/json/list');
  const pages = list
    .filter((t) => t.type === 'page')
    .map((t) => ({ id: t.id, title: t.title, url: t.url }));
  writeOut(argv.out, { port, count: pages.length, pages });
}

function flattenFrames(tree, out = []) {
  if (!tree || !tree.frame) return out;
  out.push({
    id: tree.frame.id,
    parentId: tree.frame.parentId || null,
    name: tree.frame.name || '',
    url: tree.frame.url,
    securityOrigin: tree.frame.securityOrigin,
  });
  for (const ch of tree.childFrames || []) flattenFrames(ch, out);
  return out;
}

const RO_DOM_INSPECT_EXPR = `(() => ({
  href: location.href,
  title: document.title,
  cookieNames: document.cookie ? document.cookie.split(';').map(s => s.trim().split('=')[0]).filter(Boolean) : [],
  localStorageKeys: (() => { try { return Object.keys(localStorage).slice(0, 60); } catch (_) { return []; } })(),
  scripts: Array.from(document.querySelectorAll('script[src]')).slice(0, 80).map(s => s.src),
  forms: Array.from(document.querySelectorAll('form')).slice(0, 20).map(f => ({
    action: f.getAttribute('action') || '',
    method: (f.getAttribute('method') || 'GET').toUpperCase(),
    fields: Array.from(f.querySelectorAll('input,select,textarea')).slice(0, 60).map(e => ({
      tag: e.tagName.toLowerCase(), id: e.id, name: e.name, type: e.type || ''
    }))
  })),
  fields: Array.from(document.querySelectorAll('input,select,textarea,[datatype],[fieldid]')).slice(0, 120).map(e => ({
    tag: e.tagName.toLowerCase(),
    id: e.id || '',
    name: e.getAttribute('name') || '',
    datatype: e.getAttribute('datatype') || '',
    fieldid: e.getAttribute('fieldid') || '',
    label: (e.getAttribute('placeholder') || e.getAttribute('aria-label') || '').slice(0, 40)
  }))
}))()`;

async function evalInFrame(cdp, frameId, expression) {
  const world = await cdp.send('Page.createIsolatedWorld', { frameId, worldName: 'ro_probe_world', grantUniveralAccess: false });
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    contextId: world.executionContextId,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    return { error: res.exceptionDetails.text || 'evaluate exception' };
  }
  return res.result ? res.result.value : null;
}

async function cmdDom(argv) {
  const port = Number(argv.port || 9222);
  const target = await pickTarget(port, argv.match);
  if (!target) throw new Error('当前没有可探测的页面标签。');
  const cdp = await new CdpSession(target.webSocketDebuggerUrl).connect();
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const treeRes = await cdp.send('Page.getFrameTree');
    const frames = flattenFrames(treeRes.frameTree);
    const frameSnapshots = [];
    for (const f of frames) {
      if (!f.url || f.url.startsWith('about:')) continue;
      try {
        const snap = await evalInFrame(cdp, f.id, RO_DOM_INSPECT_EXPR);
        frameSnapshots.push({ frameId: f.id, url: f.url, snapshot: snap });
      } catch (e) {
        frameSnapshots.push({ frameId: f.id, url: f.url, error: e.message });
      }
    }
    writeOut(argv.out, { at: new Date().toISOString(), target: { title: target.title, url: target.url }, frames, frameSnapshots });
  } finally {
    cdp.close();
  }
}

async function cmdSniff(argv) {
  const port = Number(argv.port || 9222);
  const seconds = Math.min(120, Math.max(2, Number(argv.seconds || 15)));
  const target = await pickTarget(port, argv.match);
  if (!target) throw new Error('当前没有可监听的页面标签。');

  const cdp = await new CdpSession(target.webSocketDebuggerUrl).connect();
  const byId = new Map();
  const finished = [];

  try {
    await cdp.send('Network.enable', { maxPostDataSize: 16384 });

    cdp.on('Network.requestWillBeSent', (p) => {
      if (!p.request || /^data:/i.test(p.request.url)) return;
      byId.set(p.requestId, {
        requestId: p.requestId,
        frameId: p.frameId || null,
        type: p.type || '',
        method: p.request.method,
        url: p.request.url,
        headers: p.request.headers || {},
        postData: (p.request.postData || '').slice(0, 8000),
        status: null,
        mimeType: '',
        responseBody: '',
      });
    });

    cdp.on('Network.responseReceived', (p) => {
      const rec = byId.get(p.requestId);
      if (!rec || !p.response) return;
      rec.status = p.response.status;
      rec.mimeType = p.response.mimeType || '';
      if (p.type) rec.type = p.type;
    });

    cdp.on('Network.loadingFinished', (p) => {
      if (finished.length < 300 && byId.has(p.requestId)) finished.push(p.requestId);
    });

    console.log(`⏳ 正在网络层全量监听 "${target.title}" (${seconds}s，零关键词过滤)…`);
    await new Promise((r) => setTimeout(r, seconds * 1000));

    for (const rid of finished) {
      const rec = byId.get(rid);
      if (!rec) continue;
      if (!/json|text|javascript|xml|html|form/i.test(rec.mimeType || '') && rec.type !== 'XHR' && rec.type !== 'Fetch') continue;
      try {
        const b = await cdp.send('Network.getResponseBody', { requestId: rid }, 3000);
        const txt = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : (b.body || '');
        rec.responseBody = txt.slice(0, 12000);
      } catch (_) {}
    }

    const records = [...byId.values()].slice(0, 300);
    writeOut(argv.out, {
      at: new Date().toISOString(),
      durationSeconds: seconds,
      target: { title: target.title, url: target.url },
      totalCaptured: records.length,
      records,
    });
  } finally {
    cdp.close();
  }
}

async function cmdEval(argv) {
  const port = Number(argv.port || 9222);
  const target = await pickTarget(port, argv.match);
  if (!target) throw new Error('未找到目标标签页。');
  const expr = argv.script ? fs.readFileSync(path.resolve(argv.script), 'utf8') : argv.expr;
  if (!expr) throw new Error('请通过 --expr "<js>" 或 --script <file.js> 提供只读探针表达式。');

  const cdp = await new CdpSession(target.webSocketDebuggerUrl).connect();
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    let resultValue;
    if (argv['frame-match']) {
      const treeRes = await cdp.send('Page.getFrameTree');
      const frames = flattenFrames(treeRes.frameTree);
      const hit = frames.find((f) => f.url && f.url.includes(String(argv['frame-match'])));
      if (!hit) throw new Error(`未找到 URL 含 "${argv['frame-match']}" 的子帧。可用帧: ${frames.map((f) => f.url).join(', ')}`);
      // 在主世界求值以访问页面级 SDK（如平台全局对象）
      const res = await cdp.send('Page.createIsolatedWorld', { frameId: hit.id, worldName: 'eval_probe' });
      // 若需访问页面 MAIN world 全局变量，走 Runtime.evaluate + unique context 匹配
      const ctxs = [];
      cdp.on('Runtime.executionContextCreated', (p) => { if (p.context) ctxs.push(p.context); });
      await cdp.send('Runtime.disable');
      await cdp.send('Runtime.enable');
      await new Promise((r) => setTimeout(r, 150));
      const mainCtx = ctxs.find((c) => c.auxData && c.auxData.frameId === hit.id && c.auxData.isDefault);
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: expr,
        contextId: mainCtx ? mainCtx.id : res.executionContextId,
        returnByValue: true,
        awaitPromise: true,
      });
      if (evalRes.exceptionDetails) throw new Error(evalRes.exceptionDetails.text);
      resultValue = evalRes.result ? evalRes.result.value : null;
    } else {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: true,
      });
      if (evalRes.exceptionDetails) throw new Error(evalRes.exceptionDetails.text);
      resultValue = evalRes.result ? evalRes.result.value : null;
    }
    writeOut(argv.out, { at: new Date().toISOString(), target: { title: target.title, url: target.url }, value: resultValue });
  } finally {
    cdp.close();
  }
}

async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const cmd = argv._[0];
  if (cmd === 'launch') await cmdLaunch(argv);
  else if (cmd === 'tabs') await cmdTabs(argv);
  else if (cmd === 'dom') await cmdDom(argv);
  else if (cmd === 'sniff') await cmdSniff(argv);
  else if (cmd === 'eval') await cmdEval(argv);
  else {
    console.log('用法:');
    console.log('  node cdp-probe.mjs launch [--port 9222] [--url https://...]');
    console.log('  node cdp-probe.mjs tabs   [--port 9222]');
    console.log('  node cdp-probe.mjs dom    --match <keyword> [--out tmp/cdp-dom.json]');
    console.log('  node cdp-probe.mjs sniff  --match <keyword> [--seconds 15] [--out tmp/cdp-net.json]');
    console.log('  node cdp-probe.mjs eval   --match <keyword> [--frame-match <kw>] (--expr "..." | --script f.js) [--out tmp/out.json]');
  }
}

main().catch((e) => {
  console.error('[CDP-PROBE ERROR]', e && e.message ? e.message : e);
  process.exit(1);
});
