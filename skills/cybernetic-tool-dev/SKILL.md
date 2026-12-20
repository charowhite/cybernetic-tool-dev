---
name: cybernetic-tool-dev
description: >-
  工程控制论（钱学森系统工程思想）驱动的工具项目开发全流程主控技能，覆盖环境自检、双轨文档与抗中断交接、四级自动化探针取证（Tabbit / Chrome 官方 CDP / 内置浏览器 / 控制台兜底）、脊柱-器官解耦编码、零依赖机械门禁、4留4砍精简分层测试与变异标定、静默黑匣子调试、字节保真发版与外部双备份。以 Chrome MV3 浏览器扩展与内部 Web 系统自动化工具为主，兼容本地 Web、桌面端与 CLI 工具搭建。当用户要求从零搭建辅助工具、为现有工具开发新功能模块、自动执行页面/接口探针、组织门禁与回归测试、或跨机器/跨会话标准化推进工具研发时使用。
---

# 工程控制论驱动的工具开发全流程（Cybernetic Tool Dev）

本技能是工具研发的**总体设计部与闭环控制器**。遵循渐进式披露原则：本文件只定义**全局控制公理、九步闭环状态机、四级探针选路与辅技能调度表**；具体模板与脚本按阶段按需读取 `references/` 或调用 `scripts/`。

---

## 一、六大工程控制论公理（全局硬约束）

1. **总体设计部与脊柱-器官解耦（Architecture & Decoupling）**
   - 文档分双轨：`AGENTS.md` 只写**不变规范与铁律**；`docs/项目交接与续做指引.md` 只写**当前状态向量（§1 交接块）与环境排雷（§9）**，严禁互相抄写导致漂移。
   - 代码分脊柱与器官：**95% 业务逻辑必须落在独立模块**（`src/lib/<feature>.js`，纯函数 + 自包含注入函数），入口/后台（如 `background.js`）压成 **<80 行薄转发壳**；共享脊柱文件（路由表、视图容器、状态白名单、导出注册表）只在功能收尾时集中一次接入。
2. **可观性先行与权威判据（Observability Before Actuation）**
   - 未通过探针实证目标系统真实 DOM/API/鉴权/跨模块权限契约前，**严禁猜字段名、猜签名或硬写业务代码**。
   - 严格区分**弱派生信号**（URL 非登录页、存在 `csrftoken`、全局外壳函数 `window.openNew` 已挂载）与**权威状态判据**（受保护接口实测返回 JSON 业务成功、菜单网格节点实际渲染条数 > 0），杜绝时序短路误判。
3. **双回路负反馈与传感器标定（Dual-Loop Feedback & Sensor Calibration）**
   - **内环（高频确定性纠偏）**：零依赖机械门禁 `tools/line.js` + 精简行为测试 + **3~5 条高危变异测试**（故意改坏源码验证断言真能在预期位置变红——**没有被证伪过的传感器等于盲飞**）。
   - **外环（真机观测纠偏）**：内置静默环形日志缓冲（`dbg.js`，缓存与显隐解耦，支持一键导出原始缓冲）+ 分步自检回显 + 精确到判据的真机 UAT 清单。
4. **执行器安全边界与读写物理隔离（Actuator Safety & Read/Write Isolation）**
   - 只读探测与写操作必须走**不同消息类型或物理隔离入口**（只读链路在结构上发不出写请求）；未知模式/脏状态一律向**安全侧坍缩**（回落 `query` / `failed`，严禁回落写或成功）。
   - 写操作执行律：**先查不可逆性 → 幂等前检（读现状，已达标则 `skipped` 不重复写）→ 单条回读试点 → 批量串行放行（单条失败跳过并汇总，不吞草稿）→ 独立 key 审计留痕**。
5. **多级冗余与优雅降级（Multi-Tier Graceful Degradation）**
   - 探针与自动化按主机能力自动降级（Tier 1 Tabbit → Tier 2 Chrome/Edge 官方 CDP/Playwright → Tier 3 内置 Browser → Tier 4 控制台文件下载探针），绝不因缺单一浏览器停摆。
   - 页面元素提取采用三级降级（稳定业务属性选择器 → 字段容器 → 标签文本匹配），空下拉框决不把 placeholder 当真值。
6. **抗扰动状态检查点（Disturbance Rejection）**
   - 将 `429 用量耗尽`、换 AI 工具、外部进程/杀软损坏 `.git` 视为常态扰动：会话结束或中断前**整块替换重写交接块**（含可直接粘贴的绝对路径下一条命令）；发版后立即向**项目目录外**的裸库执行 `--mirror` 镜像备份与快照导出；仓库启用 `.gitattributes`（`* -text`）保证跨平台字节一致。

