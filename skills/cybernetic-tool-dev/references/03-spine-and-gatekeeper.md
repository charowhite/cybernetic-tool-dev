# 03 · 脊柱-器官解耦规范与零依赖机械门禁（`tools/line.js`）

> 对应主流程：**Stage 4（解耦实现） / Stage 5（确定性静态门禁）**

---

## 一、脊柱-器官解耦五条硬约定（S1 ~ S5）

工具随功能增长腐化的头号原因是把所有逻辑塞进 `page.js` / `popup.js` / `background.js`。必须强制执行：

- **S1 · 器官独立（95% 代码入独立业务模块）**
  - 每个新功能建立 `src/lib/<feature>.js`，存放：数据归一化函数、请求载荷构造器、幂等判据、结果裁剪纯函数、完全自包含的页面注入函数。
  - **薄外壳原则**：`background.js`（或 CLI 入口）只做消息路由与宿主 API 适配，编排逻辑通过依赖注入（传入 `transport` / `injector`）放在纯模块中，使核心编排无需启动浏览器即可在 Node 内直测。
- **S2 · 脊柱集中末尾提交**
  - 共享脊柱文件（如导航配置 `GROUPS`、`page.html`、`popup.js`、`store.js` 白名单、`manifest.json`）在功能分支内**压到最后一个 commit**（`chore: <feature> 接入脊柱`）；多线并行时同一时刻只允许一条线进入脊柱修改窗口。
- **S3 · 版本三件套分支禁碰**
  - `VERSION`、`CHANGELOG.md`、清单 `version` 在 `feat-*` / `fix-*` 分支内**严禁修改**，只在合并回 `main` 后的集成发版提交里动一次——彻底消灭并行必冲突点。
- **S4 · 存储独立命名空间与配置/数据分离**
  - 新功能必须用专属存储 key（如 `app_<feature>_cfg`），禁止往老功能的对象里硬塞无关字段。
  - **配置 key**（进导出/导入注册表）与 **临时草稿 / 上次结果 / 执行历史 key**（不进导出，必配条数上限如 50 条或单字段 8KB + LRU 淘汰）物理分离。
- **S5 · 跨平台 Git 与工作区卫生**
  - 并行 worktree 一律建在**项目目录之外**（`../<repo>-wt-<short>`）；分支名**一律不含斜杠**（用 `feat-3-batch`，禁用 `feature/3-batch` 防 Windows PortableGit 幻影分支）。
  - 所有 Git 路径参数使用正斜杠 `C:/...`（禁用 `/c/...` 防二次路径扭曲）；**禁用 `git rm`**（防误删空父目录）与 **`git add -A`**（必须显式列路径 `git add`）。

---

## 二、前端与跨上下文实现的五条高频防坑铁律

1. **显隐控制唯一标准**：一律用 `el.hidden = true / false`，严禁混用 `el.style.display`；所有样式表顶部第一行必写：
   ```css
   [hidden] { display: none !important; }
   ```
   （否则作者样式里的 `display: flex/grid` 会盖过浏览器默认低优先级的 `[hidden]`，导致设了 `hidden` 却毫无反应。）
2. **列表 + 编辑器界面以 DOM 为唯一真相源**：
   - 给编辑器赋独立的归属变量 `editorItemId`（绝不复用会被提前改写的 `currentSelectedId`）。
   - 保存一律走 `syncFromDom()` 从当前 DOM 回读；删除/新建/导入前先取消防抖定时器并置 `editorItemId = null`。
3. **异步配置 + “只建一次”骨架闩锁必须加 `settingsReady` 门闸**：防止 `focus` / `pageshow` 事件在 `await storage.get()` 返回前抢先用默认配置把 UI 骨架锁死。
4. **序列化注入函数零外部闭包**：`chrome.scripting.executeScript({ func })` 会把函数 `toString()` 送入目标页求值，函数体内**严禁引用任何外部常量、正则对象或 helper**；动态正则通过 `args` 传 `.source` 字符串，在页内 `new RegExp(args.hrefRe)` 还原（且空串必须立即判不匹配，绝不退化为匹配任意帧）。
5. **动态节点必须用 DOM API 构建**：凡含外部返回数据或 `data-copy` 属性的卡片，一律 `document.createElement` + `textContent` / `setAttribute`，严禁 `innerHTML` 拼接未转义数据。

