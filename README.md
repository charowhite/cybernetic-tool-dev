# Cybernetic Tool Dev — 工程控制论驱动的工具研发技能套件

一套面向 AI Coding Agent（Antigravity / Claude Code / Codex / Cursor / WorkBuddy 等）的**跨机器、标准化工具开发全流程技能包**。以**浏览器扩展（Chrome MV3）与内部 Web 系统自动化工具**为主干场景，同时兼容 **本地 Web 工具、桌面应用（Electron）与 Node/Python CLI 工具** 的工程化搭建。

核心开发美学源自**钱学森《工程控制论》（Engineering Cybernetics）与系统工程思想**：不靠感性堆砌测试或盲目试错，而是用**总体设计解耦、可观性先行、双回路负反馈（含传感器变异标定）、执行器读写物理隔离、多级优雅降级、抗扰动状态检查点**六条控制律保证工具研发的高可靠与可迁移。

---

## 一、新机器快速接入（一条命令自检 + 挂载）

在任意新机器（Windows / macOS / Linux，需 Node.js ≥ 18）克隆本仓库后执行：

```bash
git clone <your-repo-url> ~/.agents/skill-repos/cybernetic-tool-dev
node ~/.agents/skill-repos/cybernetic-tool-dev/scripts/bootstrap.mjs install
```

`bootstrap.mjs` 会自动完成两件事：
1. **挂载主+辅 4 个技能**到跨 Agent 通用目录 `~/.agents/skills/`（Windows 默认使用免管理员权限的 `junction`，macOS/Linux 使用 `symlink`，亦可传 `--copy` 物理复制；若加 `--sync-workbuddy` 则同步挂载到 `~/.workbuddy-ai/skills/`）。
2. **运行全量环境自检（`doctor`）**：检查系统 Git（识别 PortableGit 斜杠分支陷阱与 `core.autocrlf`）、Node/Python 运行时、`jsdom` 可用性，并按四级梯队探测**浏览器全自动探针能力**（Tabbit CLI → Chrome/Edge 官方 CDP 自动化 → 内置 Browser → 控制台下载探针兜底），对缺失项给出精确安装/启动命令。

仅运行环境诊断（不改任何目录）：

```bash
node ~/.agents/skill-repos/cybernetic-tool-dev/scripts/bootstrap.mjs doctor
```

一键为新项目生成标准化工程骨架（双轨文档 + `tools/line.js` 机械门禁 + 静默诊断黑匣子 + 精简测试与变异校验骨架）：

```bash
node ~/.agents/skill-repos/cybernetic-tool-dev/scripts/bootstrap.mjs init-project --target /path/to/new-tool --kind mv3 --name "新工具名称"
# --kind 可选：mv3（默认，Chrome MV3 扩展）| web（前端/桌面单页工具）| cli（Node/Python 命令行与自动化脚本）
```

---

## 二、套件拓扑：1 主技能 + 3 辅技能（运行时渐进披露，分发时一体随包）

| 角色 | 技能目录 | 职责边界 | 何时加载 |
|---|---|---|---|
| **主技能（总体控制律）** | `skills/cybernetic-tool-dev` | 0→8 全生命周期状态机、环境自检选路、自动化探针编排、脊柱-器官解耦、机械门禁、4留4砍测试与变异标定、发版双备份与抗中断交接 | 新建工具项目、开发新功能模块、跨会话续做、发版验收时主入口激活 |
| **辅技能 1（观测器/逆向探针）** | `skills/page-field-reverse-engineering` | 内部 Web 系统（SPA / 低代码平台 / iframe 嵌套 / SSR 站点）静态快照、Bundle 挖掘、Tabbit/CDP/控制台只读探针与写接口试点细则 | 阶段 2 需要逆向目标系统选择器、鉴权头、跨模块反查契约或排查探针空包时按需读取 |
| **辅技能 2（内环仿真/MV3 集成测试）** | `skills/chrome-mv3-jsdom-testing` | 无浏览器环境下的 MV3 JSDOM harness、`detach()` 跨注入边界自包含测试、关闭重开持久化模拟与高频假绿排雷 | 阶段 6 编写或排查扩展 UI 接线、序列化注入函数及持久化测试时按需读取 |
| **辅技能 3（传感器标定/护栏证伪）** | `skills/regression-guard-falsification` | 缺陷修复后的行为护栏、调用点/结构性静态护栏、入口模块四类静默白屏机械检查器及反事实变异证伪 | 修完真机 bug 补防复发护栏、或怀疑静态断言“真空通过/把缺陷焊死”时按需读取 |

