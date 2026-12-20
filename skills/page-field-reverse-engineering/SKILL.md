---
name: page-field-reverse-engineering
description: >-
  逆向内部 Web 系统（企业 ERP / 低代码后台 / Vue3・React SPA / 多层 iframe 工作台 / 传统服务端渲染站点）的页面字段选择器与接口契约。支持四条取证通道：① 静态 HTML 快照与外链 Bundle 挖掘；② Tabbit CLI 驱动已登录标签页全自动取证；③ 官方 Chrome/Edge CDP（cdp-probe.mjs / Playwright / DevTools MCP）网络层无损抓包；④ 自包含 Blob 文件下载型控制台只读探针。当需要从无文档内部系统提取稳定 DOM 选择器、定位鉴权头、实现跨模块主键反查、判读抓包日志或规划写接口试点时按需激活。
---

# 页面字段与接口契约逆向手册（跨机器通用版）

> **定位**：`cybernetic-tool-dev` 主流程 **Stage 2（可观性先行 / 探针取证）** 的深度辅技能。
> **选路优先级**：优先使用 `env-doctor.mjs` 选出的 **Agent 全自动只读通道**（Tier 1 Tabbit CLI 或 Tier 2 官方 Chrome CDP `cdp-probe.mjs`）；仅在隔离环境无自动化浏览器时降级为手贴控制台探针；已有完整页面保存存档（Ctrl+S）时优先走离线静态分析。

---

## 一、静态分析五步法（已有页面快照或可直连静态资源时）

### 第 0 步：路径与可读性只读侦察
部分传统后台（ASP.NET / JSP / 老旧内网系统）的静态 `.js` 甚至模板脚本无需会话即可读取。先用只读 `GET` 状态码做存在性侦察（全程禁发 `POST`）：
- `404`：否定候选路径；
- `302`：路径存在但需会话（看 `Location` 确认登录入口）；
- `500`（含框架堆栈）：文件存在但缺参数，堆栈类名常直接暴露模块路径；
- `200`：直接拿到内联脚本、表单字段 `id` 与按钮原生处理函数。
- **关键核查**：拿探到的**真实页面 URL 路径**与扩展 `manifest.json` 的 `content_scripts[].matches` 或白名单逐字比对——路径层级差一级是“功能写了却从未注入”的头号根因。

### 第 1 步：单行超长 HTML 切片，确认选择器四要素
企业系统保存的 HTML 常为单行数 MB 文本，直接 grep 会爆行宽。用脚本按目标样本值的字符偏移量切片打印前后上下文（前 3000 字看祖先容器、后 500 字看值节点），必须核实四件事：
1. **唯一性**：目标值在全文出现几次？出现多次时必须加业务容器限定。
2. **承载位置**：真值在文本节点、`title` 属性，还是 `input.value`？
3. **稳定业务属性**：优先锁定 `datatype="form-item:xxx"`、`fieldid="xxx"`、`data-field` 等业务属性，**绝不依赖带构建哈希的样式类名**（如 `Select--14zqtgu`）。
4. **同级噪声隔离**：检查字段容器内部是否夹着同级 `<style>` 或隐藏提示块——若有，选择器必须精确锁到内层**值容器**（如 `#widget_NAME .form-widget-content`），否则读 `textContent` 会把整段 CSS 混入结果。

### 第 2 步：枚举全页同构字段，建立预设库
编写短脚本遍历所有同构业务属性容器，一次性导出 `字段键 -> 界面标签 -> 当前样本值 -> 控件类型`，顺带识别同名标签复用与特殊非文本控件（下拉、日期、多选标签）。

### 第 3 步：从外链 JS Bundle 挖掘鉴权机制与接口归属
当 HTML 中无内联脚本时，列出 `<script src>`（先看体积，按功能分包名优先定位），检索四类特征：
- 存储键：`(localStorage|sessionStorage)\.getItem\(\s*['"]([^'"]+)['"]`
- 鉴权头：`['"]([A-Za-z_-]*(?:[Tt]oken|Authorization|satoken)[A-Za-z_-]*)['"]`
- 拦截器：`interceptors.request.use`、`withCredentials`
- **系统归属交叉验证**：在前端包内检索已知网关域名关键字；若 **0 命中**，说明目标页面属于另一套独立后端与鉴权体系，严禁想当然套用旧接口 Token。