---

## 三、通用零依赖机械门禁模板（`tools/line.js`）

`node --check` 抓不到**“跨模块用了导出函数却漏写 `import`”**（Service Worker/入口层尤甚），单测也抓不到**“多张节点注册表漏补其中一张”**。以下零依赖脚本模板（通过顶部 `CONFIG` 适配任意 MV3 / Web / Node 工具项目）应在每次提交前运行：

```js
#!/usr/bin/env node
/**
 * 零依赖工程机械门禁 + 并行线管理脚本（Node 内置模块 + git）
 * 用法：
 *   node tools/line.js check [--view <key>] [--base main] [--hook]
 *   node tools/line.js new <short> [--type feat|fix|chore] [--num N]
 *   node tools/line.js list
 *   node tools/line.js done <short>
 *   node tools/line.js hook [--install|--uninstall]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// ==================== 按项目裁剪的顶部配置区 ====================
const CONFIG = {
  kind: 'mv3', // 'mv3' | 'web' | 'cli'
  srcDir: 'src',
  versionFiles: ['VERSION', 'CHANGELOG.md'],
  manifestFile: 'manifest.json', // CLI/Node 项目可改为 'package.json' 或 null
  forbiddenPrefixes: ['页面结构文件/', 'raw-captures/', '.workbuddy-ai/'],
  spineFiles: [
    'src/page/page.js',
    'src/popup/popup.js',
    'src/lib/store.js',
    'src/background/background.js',
    'manifest.json',
  ],
  // 可选：登记点核对规则（--view <key> 时启用，非双端项目可留空函数）
  viewChecks(root, key) {
    const rd = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), 'utf8') : '');
    const pageJs = rd('src/page/page.js');
    const pageHtml = rd('src/page/page.html');
    const pageCss = rd('src/page/page.css');
    const storeJs = rd('src/lib/store.js');
    if (!pageJs && !pageHtml) return [];
    return [
      [`page.js GROUPS 登记 feat:'${key}'`, new RegExp(`feat:\\s*['"]${key}['"]`).test(pageJs)],
      [`page.html 存在 #view-${key}`, new RegExp(`id=["']view-${key}["']`).test(pageHtml)],
      [`page.css #view-${key} 含 column+padding+overflow 三件套`, (() => {
        const blk = pageCss.split('}').find((b) => new RegExp(`#view-${key}\\b`).test(b.split('{')[0] || ''));
        return !!blk && /flex-direction:\s*column/.test(blk) && /padding\s*:/.test(blk) && /overflow\s*:\s*auto/.test(blk);
      })()],
      [`store.js KNOWN_FEATURES 含 '${key}'`, new RegExp(`KNOWN_FEATURES\\s*=\\s*\\[[^\\]]*['"]${key}['"]`).test(storeJs)],
    ];
  },
};
// ================================================================

function git(args, opts) {
  const r = spawnSync('git', args, Object.assign({ encoding: 'utf8', windowsHide: true }, opts));
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败: ${(r.stderr || r.stdout || '').trim()}`);
  return (r.stdout || '').trim();
}
function gitOk(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? (r.stdout || '').trim() : null;
}

const ROOT = git(['rev-parse', '--show-toplevel']);
let FAILS = 0, WARNS = 0;
const ok = (m) => console.log('  [OK]   ' + m);
const warn = (m) => { WARNS++; console.log('  [WARN] ' + m); };
const fail = (m) => { FAILS++; console.log('  [FAIL] ' + m); };
const head = (m) => console.log('\n== ' + m + ' ==');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (!exts || exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}

/** 剥除注释与字符串字面量，防止注释提及标识符造成假阳性 */
function stripCommentsAndStrings(t) {
  let out = '', i = 0, n = t.length;
  while (i < n) {
    const c = t[i], d = t[i + 1];
    if (c === '/' && d === '/') { const j = t.indexOf('\n', i); i = j < 0 ? n : j; }
    else if (c === '/' && d === '*') { const j = t.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; }
    else if (c === "'" || c === '"' || c === '`') {
      const q = c; i++;
      while (i < n && t[i] !== q) i += t[i] === '\\' ? 2 : 1;
      i++;
    } else { out += c; i++; }
  }
  return out;
}