---

## 二、阶段 00：新机器 / 新项目首轮自检（必跑）

接到任务后，先确认当前主机工具链与辅技能就绪状态（路径相对于本 `SKILL.md` 所在目录）：

```bash
node ./scripts/env-doctor.mjs
```

- **若报告辅技能未挂载**：执行套件根目录 `node ../../scripts/bootstrap.mjs install` 一键挂载主+辅 4 个技能到 `~/.agents/skills/`。
- **若为从零新建工具项目**：在需求确认后，用脚手架一键生成双轨文档、门禁、诊断与测试骨架：
  ```bash
  node ./scripts/init-scaffold.mjs --target "<新项目绝对路径>" --kind mv3 --name "<项目名>"
  # --kind 支持：mv3（浏览器扩展，默认）| web（独立前端/桌面工具）| cli（Node/Python CLI 工具）
  ```

### 主+辅技能按需唤醒路由表（渐进式加载）

| 当前所处环节 | 必读本技能参考文件 | 按需唤醒的辅技能（仅在深入该环节时读取） |
|---|---|---|
| 新项目初始化 / 需求评估 / 跨会话交接 | [01-dual-track-docs.md](./references/01-dual-track-docs.md) | — |
| 目标系统页面字段提取 / 接口与鉴权探针 | [02-automated-probing.md](./references/02-automated-probing.md) | `page-field-reverse-engineering` |
| 分支开线 / 脊柱解耦编码 / 机械门禁编写 | [03-spine-and-gatekeeper.md](./references/03-spine-and-gatekeeper.md) | `regression-guard-falsification`（补新型静态检查器时） |
| 精简分层回归测试 / 变异测试标定 | [04-lean-testing-mutation.md](./references/04-lean-testing-mutation.md) | `chrome-mv3-jsdom-testing`（MV3 DOM/注入细节）、`regression-guard-falsification`（修真机 bug 防复发时） |
| 内置黑匣子诊断 / 真机 UAT / 发版双备份 | [05-diagnostics-release.md](./references/05-diagnostics-release.md) | — |

---

## 三、开发全流程九步状态机（Stage 0 → Stage 8）

### Stage 0 · 冷启动与基线核验
1. 若项目已有 `docs/项目交接与续做指引.md`：先读 **§1.1 交接块**，核对 `git rev-parse --short HEAD` 与基线 commit（差 1~2 个纯 docs 提交属正常；不一致则以 Git 现状为准先修正交接块）。
2. 若接手被中断的任务：先执行交接块里的「下一条要执行的命令」，再读 **§9 环境排雷** 与 `AGENTS.md` 对应章节。

### Stage 1 · 需求锁定与可行性评估（未经确认不动手）
1. **强制协作律**：先做只读事实侦察 → **复述需求**（推断处标“如不符请纠正”）→ **分组列信息缺口**（每项写明“决定什么”）→ **给少量选择题并做选项间一致性检查**（防止用户选出互相矛盾的组合）→ 用户拍板后才进入开发。（*唯一例外*：根因明确的已知 bug 修复，陈述根因+方案后可直接推进。）
2. **开发评估报告**：涉及未知外部系统、跨域/鉴权或多路线权衡时，先落档 `docs/<功能>-开发评估报告.md`（模板见 [01-dual-track-docs.md](./references/01-dual-track-docs.md)），**必须单列「已排除路线与死因」**（如 CSRF Origin 403 + `SameSite=Lax` 判死后台跨域 fetch），防后人重踩。