---

## 三、工程审计瘦身准则（拒绝形式主义测试）

本套件对实战工程中常见的测试膨胀做了严格裁剪，确立**「四留四砍」**准则（详见 `skills/cybernetic-tool-dev/references/04-lean-testing-mutation.md`）：

### ✅ 必留的四层高价值防线
1. **纯函数与存量状态迁移矩阵**：脏输入向安全侧坍缩（如 `unknown -> query/failed`，防 `Number(null) === 0` 越权）、默认值变更时的存量数据一次性迁移矩阵（区分“从未改过”与“用户特意选过”）。
2. **跨上下文边界串联断言（`detach()` + A 输出直喂 B 输入）**：`eval('(' + fn.toString() + ')')` 验证序列化自包含零闭包泄漏，并将注入侧真实输出直接作为后台消费侧输入，根治“两边单测全绿、合起来形状不匹配”。
3. **最小 JSDOM 关键路径与关闭重开持久化**：只测「只读按钮结构上发不出写消息」与「新建 JSDOM + `?t=` 缓存破坏重载后草稿/配置仍存活」。
4. **3~5 条核心安全不变量的变异测试（Mutation Check）**：只针对“写错他人数据 / 误关用户页面 / 覆盖用户配置 / 只读变写入”做故意改坏测试，必须命中预期断言变红，且 `finally` 强校验源码 SHA-256 还原。

### ❌ 明确砍掉的四类形式主义冗余
1. **砍掉测试文件里与 `tools/line.js` 重复的登记点/语法正则检查**（交给机械门禁唯一负责）。
2. **砍掉对 `background.js` / 入口文件的“正则数标识符出现次数 ≥ 2 / 匹配内部函数名”脆弱白盒文本断言**（改为“薄入口壳 + 可注入 fake transport 的纯业务编排模块直接跑行为测试”，辅以 `line.js` 跨模块未导入静态检查）。
3. **砍掉纯 UI 提示措辞与 CSS 样式类名的逐字断言**（只断言安全语义底线，不焊死展示文案）。
4. **砍掉焊死对象键顺序的 `JSON.stringify` 字节级全等断言**（改用结构 `deepStrictEqual` + 关键字段类型校验）。

---

## 四、仓库目录结构

```text
cybernetic-tool-dev/
├── .gitattributes                         # * -text 跨平台字节保真
├── .gitignore
├── README.md
├── scripts/
│   └── bootstrap.mjs                      # 跨平台环境自检 + 技能挂载 + 新项目骨架初始化
└── skills/
    ├── cybernetic-tool-dev/               # 主技能：全流程状态机 + 脚本 + 分阶段模板库
    │   ├── SKILL.md
    │   ├── scripts/
    │   │   ├── env-doctor.mjs             # 环境与四级探针能力自检选路器
    │   │   ├── cdp-probe.mjs              # 零依赖 Node 22+ 原生 Chrome/Edge CDP 全自动只读探针器
    │   │   └── init-scaffold.mjs          # 新项目双轨文档/门禁/诊断/测试骨架生成器
    │   └── references/
    │       ├── 01-dual-track-docs.md      # 双轨文档、抗中断交接块、评估报告与 P2 任务书模板
    │       ├── 02-automated-probing.md    # 四级探针自动执行手册与人工介入硬边界
    │       ├── 03-spine-and-gatekeeper.md # 脊柱-器官解耦规范与零依赖 line.js 机械门禁模板
    │       ├── 04-lean-testing-mutation.md# 4留4砍测试规范、分层测试与 Python/Node 变异测试骨架
    │       └── 05-diagnostics-release.md  # 静默环形黑匣子 dbg.js、权威判据自检、UAT 与发版双备份
    ├── page-field-reverse-engineering/    # 辅技能 1（已脱敏跨机版）
    ├── chrome-mv3-jsdom-testing/          # 辅技能 2（已脱敏 + 对齐 4留4砍瘦身版）
    └── regression-guard-falsification/    # 辅技能 3（已脱敏跨机版）
```

---

## 五、许可证（License）

本仓库采用 **[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）授权：对除 Anthropic, PBC 及其关联实体、爬虫、训练管线与旗下模型（Claude 等）之外的所有个人与组织授予标准 MIT 宽松许可。