/** 跨模块「用了但漏 import」静态一致性检查 */
function checkModuleRefs() {
  const IMPORT_RE = /import\s*(?:\{([^}]*)\})?\s*[^;]*?from\s*['"]([^'"]+)['"]/gs;
  const files = walk(path.join(ROOT, CONFIG.srcDir), ['.js', '.mjs']);
  const src = new Map(files.map((f) => [path.resolve(f), fs.readFileSync(f, 'utf8')]));
  const exportsOf = new Map();

  for (const [f, t] of src) {
    const names = new Set();
    for (const re of [/^export\s+(?:async\s+)?function\s+(\w+)/gm, /^export\s+(?:const|let|class)\s+(\w+)/gm]) {
      let m; while ((m = re.exec(t))) names.add(m[1]);
    }
    exportsOf.set(f, names);
  }

  const problems = [];
  for (const [f, t] of src) {
    const imported = new Set(), namespaces = new Set();
    let m;
    const re = new RegExp(IMPORT_RE.source, 'gs');
    while ((m = re.exec(t))) {
      if (!src.has(path.resolve(path.dirname(f), m[2]))) continue;
      if (m[1] != null) {
        for (const part of m[1].replace(/\/\/[^\n]*/g, '').split(',')) {
          const p = part.trim();
          if (p) imported.add(p.split(/\s+as\s+/).pop().trim());
        }
      } else {
        const ns = /^\s*(?:\*\s*as\s+(\w+)|(\w+))\s+from/.exec(t.slice(m.index));
        if (ns) namespaces.add(ns[1] || ns[2]);
      }
    }
    const dyn = /(?:const|let|var)\s+(\w+)\s*=\s*(?:await\s+)?import\s*\(\s*['"]([^'"]+)['"]/g;
    let dm; while ((dm = dyn.exec(t))) if (src.has(path.resolve(path.dirname(f), dm[2]))) namespaces.add(dm[1]);

    let body = stripCommentsAndStrings(t.replace(new RegExp(IMPORT_RE.source, 'gs'), ''));
    if (namespaces.size) {
      body = body.replace(new RegExp('\\b(?:' + [...namespaces].map(esc).join('|') + ')\\.\\w+', 'g'), '');
    }
    for (const [other, names] of exportsOf) {
      if (other === f) continue;
      for (const nm of names) {
        if (!imported.has(nm) && new RegExp('\\b' + esc(nm) + '\\b').test(body)) {
          problems.push({ file: f, name: nm, from: other });
        }
      }
    }
  }
  return problems;
}

