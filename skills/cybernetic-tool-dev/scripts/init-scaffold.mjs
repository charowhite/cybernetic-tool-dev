#!/usr/bin/env node
/**
 * init-scaffold.mjs — 为新工具项目一键生成工程控制论标准化骨架
 * 零依赖；默认只创建缺失文件，不覆盖已有文件（传 --force 才覆盖）。
 *
 * 用法：
 *   node init-scaffold.mjs --target <dir> [--kind mv3|web|cli] [--name "工具名称"] [--force]
 */

import fs from 'node:fs';
import path from 'node:path';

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

function writeIfMissing(root, rel, content, force) {
  const abs = path.join(root, rel);
  if (fs.existsSync(abs) && !force) {
    console.log(`  [SKIP] 已存在: ${rel}`);
    return false;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  console.log(`  [NEW]  ${rel}`);
  return true;
}

function buildAgentsMd(name, kind) {
  const isMv3 = kind === 'mv3';
  return `# AGENTS.md — ${name} · 开发规范（总体设计部）

> 每次接到开发要求时，必须先按「开工顺序」核对基线并阅读本规范，再动手改动代码。

## 开工顺序（三步，不可跳）

1. **读 \`docs/项目交接与续做指引.md\` §1.1 交接块** —— 对齐当前分支、基线 commit（与 \`git rev-parse --short HEAD\` 核对）与下一条命令。
2. **读 \`docs/项目交接与续做指引.md\` §9 环境排雷**。
3. **阅读本文件对应约束**。会话结束或中断前，必须用空白模板**整块替换**重写交接块 §1.1。

**协作铁律**：除根因明确的已知 bug 修复外，一切需求一律**「先只读侦察 → 复述需求 → 分组标缺口（写明决定什么）+ 自洽选择题 → 用户确认后再编码」**。

---

## 1. 工程控制论核心约束

1. **脊柱-器官解耦**：95% 业务逻辑必须放在 \`src/lib/<feature>.js\` 纯模块；入口/后台（如 ${isMv3 ? '`src/background/background.js`' : '`src/index.js`'}）保持薄转发壳。共享脊柱文件改动集中到功能分支最后一个 commit。
2. **可观性先行**：未通过只读探针实证外部 DOM / API / 鉴权契约前，严禁猜测字段名或签名逻辑；严格区分弱派生信号与权威状态判据。
3. **读写物理隔离**：只读查询与写操作必须走不同消息/命令通道；未知枚举向安全侧坍缩（\`query\` / \`failed\`）；写操作默认先幂等前检、单条验证后再批量放行。
4. **版本可追溯**：版本号同步写入 \`VERSION\`${isMv3 ? ' 与 `manifest.json`' : ''}，变更计入 \`CHANGELOG.md\`（fix 必写根因）。判据：用户多出一件以前做不到的新事 → **MINOR+1**；既有能力增强/加开关/修 bug → **PATCH+1**。功能分支内禁改版本三件套。
5. **仓库与文件卫生**：启用 \`.gitattributes\`（\`* -text\`）；显式列路径 \`git add\`（禁用 \`git add -A\` 与 \`git rm\`）；分支名一律不含斜杠（如 \`feat-1-core\`）。
${isMv3 ? `6. **MV3 硬约束**：严禁任何内联 \`<script>\` 与内联 \`on*=\` 事件；所有显隐统一使用 \`el.hidden = true/false\` 且样式表顶部必带 \`[hidden] { display: none !important; }\`；序列化注入函数必须 100% 自包含（零外部闭包）。\n` : ''}
## 2. 测试与门禁（四留四砍）

- 提交前必跑：\`node tools/line.js check\`。
- 回归测试只写四层高价值断言：① 纯函数归一与存量默认值迁移矩阵；② 跨边界串联断言（${isMv3 ? '`detach(fn)` 输出直喂后台解析函数' : '生产者输出直喂消费者输入'}）；③ 关键读写分流与关闭重开持久化；④ 3~5 条核心安全不变量的变异测试（\`finally\` 校验 SHA-256 还原）。
- 严禁编写与 \`line.js\` 重复的登记点 grep、正则数函数内标识符次数、纯文案/类名逐字断言或焊死 JSON 键序的字符串全等断言。
`;
}