### Stage 2 · 四级探针实证（Agent 全自动优先，严守三条人工硬边界）
按 `env-doctor.mjs` 输出的 `recommendedProbeTier` 自动选路（完整规程与命令见 [02-automated-probing.md](./references/02-automated-probing.md)）：
- **Tier 1（首选）Tabbit CLI 全自动取证**：`tabbit-cli diagnose` → `claim` 已登录目标标签页 → `nodejs` 注入跨帧只读抓取/网络监听 → `fs.writeFileSync` 直接落盘契约 JSON，收尾 `finish` 保留用户标签页。
- **Tier 2（官方生态回退）Chrome/Edge 原生 CDP 全自动取证**：若无 Tabbit，使用零依赖脚本 `node ./scripts/cdp-probe.mjs`（或已安装的 `chrome-devtools-mcp` / Playwright）连接独立持久化调试 Profile（`--user-data-dir` + `--remote-debugging-port=9222`），在网络层与多帧上下文全自动采集 DOM/API 契约落盘。
- **Tier 3（IDE 回退）内置 Browser Subagent**：驱动内置浏览器只读巡检 DOM 与网络状态。
- **Tier 4（离线/隔离网终极兜底）自包含控制台探针**：生成不进扩展 UI 的只读控制台脚本（**全量入库 + 读取时筛选 + 内置 `Blob` `.txt` 文件下载**，避开 `copy()` 静默与控制台 15KB 截断）；**交付用户前必须在本地 Node 假环境自测通过**。
- **三条不可逾越的人工介入硬边界**（触发即挂起请用户操作，绝不硬闯）：
  1. **登录态缺失 / SSO / 2FA / 验证码门禁**（严禁尝试绕过验证码或凭据网关；引导用户在可见窗口登录后续跑）；
  2. **未知不可逆写接口的首次触发**（Agent 只挂只读抓包钩子，由用户在测试单据上点一次或明确授权测试单号）；
  3. **扩展特权页真机强刷与视觉布局最终确认**（`chrome://extensions` 重载 + 已开扩展单页 `Ctrl+F5`）。
- **稳定性 A/B 必做**：验证动态参数（如查询模板 `oid`）能否省略时，**V0 基线档必须用跨天/旧会话抓到的旧值**，一次验证“字段是否必需 + 是否跨会话稳定可写死为常量”。

### Stage 3 · P2 任务书与里程碑切片
1. 探针闭环后编写 `docs/<功能>-P2开发任务书.md`，钉死：接口 URL、请求/响应真实字段名（严禁按名字猜）、幂等判据、失败语义与**明确不做清单**。
2. 按「**一里程碑一验**」推进：`M1 只读检索/预览` → `M2 单步写操作（默认先只读预览再人工确认）` → `M3+ 批量编排 / 节点页自动开合（只关扩展自己开的页，绝不误关用户原有标签页）`。

### Stage 4 · 分支隔离与脊柱-器官解耦实现
详见 [03-spine-and-gatekeeper.md](./references/03-spine-and-gatekeeper.md)：
1. **并行/分支卫生**：一功能 = 一外部 worktree（`../<项目>-wt-<短名>`）= 一条**无斜杠**分支（`feat-N-short`，规避 Windows PortableGit 斜杠幻影分支）；所有 Git 命令路径统一用 `C:/...` 正斜杠格式，**禁用 `git rm` 与 `git add -A`**。
2. **数据与状态铁律**：
   - **配置 key 与临时数据/历史记录 key 物理分离**：配置进导出注册表；草稿、上次结果、执行历史单独存 key、**不进配置导出**，且必配**条数/字节/LRU 上限**防爆存储。
   - **改持久化过的默认值必配一次性迁移**：引入 `xxxUserSet` 区分存量“从未动过”与“用户特意选过旧默认值”。
   - **列表+编辑器界面以 DOM 为唯一真相源**：赋独立归属变量 `editorItemId`，先 `syncFromDom()` 再落盘；删除前先作废归属并取消防抖，防数据串台。
   - **显隐控制唯一方式**：统一用 `el.hidden = true/false`，且每个 CSS 顶部必加 `[hidden] { display: none !important; }`。
   - **序列化注入函数完全自包含**：禁止引用模块顶层变量/import；跨边界正则通过 `args` 传 `.source` 字符串在页内还原。

### Stage 5 · 零依赖机械门禁（`tools/line.js check`）
每次提交与合并前必跑 `node tools/line.js check --view <key>`，自动拦截：
1. 功能分支误改版本三件套（`VERSION` / `CHANGELOG.md` / 清单 `version`）；
2. 误纳入黑名单/未脱敏样本目录；
3. 全量 `.js` 语法检查（`node --check`）与 MV3 CSP 内联 `<script>` / `on*=` 违规；
4. **跨模块「用了但没导入」静态引用一致性**（剥除注释与字符串后比对导出表与导入表，补齐 SW/入口层不进 Node 单测的盲区）；
5. **多登记表 key 集合一致性 + 视图登记点完整性**。

