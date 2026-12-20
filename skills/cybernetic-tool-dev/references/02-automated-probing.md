# 02 · 四级自动化探针执行手册与人工介入硬边界

> 对应主流程：**Stage 2（P0/P1 只读探针实证）**
> 深度逆向细节（单行超长 HTML 切片、Webpack/Vite 分包接口地图提取、SSR 站点表单契约、UI 门禁 vs 服务端门禁判别）按需继续读取辅技能：`page-field-reverse-engineering`。

---

## 一、核心原则：把人工从“搬运日志”中解放出来，但严守物理安全红线

传统探针流程的最大摩擦是“生成脚本 → 用户手动开 F12 粘贴 → `copy()` 没声音或 `console.log` 在 15KB 处被截断 → 白跑两轮”。
新流程默认由 **Agent 自动驱动浏览器执行只读探针并直接落盘文件**；仅在触碰以下 **3 道硬边界** 时挂起交由人工完成：

### 三条不可逾越的人工介入硬边界
1. **认证与反自动化门禁**：目标系统未登录、SSO 跳转、短信/扫码 2FA、CAPTCHA/Turnstile 验证码。**Agent 严禁尝试破解或绕过任何验证码与访问控制**——探测到受保护接口返回非 JSON/登录页时，立即暂停并请用户在已打开的可见浏览器窗口中登录，登录完成后由 Agent 续跑只读探针。
2. **未知不可逆写接口的首次采样**：对业务状态有副作用的按钮（提交/审核/分配/作废），Agent **不得自动盲点**。正确做法：Agent 自动在目标页挂好跨帧网络监听钩子，随后提示用户在测试单据上手动操作 1 次（或由用户提供明确可写的 UAT 测试单号并授权点击 1 次），Agent 自动捕获完整请求体落盘。
3. **扩展特权页强刷与视觉终验**：`chrome://extensions` 点击重新加载、真实工具栏 Popup 弹窗视觉溢出检查，在 Stage 7 交由人工 UAT 清单闭环。

---

## 二、四级探针自动选路梯队（由 `scripts/env-doctor.mjs` 自动判定）

| 梯队 | 触发条件 | 核心优势 | 局限与注意 |
|---|---|---|---|
| **Tier 1 · Tabbit CLI** | 本机已安装 `tabbit-cli` 且 `diagnose` 在线 | 直接复用用户日常已登录标签页，免二次登录；内置 `nodejs` 可直接 `require('fs').writeFileSync` 落盘 | Tabbit 走扩展桥、**不暴露 CDP 端口**（外部 CDP 工具挂不上去） |
| **Tier 2 · Chrome/Edge 官方 CDP** | 无 Tabbit，但本机装有 Chrome / Edge（或已配 `chrome-devtools-mcp` / Playwright） | 零第三方浏览器依赖；用 `scripts/cdp-probe.mjs`（Node 22 原生 `fetch`+`WebSocket`，零 npm 包）即可在网络层无损抓包与跨帧求值 | Chrome 136+ 禁止在默认日常 Profile 开调试端口，需用独立持久化 `--user-data-dir`（首次登录一次后永久保持会话） |
| **Tier 3 · IDE 内置 Browser** | 宿主 Agent 环境自带 `browser` 子代理 | 开箱即用，支持可视化观察与 DOM 读取 | 沙箱与宿主隔离，落盘需经代理返回 |
| **Tier 4 · 控制台文件下载探针** | 隔离内网机 / 无任何可控浏览器 | 100% 环境兼容 | 需用户按 F12 粘贴一次；**必须内置 `Blob` `.txt` 自动下载**防控制台截断 |

---

## 三、Tier 1：Tabbit CLI 全自动只读探针模板

