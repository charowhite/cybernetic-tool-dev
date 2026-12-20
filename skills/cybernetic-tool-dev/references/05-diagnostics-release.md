# 05 · 内置黑匣子诊断、权威自检、真机 UAT 与抗扰动发版

> 对应主流程：**Stage 7（真机诊断与 UAT） / Stage 8（发版三件套、外部双备份与交接块收尾）**

---

## 一、静默环形黑匣子（`src/popup/dbg.js` 外部脚本模板）

- **设计目标**：MV3 默认 CSP 严禁内联脚本，因此早期异常捕获必须作为第一个外链脚本加载；平时默认隐藏不遮挡界面，但内存环形缓冲区始终记录最近 200 条日志与未捕获异常。
- **关键铁律**：「复制诊断」按钮必须调用 `window.__dbgBuffer()` 读取原始内存数组，**绝不能读 `#dbg.textContent`**（面板隐藏时 DOM 未刷新，读 `textContent` 只会复制出空白）。

```js
// src/popup/dbg.js —— 首个外链脚本，零依赖静默环形黑匣子
(function () {
  var el = document.getElementById('dbg');
  var buffer = [];
  var shown = false;
  var CAP = 200;

  function paint() {
    if (!el) return;
    if (shown) {
      el.hidden = false;
      el.textContent = buffer.map(function (m) { return '[diag] ' + m; }).join('\n');
      el.scrollTop = el.scrollHeight;
    } else {
      el.hidden = true;
    }
  }

  window.__dbg = function (msg) {
    try {
      buffer.push(new Date().toISOString().slice(11, 23) + ' ' + String(msg));
      if (buffer.length > CAP) buffer.splice(0, buffer.length - CAP);
      if (shown) paint();
    } catch (_) {}
  };
  window.__dbgToggle = function () { shown = !shown; paint(); return shown; };
  window.__dbgClear = function () { buffer = []; paint(); };
  window.__dbgBuffer = function () { return buffer.slice(); };

  window.addEventListener('error', function (e) {
    var m = e.message || (e.error && e.error.message) || 'resource/script error';
    window.__dbg('ERR ' + m + ' @ ' + (e.filename || '?') + ':' + (e.lineno || '?'));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    window.__dbg('REJ ' + ((r && (r.message || r)) || 'unknown'));
  });

  paint();
})();
```

---

## 二、连接自检与会话管理四条铁律

当工具需要借用目标 Web 系统（如 SQL 审核平台、ERP 后台）的会话发请求时：

1. **只认权威判据，不信弱信号**：登录页本身也会种 `csrftoken` cookie，因此“`document.cookie` 非空 / URL 不含 `/login`”只是**弱派生信号**。权威判据必须是：**实际请求一个轻量受保护只读接口，验证 `Content-Type` 含 `application/json` 且业务状态码正常**（返回 HTML 登录页即判未登录）。
2. **「测试连接」必须先验现有会话，通过即停**：若权威判据已通过，直接标记 `connected` 返回，**严禁无条件发 `POST /login` 覆盖或冲坏用户手动登录好的有效会话**。
3. **登录后必须复检会话**：部分系统登录接口返回 `{ status: 0 }` 但因 Cookie 策略未真正建立会话；登录返回成功后必须再跑一次步骤 1 的权威只读请求确认。
4. **密码错误零自动重试 & 不主动弹窗探测**：命中密码错误 / 需要 2FA / 账号锁定立即中止（连续重试会锁死用户在网页端的主账号）；Popup 打开时只读取上次真实交互记录的连接状态（`unknown` 灰 / `connected` 绿 / `disconnected` 红），绝不在打开小窗瞬间后台偷偷拉起外部窗口。

---

## 三、高判别力真机 UAT 验收单模板（每次交付控制在 3~5 条）

代码与离线测试全绿后，向用户输出精简、可直接对照勾选的真机验收单：

```markdown
### 真机复验清单（vX.Y.Z）
> 前置动作：① `chrome://extensions` 点击本扩展「重新加载」（确保同一时刻只启用这一份副本）；② 已打开的扩展单页按 **`Ctrl+F5`** 强刷。

1. **只读通路零副作用**：输入测试单号 `<样例>` → 点击【仅查询（只读）】→ 期望返回 `<预期字段>`，且目标系统侧数据零变更、输入框单号保持不清空。
2. **托管开合不误伤自有标签页**：
   - 先关掉所有目标系统节点页 → 点执行 → 期望自动打开节点页并在跑完后**自动关闭**（不留孤儿页）；
   - 手动开着一个目标节点页 → 再点执行 → 期望日志提示「复用已开页面」，且跑完后**你手动开的那一页仍在**。
3. **写操作真生效 + 幂等跳过**（请使用 UAT/可回退测试数据）：
   - 对未达标测试单执行写入 → 目标系统刷新确认字段已变更，成功单号从待办框移除、失败单号原样保留；
   - 对同一单号再跑一次 → 期望显示「已跳过（未写数据）」，不重复发写请求。
```

---

## 四、发版三件套、项目外双备份与收尾规程

### 1. MINOR vs PATCH 唯一判据
在改版本号前先自问：**「用户是否因此多出一件以前做不到的新事？」**
- **是**（新增功能模块、新增一种模板路由/批量能力）→ **MINOR + 1**（`0.X.0`）。
- **否**，只是把已有的事做得更稳、更可控、更好看（加配置项、加开关、改默认状态、优化提示、修 bug）→ **PATCH + 1**（`0.X.Y`）。*拿不准时先问用户，绝不擅自升 MINOR。*
- 纯文档（`docs/`）或开发期脚本（`tools/`）调整 → **不改版本号、不打 tag**。

### 2. 原子发版与项目外双备份命令序列

```bash
# 1. 确认门禁与精简回归+变异全绿
node tools/line.js check
node tmp/<feature>.test.mjs
node tmp/<feature>.mutation.mjs

# 2. 同步更新 VERSION + 清单 version + CHANGELOG.md（fix 条目必写根因），显式路径暂存（禁用 git add -A）
git status --short
git add VERSION manifest.json CHANGELOG.md src/...
git commit -m "feat(<scope>): vX.Y.Z 简述"
git tag vX.Y.Z

# 3. 立即向项目目录之外的裸库镜像备份 + 校验完整性（防本机杀软/外部进程损毁 .git/objects）
git push --mirror "<项目父目录>/_backup-<project>/repo.git"
git -C "<项目父目录>/_backup-<project>/repo.git" fsck --full

# （如有远端仓库）推送分支与 tag，并用 ls-remote 复核远端 SHA
git push origin main --tags
git ls-remote origin refs/heads/main refs/tags/vX.Y.Z
```

### 3. 会话收尾最后一步
按 `01-dual-track-docs.md` 第三节空白模板**整块替换** `docs/项目交接与续做指引.md` §1.1，单独提交一条 `docs: 更新 vX.Y.Z 交接块`（不升版本号），确保任何时刻换机器、换 AI 或遭遇 429 都能零损耗续接。