### Stage 6 · 精简分层测试（4 留 4 砍）+ 变异测试标定
严格执行**「四留四砍」**（模板与示例见 [04-lean-testing-mutation.md](./references/04-lean-testing-mutation.md)）：
- **只写四类真正拦错的测试**：① 纯函数归一化与存量迁移矩阵；② `detach(fn)` 自包含执行 + 生产者输出直喂消费者输入的跨边界串联断言；③ 最小 JSDOM 行为集成（读写消息分流 + 新建 JSDOM & `?t=` 模拟关闭重开持久化）；④ 剥除注释且限定代码区段的关键不变量反向断言（**严禁把当期版本号写死在断言里**）。
- **砍掉四类无效冗余**：不重复测 `line.js` 已覆盖的登记点；不用正则去数 `background.js` 内部标识符次数；不断言纯展示文案与 CSS 类名；不用 `JSON.stringify` 焊死无关紧要的对象键顺序。
- **传感器标定（变异测试）**：编写 3~5 条针对核心安全底线的变异（每条都能说清“坏了用户会遭遇什么事故”），验证：`锚点存在且唯一` → `关联测试套件在预期断言标签上变红` → `finally 还原源码并校验 SHA-256 100% 一致`。

### Stage 7 · 内置黑匣子诊断与真机 UAT 交付
详见 [05-diagnostics-release.md](./references/05-diagnostics-release.md)：
1. **静默环形诊断缓冲**（如 `dbg.js`）：全局捕获 `error` 与 `unhandledrejection`，平时隐藏不扰民，点击“复制诊断”从内存 `buffer` 原样导出而非读 `textContent`。
2. **连接测试先验会话再登录**：先发一条受保护只读请求做权威判据，已有效则直接报绿，绝不无条件重发登录冲掉用户现有会话；密码错误绝不自动重试防锁号。
3. **交付精简真机 UAT 验收单**：控制在 3~5 条高判别力场景（必含：只读零副作用、写操作真生效与幂等跳过、托管打开页不误关用户自有页），提醒用户重载扩展并对已开单页执行 `Ctrl+F5`。

### Stage 8 · 发版三件套、外部双备份与交接块覆写
1. **版本号铁律**：自问「用户是否因此多出一件以前做不到的新事？」—— **是 → MINOR+1**；只是把已有的事做得更稳/更可控（加开关、加配置项、改默认值、修 bug）→ **PATCH+1**；纯文档/工具脚本改动不升版。
2. **原子发版与项目外双备份**：显式列路径 `git add` → 同步提交 `VERSION` + 清单 `version` + `CHANGELOG.md`（fix 必写根因）→ `git tag vX.Y.Z` → 立即 `git push --mirror` 到**项目目录之外**的备份裸库（及远端）并导出可加载快照。
3. **收尾铁律**：用空白模板**整块替换** `docs/项目交接与续做指引.md` 的 §1.1 交接块（写清基线 commit、已完成、阻塞项卡在谁身上、以及含 `cd` 绝对路径的「下一条可执行命令」）。

---

## 四、跨工具形态兼容映射表

开发非浏览器扩展类工具时，保持上述 0→8 控制回路不变，仅替换形态层组件：

| 控制环节 | Chrome MV3 扩展（主场景） | 本地 Web / Electron 桌面工具 | Node / Python CLI 与自动化脚本 |
|---|---|---|---|
| **探针对象（Stage 2）** | 目标 Web 页 DOM / iframe / 平台 SDK / Cookie | 目标服务端 API / 本地 IPC / 渲染进程状态 | 目标 HTTP 接口 / 数据库 Schema / 文件二进制格式 |
| **脊柱 vs 器官（Stage 4）** | `popup.js`/`page.js`/`store.js` vs `src/lib/<feat>.js` | 路由表/主进程 IPC 注册表 vs 独立业务 Service | CLI 子命令注册入口（`cli.js`）vs 纯逻辑核心模块 |
| **薄外壳隔离（Stage 4）** | `background.js` 薄转发，编排逻辑入纯模块 | Electron `main.js` / HTTP Handler 薄转发 | 参数解析层薄转发，核心引擎零 I/O 硬耦合 |
| **仿真与集成测试（Stage 6）** | 纯函数 + `detach()` + 最小 JSDOM 关闭重开 | 纯函数 + 最小 DOM / IPC 契约串联测试 | 纯函数矩阵 + 临时目录真实子进程退出码/产物校验 |
| **黑匣子与发版（Stage 7/8）** | `dbg.js` 环形缓冲 + `VERSION`/`manifest.json`/`CHANGELOG` | 内存环形日志导出 + `VERSION`/`package.json`/`CHANGELOG` | `--diagnose`/`--dry-run` 结构化日志 + `VERSION`/`pyproject`/`CHANGELOG` |