```bash
# Windows: "$LOCALAPPDATA/Tabbit/LocalAgent/bin/tabbit-cli.exe"
# macOS/Linux: "$HOME/.local/bin/tabbit-cli"
TABBIT="<env-doctor 探测出的 tabbit-cli 路径>"

# 1. 列出当前可用标签页，锁定目标系统 tabId（注意记录 stderr 的 TABBIT_PLAYWRIGHT_INSTANCE）
"$TABBIT" diagnose

# 2. 认领目标标签页并执行跨帧只读取证，直接用 fs 写盘绕过 stdout 截断
# ⚠️ 每次调用必须换新的 --request-id（复用旧 ID 只会回放缓存，不执行代码！）
"$TABBIT" nodejs --task "ro-contract-probe" --claim tab:<TAB_ID> --request-id "probe-$(date +%s)" <<'JS'
const fs = require('node:fs');
const frames = page.frames().map((f) => ({ name: f.name(), url: f.url() }));

// 在所有同源业务帧执行只读 DOM / 全局 SDK 勘测
const frameReports = [];
for (const f of page.frames()) {
  if (!f.url() || f.url().startsWith('about:')) continue;
  try {
    const info = await f.evaluate(() => ({
      href: location.href,
      hasPlatformAjax: !!(window['nc-lightapp-front'] && window['nc-lightapp-front'].ajax),
      appItems: Array.from(document.querySelectorAll('[fieldid$="_app-item"]'))
        .slice(0, 60)
        .map((el) => ({ fieldid: el.getAttribute('fieldid'), text: (el.textContent || '').trim().slice(0, 40) })),
      formFields: Array.from(document.querySelectorAll('input,select,textarea'))
        .slice(0, 80)
        .map((el) => ({ id: el.id, name: el.name, type: el.type, hasVal: !!el.value }))
    }));
    frameReports.push(info);
  } catch (e) {
    frameReports.push({ url: f.url(), err: String(e && e.message || e) });
  }
}

fs.mkdirSync('tmp', { recursive: true });
fs.writeFileSync('tmp/probe-snapshot.json', JSON.stringify({ at: new Date().toISOString(), frames, frameReports }, null, 2), 'utf8');
return { ok: true, frameCount: frames.length, saved: 'tmp/probe-snapshot.json' };
JS

# 3. 抓首屏/操作触发的网络请求（Node 侧监听，页面 reload 也不会丢！）
"$TABBIT" nodejs --task "ro-contract-probe" --request-id "net-$(date +%s)" <<'JS'
const fs = require('node:fs');
const recs = [];
const onResp = async (res) => {
  const ct = (res.headers()['content-type'] || '');
  if (!/json|text|javascript|html/i.test(ct)) return;
  let body = '';
  try { body = (await res.text()).slice(0, 8000); } catch (_) {}
  recs.push({ url: res.url(), status: res.status(), method: res.request().method(), postData: (res.request().postData() || '').slice(0, 4000), ct, body });
};
page.on('response', onResp);
try {
  await page.reload({ waitUntil: 'networkidle', timeout: 15000 }).catch(() => {});
} finally {
  page.off('response', onResp);
}
fs.writeFileSync('tmp/probe-network.json', JSON.stringify(recs, null, 2), 'utf8');
return { captured: recs.length, saved: 'tmp/probe-network.json' };
JS

# 4. 收尾释放标签页（严禁用 --discard，保留用户标签页！）
"$TABBIT" finish --task "ro-contract-probe"
```

---

## 四、Tier 2：Chrome / Edge 官方 CDP 全自动探针（零 npm 依赖）

当新机器未安装 Tabbit 时，无需强迫用户安装第三方浏览器，直接用本技能自带的 **`scripts/cdp-probe.mjs`**（基于 Node 22+ 原生 `fetch` 与 `WebSocket` 直连 Chrome DevTools Protocol）：

```bash
# 1. 启动带独立持久化调试 Profile 的 Chrome 或 Edge（首次运行请用户在弹出的浏览器登录一次目标系统，后续会话自动复用）
node ./scripts/cdp-probe.mjs launch --url "https://erp.internal.example/"

# 2. 查看当前调试浏览器中的所有标签页与 frame 状态
node ./scripts/cdp-probe.mjs tabs

# 3. 对匹配 URL 关键字的标签页执行只读 DOM/全局状态快照并写入 JSON
node ./scripts/cdp-probe.mjs dom --match "erp.internal.example" --out "tmp/cdp-dom.json"

# 4. 挂网络层无损监听 N 秒（自动捕获所有子帧的 XHR/fetch 请求体与响应体，零入库过滤！）
node ./scripts/cdp-probe.mjs sniff --match "erp.internal.example" --seconds 20 --out "tmp/cdp-network.json"

# 5. 在目标页（或指定匹配正则的同源子帧）执行自定义只读 JS 探针文件并落盘返回值
node ./scripts/cdp-probe.mjs eval --match "erp.internal.example" --frame-match "billsearch" --script "tmp/my-ro-probe.js" --out "tmp/cdp-eval.json"
```