function buildHandoffMd(name, rootPosix, today) {
  return `# ${name} — 项目交接与续做指引（AI 无关 / 抗中断）

> \`AGENTS.md\` = **不变规范与铁律**；本文件 = **当前状态向量与未竟事项**。两边不重复、不互抄。

---

## 1. 交接块（CURRENT HANDOFF）

### 1.1 当前状态（截至 ${today}）

| 字段 | 值 |
|---|---|
| **更新时间** | ${today} |
| **更新者** | init-scaffold |
| **当前版本** | \`v0.1.0\`（初始化骨架） |
| **所在分支** | \`main\` |
| **基线 commit** | 待首次提交后填入 |
| **工作树状态** | 初始化待提交 |
| **外部备份** | 待首次发版后建立 \`../_backup/repo.git\` |

**进行中的需求**：项目骨架初始化完成，待确认首个业务功能需求与 M0 探针计划。

**已完成**
- [x] 生成双轨文档、零依赖机械门禁 \`tools/line.js\` 与基础目录骨架

**未完成 / 阻塞项**
- [ ] 待用户确认首个功能需求范围（卡在需求对齐）

**下一条要执行的命令**

\`\`\`bash
cd "${rootPosix}"
node tools/line.js check
\`\`\`

**本次会话关键决策与踩坑**
- 启用 \`.gitattributes\` (\`* -text\`) 保证跨平台字节一致。

---

### 1.2 空白模板（每次会话收尾用本模板**整块替换** §1.1，禁止增量追加）

\`\`\`markdown
### 1.1 当前状态（截至 YYYY-MM-DD）

| 字段 | 值 |
|---|---|
| **更新时间** | YYYY-MM-DD |
| **更新者** | <Agent> |
| **当前版本** | \`vX.Y.Z\` |
| **所在分支** | \`<branch>\` |
| **基线 commit** | \`<sha>\` — \`<subject>\` |
| **工作树状态** | 干净 / 未提交文件清单 |
| **外部备份** | \`<项目外裸库路径>\` |

**进行中的需求**：…

**已完成**
- [x] …

**未完成 / 阻塞项**
- [ ] …（卡在谁身上）

**下一条要执行的命令**

~~~bash
cd "${rootPosix}"
git status --short && cat VERSION && git log --oneline -3
node tools/line.js check
~~~

**本次会话关键决策与踩坑**
- …
\`\`\`

---

## 9. 环境排雷记录

- **Git 分支名禁含斜杠**：统一用 \`feat-1-xxx\`，规避 Windows PortableGit 斜杠分支不建 ref 的幻影分支陷阱。
- **Git 路径参数统一正斜杠 \`C:/...\`**：避免 \`/c/...\` 被二次转换到 \`C:\\c\\...\`。
- **发版后立即向项目目录外裸库 \`git push --mirror\`**：防止本机外部进程损坏 \`.git/objects\`。
`;
}

