---
name: chrome-mv3-jsdom-testing
description: >-
  在纯 Node + JSDOM 无浏览器环境下对 Chrome MV3 扩展（Popup / 独立配置单页 / 共享纯模块 / 序列化注入函数）进行高信噪比回归测试与排雷：含「四留四砍」测试经济学准则、最小 MV3 JSDOM 桩件、`detach()` 自包含注入仿真、跨边界端到端串联断言、新建 JSDOM 模拟关闭重开持久化、存量默认值迁移矩阵及高频假绿陷阱排查。当需要为浏览器扩展编写精简可靠的回归测试或排查“测试全绿但真机崩溃/静默失效”时按需激活。
---

# Chrome MV3 扩展高信噪比测试与假绿排雷手册

> **定位**：`cybernetic-tool-dev` 主流程 **Stage 6（内环反馈仿真与传感器标定）** 的深度辅技能。

---

## 0. 测试经济学红线：四留四砍（严禁为了测试而测试）

编写扩展测试前先过这道筛子，把维护成本砍半、把真机拦错率拉满：

### ✅ 必留的四类高价值断言
1. **纯函数归一与存量默认值迁移矩阵**：未知模式/脏状态向安全侧坍缩（`query` / `failed`）；修改已落盘配置的默认值时，覆盖 `statusUserSet × 旧默认值/自定义值` 四象限。
2. **`detach(fn)` 自包含求值 + 跨边界端到端串联**：用 `(0, eval)('(' + fn.toString() + ')')` 剥离模块闭包后运行注入函数，并**把注入函数的真实输出直接传给后台消费函数**（绝不两边各自造假数据）。
3. **最小 JSDOM 读写隔离与关闭重开持久化**：验证点【只读】与【写入】发出不同消息类型；用**全新 JSDOM 实例 + `?t=时间戳` 动态导入**验证草稿/配置跨重开存活。
4. **剥除注释且限定作用域的不变量反向断言**：如“单页与 Popup 均调用唯一纯函数，不各自手写成功判断”“`VERSION === manifest.version === CHANGELOG 首条版本`”。

### ❌ 必须砍掉的四类形式主义断言
1. **砍掉与 `tools/line.js` 重复的视图登记点/HTML 容器存在性 grep**（机械门禁已统一覆盖）。
2. **砍掉对 `background.js` 用正则数内部标识符次数（`n >= 2`）或匹配私有函数名的脆弱白盒文本测试**（漏导入由 `line.js` 静态检查拦截；后台编排逻辑应抽入纯模块注入 fake transport 真跑行为）。
3. **砍掉纯 UI 提示文案与 CSS 类名的逐字断言**（只测安全语义，不焊死界面措辞）。
4. **砍掉焊死对象键顺序的 `JSON.stringify` 字符串全等断言**（改用 `assert.deepStrictEqual` + 关键字段类型断言）。

---

## 1. 跨机器环境准备与最小 MV3 JSDOM Harness

生产代码保持零依赖；`jsdom` 统一安装在独立测试运行时目录（如 `~/.agents/test-runtime`），测试脚本通过 `createRequire` 加载（因为 Node ESM 不读取 `NODE_PATH`）：

```bash
mkdir -p ~/.agents/test-runtime && cd ~/.agents/test-runtime && npm init -y && npm i jsdom
```

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const req = createRequire(path.join(os.homedir(), '.agents', 'test-runtime', 'package.json'));
const { JSDOM } = req('jsdom');

let store = {};
const sentMessages = [];