> 若主机已配置官方 **`chrome-devtools-mcp`** 或项目装有 **`playwright`**（`chromium.connectOverCDP('http://127.0.0.1:9222')`），亦可直接复用上述 `launch` 拉起的 `9222` 持久化会话。

---

## 五、Tier 4：控制台探针兜底骨架（全量入库 + 自动下载 `.txt` + 本地必先自检）

当必须在隔离环境下请用户手贴控制台时，**严禁在入库阶段按猜测关键词过滤，严禁靠 `console.log` 回传长报文**：

```js
/* 只读跨帧全量抓包探针（粘贴到顶层工作台 Console）
 * 产出用法：操作页面后执行 __probe.urls() 浏览，或直接 __probe.dl() 下载完整 JSON 文件回传！
 */
(function () {
  var TAG = '__probe';
  var MAX_RECS = 300;
  var MAX_LEN = 8000;
  var state = window[TAG] = { at: Date.now(), href: location.href, recs: [], frames: [] };

  function pushRec(src, method, url, reqBody, respBody, frameHref) {
    var reqStr = String(reqBody == null ? '' : reqBody).slice(0, MAX_LEN);
    var key = String(method || 'GET') + ' ' + String(url) + ' ' + reqStr.slice(0, 200);
    for (var i = 0; i < state.recs.length; i++) {
      if (state.recs[i]._k === key) return;
    }
    if (state.recs.length >= MAX_RECS) state.recs.shift();
    state.recs.push({
      idx: state.recs.length, _k: key, t: Date.now(), src: src,
      frame: frameHref, method: method || 'GET', url: String(url),
      req: reqStr, resp: String(respBody == null ? '' : respBody).slice(0, MAX_LEN)
    });
    console.log('· [探针收#' + (state.recs.length - 1) + '] ' + src + ' ' + url);
  }

  function hookWindow(w) {
    try {
      if (!w || w.__probeHooked) return;
      w.__probeHooked = true;
      var fh = w.location.href;
      state.frames.push(fh);

      // ① 平台级 SDK（按目标系统扩展，如 nc-lightapp-front.ajax）
      var la = w['nc-lightapp-front'];
      if (la && typeof la.ajax === 'function' && !la.ajax.__wrapped) {
        var rawAjax = la.ajax;
        var wrapped = function (cfg) {
          var origOk = cfg && cfg.success;
          if (cfg) {
            cfg.success = function (res) {
              try { pushRec('sdk', cfg.type || 'POST', cfg.url, JSON.stringify(cfg.data), JSON.stringify(res), fh); } catch (_) {}
              if (typeof origOk === 'function') return origOk.apply(this, arguments);
            };
          }
          return rawAjax.apply(this, arguments);
        };
        wrapped.__wrapped = true;
        la.ajax = wrapped;
      }

      // ② XMLHttpRequest
      var X = w.XMLHttpRequest;
      if (X && X.prototype && !X.prototype.open.__wrapped) {
        var oOpen = X.prototype.open, oSend = X.prototype.send;
        X.prototype.open = function (m, u) { this.__pi = { m: m, u: u }; return oOpen.apply(this, arguments); };
        X.prototype.open.__wrapped = true;
        X.prototype.send = function (b) {
          var self = this, info = this.__pi || {};
          this.addEventListener('load', function () {
            try { pushRec('xhr', info.m, info.u, typeof b === 'string' ? b : '', self.responseText, fh); } catch (_) {}
          });
          return oSend.apply(this, arguments);
        };
      }

      // ③ fetch（必须 clone，绝不消费原响应流）
      if (typeof w.fetch === 'function' && !w.fetch.__wrapped) {
        var oFetch = w.fetch;
        var wFetch = function (input, init) {
          var u = typeof input === 'string' ? input : (input && input.url) || '';
          var m = (init && init.method) || 'GET';
          var b = (init && init.body && typeof init.body === 'string') ? init.body : '';
          return oFetch.apply(this, arguments).then(function (res) {
            try { res.clone().text().then(function (txt) { pushRec('fetch', m, u, b, txt, fh); }).catch(function () {}); } catch (_) {}
            return res;
          });
        };
        wFetch.__wrapped = true;
        w.fetch = wFetch;
      }
    } catch (_) { /* 跨域 iframe 安全跳过 */ }
  }

  function scanAll(root) {
    hookWindow(root);
    try {
      var list = root.document.querySelectorAll('iframe');
      for (var i = 0; i < list.length; i++) {
        if (list[i].contentWindow) scanAll(list[i].contentWindow);
      }
    } catch (_) {}
  }

  scanAll(window);
  var timer = setInterval(function () { scanAll(window); }, 2500);
  setTimeout(function () { clearInterval(timer); }, 60000);

  state.scan = function () { scanAll(window); return state.frames.length; };
  state.urls = function (kw) {
    return state.recs
      .filter(function (r) { return !kw || r.url.indexOf(kw) >= 0; })
      .map(function (r) { return '#' + r.idx + ' [' + r.src + '] ' + r.method + ' ' + r.url; });
  };
  state.find = function (kw) {
    return state.recs
      .filter(function (r) { return r.url.indexOf(kw) >= 0 || r.req.indexOf(kw) >= 0 || r.resp.indexOf(kw) >= 0; })
      .map(function (r) { return { idx: r.idx, url: r.url, reqPreview: r.req.slice(0, 200), respPreview: r.resp.slice(0, 200) }; });
  };
  state.dump = function (i) { return state.recs[i] || null; };
  state.dl = function (filename) {
    var blob = new Blob([JSON.stringify({ href: state.href, at: state.at, frames: state.frames, recs: state.recs }, null, 2)], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || ('probe-' + Date.now() + '.json');
    document.body.appendChild(a);
    a.click();
    a.remove();
    console.log('✅ 已触发浏览器下载完整探针文件，共 ' + state.recs.length + ' 条记录');
  };
  console.log('✅ 跨帧只读探针已挂载（覆盖 ' + state.frames.length + ' 个同源帧）。操作页面后执行 __probe.dl() 下载结果文件！');
})();
```