function buildGatekeeperJs(kind) {
  return `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CONFIG = {
  kind: '${kind}',
  srcDir: 'src',
  versionFiles: ['VERSION', 'CHANGELOG.md'],
  manifestFile: ${kind === 'mv3' ? "'manifest.json'" : 'null'},
  forbiddenPrefixes: ['页面结构文件/', 'raw-captures/', '.workbuddy-ai/'],
};

function gitOk(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? (r.stdout || '').trim() : null;
}

const ROOT = gitOk(['rev-parse', '--show-toplevel']) || process.cwd();
let FAILS = 0, WARNS = 0;
const ok = (m) => console.log('  [OK]   ' + m);
const warn = (m) => { WARNS++; console.log('  [WARN] ' + m); };
const fail = (m) => { FAILS++; console.log('  [FAIL] ' + m); };
const esc = (s) => s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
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

function stripCommentsAndStrings(t) {
  let out = '', i = 0, n = t.length;
  while (i < n) {
    const c = t[i], d = t[i + 1];
    if (c === '/' && d === '/') { const j = t.indexOf('\\n', i); i = j < 0 ? n : j; }
    else if (c === '/' && d === '*') { const j = t.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; }
    else if (c === "'" || c === '"' || c === '\`') {
      const q = c; i++;
      while (i < n && t[i] !== q) i += t[i] === '\\\\' ? 2 : 1;
      i++;
    } else { out += c; i++; }
  }
  return out;
}

function checkModuleRefs() {
  const IMPORT_RE = /import\\s*(?:\\{([^}]*)\\})?\\s*[^;]*?from\\s*['"]([^'"]+)['"]/gs;
  const files = walk(path.join(ROOT, CONFIG.srcDir), ['.js', '.mjs']);
  const src = new Map(files.map((f) => [path.resolve(f), fs.readFileSync(f, 'utf8')]));
  const exportsOf = new Map();
  for (const [f, t] of src) {
    const names = new Set();
    for (const re of [/^export\\s+(?:async\\s+)?function\\s+(\\w+)/gm, /^export\\s+(?:const|let|class)\\s+(\\w+)/gm]) {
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
        for (const part of m[1].replace(/\\/\\/[^\\n]*/g, '').split(',')) {
          const p = part.trim();
          if (p) imported.add(p.split(/\\s+as\\s+/).pop().trim());
        }
      } else {
        const ns = /^\\s*(?:\\*\\s*as\\s+(\\w+)|(\\w+))\\s+from/.exec(t.slice(m.index));
        if (ns) namespaces.add(ns[1] || ns[2]);
      }
    }
    let body = stripCommentsAndStrings(t.replace(new RegExp(IMPORT_RE.source, 'gs'), ''));
    if (namespaces.size) body = body.replace(new RegExp('\\\\b(?:' + [...namespaces].map(esc).join('|') + ')\\\\.\\\\w+', 'g'), '');
    for (const [other, names] of exportsOf) {
      if (other === f) continue;
      for (const nm of names) {
        if (!imported.has(nm) && new RegExp('\\\\b' + esc(nm) + '\\\\b').test(body)) problems.push({ file: f, name: nm, from: other });
      }
    }
  }
  return problems;
}

const branch = gitOk(['branch', '--show-current']) || 'main';
const dirty = (gitOk(['status', '--porcelain']) || '').split('\\n').filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, ''));

console.log('== 1. 分支版本三件套与黑名单路径 ==');
if (branch !== 'main') {
  for (const vf of CONFIG.versionFiles) if (dirty.includes(vf)) fail(\`分支内禁止修改 \${vf}\`);
}
const blocked = dirty.filter((f) => CONFIG.forbiddenPrefixes.some((p) => f.startsWith(p)));
blocked.length ? fail('混入禁入库路径: ' + blocked.join(', ')) : ok('路径卫生检查通过');

console.log('\\n== 2. JS 语法检查 ==');
const jsFiles = walk(path.join(ROOT, CONFIG.srcDir), ['.js', '.mjs', '.cjs']);
let bad = 0;
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) { fail(\`\${rel(f)}: \${(r.stderr || '').trim()}\`); bad++; }
}
if (!bad) ok(\`\${jsFiles.length} 个脚本语法通过\`);

if (CONFIG.kind === 'mv3') {
  console.log('\\n== 3. MV3 CSP 内联检查 ==');
  let inl = 0;
  for (const f of walk(path.join(ROOT, CONFIG.srcDir), ['.html'])) {
    const h = fs.readFileSync(f, 'utf8');
    const c = (h.match(/<script(?![^>]*\\bsrc\\s*=)[^>]*>/gi) || []).length + (h.match(/\\son(click|change|input|load|submit|error)\\s*=/gi) || []).length;
    if (c) { fail(\`\${rel(f)} 含内联脚本/事件 \${c} 处\`); inl++; }
  }
  if (!inl) ok('HTML 零内联脚本/事件');
}

console.log('\\n== 4. 跨模块未导入引用检查 ==');
const refs = checkModuleRefs();
refs.length ? refs.forEach((p) => fail(\`\${rel(p.file)} 引用了 \${p.name} 但未从 \${rel(p.from)} 导入\`)) : ok('跨模块引用一致');

if (WARNS) console.log(\`\\n提示: \${WARNS} 项 WARN\`);
process.exit(FAILS ? 1 : 0);
`;
}