### 第 4 步：编写提取函数（三级定位降级 + 五级取值优先级）
注入目标页执行的函数必须 **100% 自包含（零外部闭包与 import）**：
- **定位三级降级**：① 精确业务属性选择器 → ② 业务属性外层容器内搜值节点 → ③ 按界面标签文本遍历邻近值容器。
- **取值五级优先级（第 4 条最易漏）**：
  1. `input, textarea` 的 `.value`（编辑态）；
  2. 明确的值展示节点（如 `.plain-text`）；
  3. 组件库已选中项节点（如 `.select-selection-item`）；
  4. **若容器内存在未选中的下拉/日期占位节点（placeholder）→ 强制返回空串 `""`**（绝不能把“请选择…”当成业务单号抓回来！）；
  5. `textContent.trim()` 兜底。

### 第 5 步：域名白名单护栏（防后缀绕过与空白名单越权）
- 校验主机名必须使用 `host === allow || host.endsWith('.' + allow)`，防止 `evil-target.attacker.example` 绕过。
- **空白名单回落默认**：配置传入空数组或脏值时必须回落默认域名清单，严禁出现“空白名单 = 匹配任意网站”。
- **未抓到值的模板占位符一律替换为空串**（绝不把 `[单据号]` 原样拼进下游请求）。

---

## 二、全自动浏览器只读探针（Tabbit CLI 与官方 Chrome CDP）

当接口 URL、入参结构、**响应真实字段名**或跨模块权限在静态包中不可见时，优先由 Agent 自动取证。

### 通道 A：Tabbit CLI（直接复用用户已登录标签页）
1. `tabbit-cli diagnose` 查看在线标签页，固定 `TABBIT_PLAYWRIGHT_INSTANCE`。
2. **先去 `localStorage` / 状态树找 Token**：Vue/React SPA 常将 JWT 存入持久化 Store（如 `JSON.parse(localStorage.getItem('appStore')).token`），即便 `document.cookie` 全 `HttpOnly` 也能直接拿到。
3. **Node 侧监听网络 + 直接写盘**：用 `page.on('response', ...)` 在 Node 层收包（不受页面 `reload` 清空影响），并用 `require('node:fs').writeFileSync('tmp/probe.json', ...)` 直接写盘，彻底避开控制台/stdout 长度截断。每次 `nodejs` 调用必须使用全新 `--request-id`。
4. **枚举 Vite/Webpack 分包名定位“接口地图模块”**：分包文件名往往直接对应业务组件名，找到集中导出 `{ url, method, params }` 的 API 模块即可一次拿全端点。
5. **区分「UI 门禁」与「服务端门禁」**：界面显示“需完成某前置动作才解锁展示”时，实测对比“个人进度接口”（常带门禁返回空）与App自身调用的“元数据/定义详情接口”（常无门禁返回完整定义）——全程保持只读 `GET`，严禁触发提交动作。
6. 收尾执行 `finish --task <NAME>`（**不加 `--discard`**，保留用户原有标签页）。
7. **注意边界**：Tabbit 走内部扩展桥、**不暴露 TCP CDP 端口**；若需配合离线逆向分析工具，采用「Tabbit 采集落盘 → 离线静态分析」流水线，勿浪费时间探测其 CDP 端口。

### 通道 B：官方 Chrome / Edge 原生 CDP（`cdp-probe.mjs` / Playwright / DevTools MCP）
新机器无 Tabbit 时，使用主技能 `scripts/cdp-probe.mjs`（Node 22+ 原生 `WebSocket` 直连 CDP，零 npm 依赖）：
1. `node cdp-probe.mjs launch --url "https://target.internal.example/"` 启动独立持久化 `--user-data-dir` 调试窗口（若未登录，挂起请用户在窗口内完成一次登录，会话自动持久保留）。
2. `node cdp-probe.mjs sniff --match "target.internal" --seconds 20 --out "tmp/net.json"` 在 CDP 网络层无损录制所有同源/跨域子帧的请求载荷与响应正文。
3. `node cdp-probe.mjs dom --match "target.internal" --out "tmp/dom.json"` 递归拉取完整 `FrameTree` 并导出各帧表单、脚本与业务属性清单。

---

## 三、控制台探针排雷十律（隔离环境手贴兜底必读）