### 交付用户手跑前的三条铁律
1. **非 ASCII 对象键名一律加引号**（`{ "字段★状态": 1 }`，裸写符号字符会直接 `SyntaxError` 白跑一轮）。
2. **先在本地 Node 假环境跑一遍自检**：`node --check` + `new Function('window','document','Blob','URL', src)` 注入假 XHR/fetch 断言不抛错且能收到非预设关键词 URL。
3. **交办话术写清下载动作**：直接让用户操作后运行 `__probe.dl()` 把下载的 `.json` 文件发回，不要只写 `find()`（`find()` 不含完整报文体）。

---

## 六、参数必要性与跨会话稳定性 A/B 探针设计

当需要判断抓包中的某个神秘 ID（如查询模板 `oid`、方案主键 `schemeId`）“能否省略 / 会不会过期”时：
- **V0 基线档必须使用上一次会话（最好隔天）抓到的旧硬编码值**，再顺序跑 V1（删该字段）、V2（删关联字段）。
- **一箭双雕判据**：
  - 若 V0 失败 → 当前帧找错或未登录，**停止下结论**，先修探针环境；
  - 若 V0 隔天新会话仍成功、且 V1 服务端业务层报错（如 HTTP 200 但 `success:false, message:"查询模板id为空"`）→ 同时证明 **① 该字段必需** 且 **② 该字段跨会话持久稳定，可直接定义为代码常量，无需开发复杂的运行时动态捕获层**！