function main() {
  const argv = parseArgs(process.argv.slice(2));
  if (!argv.target) {
    console.log('用法: node init-scaffold.mjs --target <dir> [--kind mv3|web|cli] [--name "工具名称"] [--force]');
    process.exit(1);
  }
  const root = path.resolve(String(argv.target));
  const kind = ['mv3', 'web', 'cli'].includes(argv.kind) ? argv.kind : 'mv3';
  const name = String(argv.name || path.basename(root));
  const force = !!argv.force;
  const today = new Date().toISOString().slice(0, 10);
  const rootPosix = root.replace(/\\/g, '/');

  console.log(`初始化工程控制论项目骨架: ${name} (${kind}) -> ${rootPosix}`);
  fs.mkdirSync(root, { recursive: true });

  writeIfMissing(root, '.gitattributes', '* -text\n', force);
  writeIfMissing(root, '.gitignore', 'node_modules/\ntmp/\n.tmp/\nraw-captures/\n页面结构文件/\n.workbuddy-ai/\n*.log\n*.mutbak\n.DS_Store\nThumbs.db\n', force);
  writeIfMissing(root, 'VERSION', '0.1.0\n', force);
  writeIfMissing(root, 'CHANGELOG.md', `# CHANGELOG\n\n## v0.1.0 — ${today}\n- feat: 初始化 ${name} 工程控制论标准骨架\n`, force);
  writeIfMissing(root, 'AGENTS.md', buildAgentsMd(name, kind), force);
  writeIfMissing(root, 'docs/项目交接与续做指引.md', buildHandoffMd(name, rootPosix, today), force);
  writeIfMissing(root, 'tools/line.js', buildGatekeeperJs(kind), force);

  if (kind === 'mv3') {
    writeIfMissing(root, 'manifest.json', JSON.stringify({
      manifest_version: 3,
      name,
      version: '0.1.0',
      description: `${name}（工程控制论标准骨架）`,
      permissions: ['storage', 'scripting', 'activeTab', 'clipboardWrite'],
      host_permissions: ['<all_urls>'],
      action: { default_popup: 'src/popup/popup.html' },
      background: { service_worker: 'src/background/background.js', type: 'module' },
    }, null, 2) + '\n', force);

    writeIfMissing(root, 'src/popup/dbg.js', `// 静默环形诊断黑匣子（MV3 CSP 外部脚本）
(function () {
  var el = document.getElementById('dbg');
  var buffer = [], shown = false, CAP = 200;
  function paint() {
    if (!el) return;
    el.hidden = !shown;
    if (shown) { el.textContent = buffer.join('\\n'); el.scrollTop = el.scrollHeight; }
  }
  window.__dbg = function (m) { buffer.push(String(m)); if (buffer.length > CAP) buffer.shift(); if (shown) paint(); };
  window.__dbgToggle = function () { shown = !shown; paint(); return shown; };
  window.__dbgBuffer = function () { return buffer.slice(); };
  window.addEventListener('error', function (e) { window.__dbg('ERR ' + (e.message || '?')); }, true);
  window.addEventListener('unhandledrejection', function (e) { window.__dbg('REJ ' + (e.reason && e.reason.message || e.reason || '?')); });
  paint();
})();\n`, force);

    writeIfMissing(root, 'src/popup/popup.css', `[hidden] { display: none !important; }\nbody { margin: 0; padding: 12px; min-width: 360px; font: 13px/1.5 system-ui, sans-serif; }\n#dbg { margin-top: 8px; padding: 6px; max-height: 120px; overflow: auto; background: #fffbe6; border: 1px solid #ffe58f; font-family: monospace; font-size: 11px; white-space: pre-wrap; }\n`, force);
    writeIfMissing(root, 'src/popup/popup.html', `<!doctype html>\n<html lang="zh-CN">\n<head>\n  <meta charset="utf-8">\n  <title>${name}</title>\n  <link rel="stylesheet" href="./popup.css">\n</head>\n<body>\n  <main id="app">${name} 已就绪</main>\n  <pre id="dbg" hidden></pre>\n  <script src="./dbg.js"></script>\n  <script type="module" src="./popup.js"></script>\n</body>\n</html>\n`, force);
    writeIfMissing(root, 'src/popup/popup.js', `import { normalizeMode } from '../lib/core.js';\nwindow.__dbg('popup boot mode=' + normalizeMode('query'));\n`, force);
    writeIfMissing(root, 'src/lib/core.js', `export function normalizeMode(mode) {\n  return mode === 'apply' ? 'apply' : 'query';\n}\n`, force);
    writeIfMissing(root, 'src/background/background.js', `import { normalizeMode } from '../lib/core.js';\nchrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {\n  const mode = normalizeMode(msg && msg.mode);\n  sendResponse({ ok: true, mode });\n  return false;\n});\n`, force);
  } else {
    writeIfMissing(root, 'src/lib/core.js', `export function normalizeMode(mode) {\n  return mode === 'apply' ? 'apply' : 'query';\n}\n`, force);
    writeIfMissing(root, 'src/index.js', `import { normalizeMode } from './lib/core.js';\nconsole.log('ready:', normalizeMode(process.argv[2]));\n`, force);
  }

  console.log(`\n✅ 骨架初始化完成。下一步可执行: cd "${rootPosix}" && node tools/line.js check`);
}

main();