1. **探针绝不进正式扩展 UI**：只给控制台脚本或自动化命令，严禁擅自在工具界面加“探针按钮”。
2. **三层全挂 + 递归同源 iframe + 定时补扫**：同时包装平台 SDK（如 `la.ajax`）、`XMLHttpRequest`、`fetch`（必须 `res.clone().text()`），递归注入全部同源 `iframe` 并每 2.5 秒补扫延迟创建的子帧。
3. **严禁在入库时按猜测关键词过滤**：一律**无条件全量入库**（仅做去重与单字段长度截断），把关键词筛选留给读取函数 `urls(kw)` / `find(kw)`。入库过滤猜错一次就会产出 `0 条` 假象，浪费整轮真机操作。
4. **回传一律走 `Blob` + `a.download` 导出文件**：`copy(x)` 不打控制台日志，直接打印又会被 DevTools 在 ~15KB 处截断尾部关键帧。内置 `__probe.dl()` 一键下载 `.json`/`.txt` 是唯一可靠回传方式。
5. **动作前后双时刻跨帧采样**：待判定的动态 DOM 字段必须在动作前（`before`）与动作后（`after`）同时读取父帧与子帧并打时间戳，严禁单次启动采样为空就妄下“服务端未渲染”的结论；也可挂钩 `alert/confirm/关键 XHR` 自动延时 60ms 触发快照。
6. **响应字段名绝不按名字猜**：跨模块反查时，A 模块称 `pk_setofbook` 的主键在 B 模块查询响应里可能叫 `pk_accountingbook`——必须拿到响应真值并与已知样本逐字比对后再落代码。
7. **跨应用权限必做单点实证**：企业平台常按 `appcode + action` 鉴权（HTTP 仍回 `200`，业务体报无权限）。必须实测“能否在当前节点帧直接调跨模块接口”——这直接决定架构上是否需要后台托管临时多开对应节点页。
8. **参数必要性与稳定性合二为一做 A/B 探针**：V0 基线档故意填入**上一次会话/昨天抓到的旧参数值**，V1 省掉该参数。若 V0 跨天命中而 V1 报错，即同时证毕“参数必填 + 跨会话持久稳定可写死为常量”。
9. **调用页面原生函数前必做双重无害证明**：① 静态审计函数体与全分支无 `ajax/submit/__doPostBack`；② 运行时挂钩断言调用前后请求计数不变，并在 `finally` 中按快照恢复被其修改的按钮 `disabled` 等 DOM 状态。若核心判据字段在页面上恒为空串（零区分度），代码必须硬门禁拒绝输出常量假结论。
10. **交付手跑前必须在本地 Node 假环境自检**：非 ASCII 键名一律加引号（防 `★` 等符号触发 `SyntaxError`）；先过 `node --check` 与假 `window/XHR` 注入测试。

---

## 四、传统服务端渲染（SSR）站点识别与契约提取

不要默认所有站点都是前后端分离 SPA：
1. **双证据快速判定 SSR**：① 整轮浏览网络监控中请求全为 `document`、零 `XHR/fetch`；② 静态 JS 依赖集中在 jQuery/Bootstrap，无 API 请求封装族。命中即停止找 JSON 接口，转抽表单与路由表。
2. **抽 `<form>` 契约 + 隐藏令牌**：提取全部 `action / method / input[name,type]`，重点保留隐藏域（如 `authenticity_token`、CSRF 字段、上下文主键）。
3. **重点读内联 `<script>` 而非外链第三方库**：SSR 站点的业务校验规则、服务端校时（`ServerClock`）与字段字典几乎全在内联脚本中。
4. **保持上下文中性**：只读浏览进入过某个业务上下文（如“当前选中账套/赛程”）后，收尾必须退回中性首页，避免污染用户会话状态。

---

## 五、写接口落地铁律：先查不可逆性 → 界面单条试点 → 批量回读护航

1. **先判不可逆性**：从读接口确认状态流转是否可逆；不可逆操作必须强制加“幂等前检（已达标跳过）”。
2. **不翻压缩包盲猜写接口**：写接口常在懒加载分包且可能是 `application/x-www-form-urlencoded` 而非 JSON。直接在测试数据上挂探针抓 1 次真实界面提交，原样复刻请求头与载荷结构。
3. **单条回读试点 → 分组批量**：先跑 1 条测试单，验证“接口返回成功 **且** 重新查询回读状态确实变更”后才允许批量；批量过程保留逐单审计记录，遇会话/帧异常主动熔断中止，绝不盲刷错误请求。