function cmdCheck(argv) {
  const base = argv.base || 'main';
  const branch = git(['branch', '--show-current']);
  const diffFiles = branch === base ? [] : (gitOk(['diff', '--name-only', `${base}...HEAD`]) || '').split('\n').filter(Boolean);
  const dirtyFiles = (gitOk(['status', '--porcelain']) || '').split('\n').filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, ''));
  const touched = [...new Set([...diffFiles, ...dirtyFiles])];

  head(`1. 版本三件套分支保护（当前分支: ${branch}）`);
  if (branch !== base) {
    let clean = true;
    for (const vf of CONFIG.versionFiles) {
      if (touched.includes(vf)) { fail(`功能分支禁止修改 ${vf}（留给 ${base} 集成发版提交）`); clean = false; }
    }
    if (CONFIG.manifestFile && touched.includes(CONFIG.manifestFile)) {
      const patch = gitOk(['diff', `${base}...HEAD`, '--', CONFIG.manifestFile]) || '';
      if (/^[+-]\s*"version"/m.test(patch)) { fail(`功能分支禁止修改 ${CONFIG.manifestFile} 的 version`); clean = false; }
    }
    if (clean) ok('未触碰版本三件套');
  } else ok(`当前位于 ${base}，跳过分支版本限制`);

  head('2. 禁入库路径检查');
  const blocked = touched.filter((f) => CONFIG.forbiddenPrefixes.some((p) => f.startsWith(p)));
  blocked.length ? fail(`混入禁入库路径: ${blocked.join(', ')}`) : ok('无黑名单路径混入');

  head('3. JS 语法静态检查（node --check）');
  const jsFiles = walk(path.join(ROOT, CONFIG.srcDir), ['.js', '.mjs', '.cjs']);
  let badSyntax = 0;
  for (const f of jsFiles) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) { fail(`语法错误 ${rel(f)}: ${(r.stderr || '').trim()}`); badSyntax++; }
  }
  if (!badSyntax) ok(`${jsFiles.length} 个脚本语法通过`);

  if (CONFIG.kind === 'mv3') {
    head('4. MV3 CSP 内联脚本与事件检查');
    let inline = 0;
    for (const f of walk(path.join(ROOT, CONFIG.srcDir), ['.html'])) {
      const html = fs.readFileSync(f, 'utf8');
      const s = html.match(/<script(?![^>]*\bsrc\s*=)[^>]*>/gi) || [];
      const h = html.match(/\son(click|change|input|load|submit|error)\s*=/gi) || [];
      if (s.length || h.length) { fail(`${rel(f)} 存在内联脚本/事件 ${s.length + h.length} 处`); inline++; }
    }
    if (!inline) ok('HTML 零内联脚本/事件');
  }

  head('5. 跨模块引用一致性（防漏写 import 导致运行时 ReferenceError）');
  const refs = checkModuleRefs();
  if (refs.length) refs.forEach((p) => fail(`${rel(p.file)} 使用了 ${p.name} 但未从 ${rel(p.from)} 导入`));
  else ok('跨模块导出引用一致');

  if (!argv.hook && argv.view) {
    head(`6. 视图登记点核对: ${argv.view}`);
    for (const [label, hit] of CONFIG.viewChecks(ROOT, argv.view)) (hit ? ok : warn)(label);
  }

  console.log('\n' + '='.repeat(52));
  if (FAILS) { console.error(`结果: ${FAILS} 项 FAIL（${WARNS} 项 WARN）`); return 1; }
  console.log(WARNS ? `结果: 通过（含 ${WARNS} 项 WARN 待人工确认）` : '结果: 全部通过');
  return 0;
}

function cmdNew(argv) {
  const short = argv._[1];
  if (!short) throw new Error('用法: node tools/line.js new <短名> [--type feat|fix] [--num N]');
  const branch = `${argv.type || 'feat'}${argv.num ? '-' + argv.num : ''}-${short}`;
  if (branch.includes('/')) throw new Error('分支名禁止包含斜杠 /（防 Windows PortableGit 幻影分支）');
  const dir = path.join(path.dirname(ROOT), `${path.basename(ROOT)}-wt-${short}`).replace(/\\/g, '/');
  git(['worktree', 'add', dir, '-b', branch, argv.base || 'main']);
  const sha = gitOk(['rev-parse', '--verify', '--quiet', branch]);
  if (!sha) {
    spawnSync('git', ['worktree', 'remove', '--force', dir], { windowsHide: true });
    throw new Error(`幻影分支告警: ${branch} 未能建出有效 ref，已自动回滚`);
  }
  ok(`已开线 ${branch} (${sha.slice(0, 7)}) -> ${dir}`);
  return 0;
}

function parseArgs(a) {
  const o = { _: [] };
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      o[k] = (a[i + 1] && !a[i + 1].startsWith('--')) ? a[++i] : true;
    } else o._.push(a[i]);
  }
  return o;
}

const argv = parseArgs(process.argv.slice(2));
const cmd = argv._[0] || 'check';
process.exit(cmd === 'new' ? cmdNew(argv) : cmdCheck(argv));
```