globalThis.chrome = {
  storage: {
    local: {
      get: async (k) => {
        const keys = Array.isArray(k) ? k : (typeof k === 'string' ? [k] : Object.keys(k || {}));
        const out = {};
        for (const x of keys) if (x in store) out[x] = store[x];
        return out;
      },
      set: async (obj) => { Object.assign(store, obj); },
    },
  },
  runtime: {
    getManifest: () => ({ version: '0.1.0' }),
    onMessage: { addListener: () => {} },
    sendMessage: async (msg) => {
      sentMessages.push(msg);
      return { ok: true }; // ⚠️ 必须忠实于后端真实返回结构，勿用残缺空对象掩盖分支！
    },
  },
  tabs: { query: async () => [], create: async () => ({ id: 1 }), remove: async () => {} },
  scripting: { executeScript: async () => [] },
  windows: { create: async () => ({ id: 1 }) },
};

function bootDom(htmlRelPath, runScripts = 'outside-only') {
  const html = readFileSync(new URL(htmlRelPath, ROOT), 'utf8');
  const dom = new JSDOM(html, {
    url: 'https://app.internal.example/', // 必须为 http(s)，避免 file:// 下 Web API 受限
    runScripts,
    pretendToBeVisual: true,
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  // Node 22+ globalThis.navigator 为只读 getter，必须用 defineProperty 覆写
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async () => {} } },
    configurable: true,
  });
  return dom.window;
}
```

---

## 2. 十四个真机踩出来的假绿/假红排雷律

### 2.1 Windows 动态 `import()` 必须经 `pathToFileURL`
裸传 `C:/path/to/mod.js` 会抛 `ERR_UNSUPPORTED_ESM_URL_SCHEME`（盘符 `C:` 被误判为 URL 协议）。一律使用 `pathToFileURL(absPath).href` 或 `new URL(rel, ROOT).href`。

### 2.2 `runScripts: 'outside-only'` **不会执行 HTML 内联事件属性**
- MV3 扩展页面本身禁内联脚本，默认用 `'outside-only'` 最安全。
- 若测目标 Web 页的内容脚本（Content Script），而桩 HTML 里含有原网页的 `<button onclick="audit()">`，`'outside-only'` 下调 `.click()` **根本不会触发 `onclick`**，极易造成“状态未变 → 假绿”！需测原网页内联事件时必须显式传 `runScripts: 'dangerously'`。

### 2.3 验证「关掉 Popup 再打开」持久化的唯一有效方式
同一实例内重复调初始化函数测不出模块级私有缓存重置。必须：**保留 `store` 数据 → `bootDom()` 新建第二个 JSDOM → `await import(modHref + '?t=' + Date.now())` 破坏 ESM 缓存重新加载模块**，再断言输入框/状态恢复如初。

### 2.4 JSDOM 不计算布局：断言 `el.hidden` 属性与 DOM 挂载关系，绝不断言几何可见性
JSDOM 中 `offsetParent` 恒为 `null`、`getBoundingClientRect()` 全 0。显隐一律断言 `el.hidden === true/false`，结构一律断言“按钮挂在常驻头部容器而非折叠区内”。

### 2.5 容器 `innerHTML` 重绘后旧节点引用立即游离
点击保存/刷新触发容器重绘后，此前缓存的 `input` 变量已脱离文档树，对其赋值页面毫无反应。重绘动作后**必须重新 `document.getElementById` 取新引用**（并可顺手断言 `newInput !== oldInput` 证明确实发生了重绘）。

### 2.6 序列化注入函数必须过 `detach()` 关 + 正则传源码字符串
`chrome.scripting.executeScript({ func })` 会把函数体 `toString()` 送到目标页执行：
- 在 Node 单测里直接调用 `import { injFn }` 会带着模块作用域闭包跑通，真机必抛 `ReferenceError`。测试一律用 `const fn = (0, eval)('(' + injFn.toString() + ')')`。
- `RegExp` 实例过不了 `executeScript` 的 JSON 参数序列化，一律由调用方从唯一注册表提取 `re.source` 字符串随 `args` 传入，页内 `new RegExp(args.hrefRe)` 还原（且空串必须直接判不匹配，防无限轮询）。
- 若某段筛选逻辑被迫在注入函数内写了一份内联版，**必须为纯函数版与 `detach` 注入版各配一条诱饵行反例与变异验证**，防止改了一处漏改另一处写坏他人数据。

### 2.7 「各自绿 ≠ 组合对」：跨边界数据必须串联断言
典型真机事故：注入函数 A 已将行数据压平为 `{ pkId, code }`，而后台消费函数 B 的单测自己喂的是未压平 `{ values: { pk_id: { value } } }`——两边单测 200 项全绿，真机一跑 `row.values` 为 `undefined` 全空。**铁律：必须有一条测试将 `detach(A)` 的真实返回值直接传给 `B` 断言端到端结果**。

### 2.8 共享标志位双语义消歧（如 `skipped: true`）
当“帧不匹配跳过（失败）”与“幂等已达标跳过（成功）”都带 `skipped: true` 时，中间转发层必须以权威成功标志 `out.ok === true` 消歧（`if (out.skipped && out.ok !== true)` 才判错），严禁用弱判据一刀切改写成错误。

### 2.9 外壳就绪 ≠ 异步业务网格渲染完毕（防时序短路）
工作台顶层外壳一加载就有全局 API（如 `window.openNew`），而菜单网格（`[fieldid$="_app-item"]`）需等前端框架与多语言包异步渲染。测试必须专门构造 **`{ hasShellFn: true, gridItemCount: 0 }`** 的中间态夹具，断言注入函数返回 `{ ready: false, why: 'menu-not-rendered' }` 继续轮询，绝不短路误报“菜单不存在”。

### 2.10 修改「默认值也落盘」的配置：必测四象限迁移矩阵
即选即存的配置会把旧默认值一并写入 `storage`。改默认值必须引入 `xxxUserSet` 标记，并在测试中覆盖：
1. `userSet: false` + 旧默认字面量 ⇒ **迁移为新默认值**；
2. `userSet: false` + 其他历史业务值 ⇒ **保持不动**；
3. `userSet: true` + 旧默认字面量（用户特意选的） ⇒ **保持不动**；
4. 全新安装空对象 ⇒ **取新默认值**。
同时补一条**点主按钮数 `sentMessages.length` 增量**的集成断言，防止旧的前置非空守卫在新默认空值下把提交通路静默拦死。

### 2.11 警惕「测试沙箱比真机更贫乏」+ `try/catch` 静默吞错
被测脚本若有顶层 `try/catch` 兜底，而自定义沙箱漏提供了 `setInterval` 或 `resp.json()`，错误会被静默吞进内部日志、主数据看似正常但关键信标从未发出。**对策**：给被测探针/组件设内部错误账本 `errors[]`，在每个测试 harness 末尾强制断言 `assert.deepStrictEqual(errors, [])`。

### 2.12 多分段异步上报必须直接测「正序 vs 反序结果全等」
多来源分段写入后端/存储时，不能依赖测试桩的固定先后顺序；应绕过采集端直接按 `段A → 段B` 与 `段B → 段A` 两种顺序喂入合并层，断言最终状态完全一致且中间态不冲空已有字段。

### 2.13 只追加日志与消息队列：一律断言「本动作前后计数差/切片」
日志区与 `sentMessages` 跨用例只增不减，全文搜 `.includes(...)` 会因前序用例残留而恒真。必须在点击前记录 `const before = sentMessages.length`，动作后只对 `sentMessages.slice(before)` 做断言。

### 2.14 跨版本复用的测试严禁写死当期版本号，源码反向断言必先剥注释
- 写 `eq(ver, '0.28.1')` 会在下一次发 `0.28.2` 时无故假红；一律断言不变量：`VERSION === manifest.version` 且 `CHANGELOG.md` 首个版本标题等于 `VERSION`。
- 源码级负向断言（如“本功能区段不许手写 `status === 'ok'`”）**必须先剥除注释与字符串字面量，并按唯一特征锚点切片限定作用域**，否则代码注释里的警示语会直接触发假阳性。
