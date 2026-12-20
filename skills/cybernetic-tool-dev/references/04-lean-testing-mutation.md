# 04 · 测试经济学审计（4 留 4 砍）与零依赖变异测试骨架

> 对应主流程：**Stage 6（精简分层回归测试 + 变异标定）**
> MV3 JSDOM 环境细节与边缘排雷可按需查阅辅技能 `chrome-mv3-jsdom-testing`；复杂静态结构护栏证伪可查阅 `regression-guard-falsification`。

---

## 一、测试经济学：为什么要「四留四砍」？

没有经过裁剪的 AI 生成测试极易膨胀出上千条“永远绿、或改个按钮文案就假红、却拦不住真机崩溃”的形式主义断言。新建或维护工具项目时，强制按下表取舍：

### ✅ 必留的四类高价值测试（投入 50% 篇幅，拦住 99% 真机故障）

| 层级 | 测什么 | 为什么不可替代 |
|---|---|---|
| **L1 · 纯函数与存量迁移矩阵** | 脏输入向安全侧坍缩（未知模式→`query`，未知状态→`failed`，`Number(null)===0` 防护）、幂等判据、**改默认值时的存量数据迁移矩阵**（未改过+旧默认→迁；未改过+其他值→不迁；改过+旧默认→不迁） | 纯 Node 毫秒级跑完；专门拦截“把老用户配置静默冲掉”和“脏存储越权” |
| **L2 · `detach()` 自包含与跨边界串联** | `const fn = (0, eval)('(' + exportedFn.toString() + ')')` 在脱离模块作用域下运行；并把**注入函数 A 的真实返回值直接喂给后台解析函数 B** | 根治两类最高频真机事故：① 注入函数偷引了模块顶层常量导致页面 `ReferenceError`；② A 已压平行、B 又按原始 `row.values` 再读一遍导致全空 |
| **L3 · 最小 JSDOM 关键行为与重开持久化** | ① 点【只读】与【写入】按钮，断言 `runtime.sendMessage` 发出的消息类型严格隔离；② **新建第二个 JSDOM 实例 + `?t=时间戳` 重新动态 import**，断言草稿/配置跨开关存活 | 验证真实 DOM 事件接线与持久化闭环，不靠肉眼猜 |
| **L4 · 剥除注释的限定区段反向不变量** | 先剥掉注释与字符串字面量、限定到目标函数区段，断言“同一业务规则未被抄第二份”“版本号三处一致（`VERSION === manifest.version === CHANGELOG 首条`）” | 防止单页和 Popup 各写一套成功判据发生漂移；不写死当期版本号，升版零假红 |

### ❌ 严禁再写的四类冗余测试（直接删除，不准入模板）

| 应砍掉的反模式 | 典型坏代码特征 | 为什么是负资产 & 正确替代 |
|---|---|---|
| **1. 与机械门禁重复的登记点 grep** | 在每个功能测试里 `readFileSync('page.html')` 测 `#view-xxx`、`KNOWN_FEATURES` | `node tools/line.js check --view <key>` 已统一自动化检查，测试里重复抄只会双倍维护 |
| **2. 对入口/SW 写正则数标识符出现次数** | `BG.match(/\bmyFunc\b/g).length >= 2`、`/async function foo\(/.test(BG)` | 焊死内部私有命名与写法，提取子函数即假红，且完全测不出逻辑错。**替代**：`line.js` 查漏导入 + 把编排逻辑抽进纯模块传 fake transport 真跑行为测试 |
| **3. 纯展示文案与 CSS 类名逐字断言** | `eq(tone.cls, 'st-skipped')`、`eq(btn.textContent, '一键执行（检索 → 库存）')` | 调 UI 样式或润色提示语就大面积爆红。**替代**：只断言安全语义（如 `skipped` 状态不得被计入已修改计数） |
| **4. 焊死 JSON 对象键序的字符串全等** | `eq(JSON.stringify(payload), '{"a":1,"b":2,...}')` | JSON 规范中对象键无序，加可选字段即碎。**替代**：`assert.deepStrictEqual(payload, expected)` + 关键字段 `typeof` 校验 |

---

## 二、精简分层测试骨架（`tmp/<feature>.test.mjs`）

> 生产目录坚持零依赖；测试脚本放 `tmp/`（已 `.gitignore`）或独立测试工作区。若测 L3 JSDOM，只需在测试工作区装一次 `jsdom`，通过 `createRequire` 引用。

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const modUrl = (rel) => new URL(rel, ROOT).href;

let pass = 0, fail = 0;
function ok(cond, tag, msg) {
  if (cond) { pass++; console.log(`  [OK]   [${tag}] ${msg}`); }
  else { fail++; console.log(`  [FAIL] [${tag}] ${msg}`); }
}
function eq(actual, expected, tag, msg) {
  const same = Object.is(actual, expected);
  ok(same, tag, `${msg}${same ? '' : ` (got=${JSON.stringify(actual)}, want=${JSON.stringify(expected)})`}`);
}

/** 模拟 executeScript 序列化边界：彻底剥离模块闭包作用域 */
const detach = (fn) => (0, eval)('(' + fn.toString() + ')');

/** 剥除注释与字符串字面量（源码级反向断言必用，防注释提及造成假阳性） */
function stripLiterals(s) {
  return String(s)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""');
}

// ==================== L1. 纯函数与迁移矩阵 ====================
const Core = await import(modUrl('src/lib/example-feature.js'));

{
  // 脏值一律坍缩到安全侧（只读 / 失败）
  eq(Core.normalizeMode('apply'), 'apply', 'L1-MODE', '合法写模式放行');
  eq(Core.normalizeMode('DROP_ALL'), 'query', 'L1-SAFE-MODE', '未知模式必须回落只读 query');

  // 默认值迁移矩阵（旧默认 '1' -> 新默认 '0'，仅迁移从未手动设置过的存量记录）
  eq(Core.migrateStatus({ statusValue: '1', statusUserSet: false }).statusValue, '0', 'L1-MIG-1', '未动过且为旧默认 -> 迁移新默认');
  eq(Core.migrateStatus({ statusValue: '1', statusUserSet: true }).statusValue, '1', 'L1-MIG-2', '用户特意选过旧默认 -> 严禁覆盖');
  eq(Core.migrateStatus({ statusValue: '2', statusUserSet: false }).statusValue, '2', 'L1-MIG-3', '存量为非默认值 -> 严禁覆盖');
}

// ==================== L2. detach 自包含 + 跨边界串联 ====================
{
  const detachedProbe = detach(Core.injPageQuery);
  const fakeWindow = {
    location: { href: 'https://erp.internal.example/module/search/index.html' },
    sdkAjax: ({ data, success }) => success({ data: { rows: [{ values: { billno: { value: 'ORD-01' }, busiid: { value: 'COVER-99' } } }] } }),
  };
  // 注入函数输出 -> 直接喂给后台消费函数（禁止两边各自造假输入！）
  const rawFromPage = await detachedProbe.call(fakeWindow, { billNo: 'ORD-01', hrefRe: 'module/search' });
  const consumed = Core.consumeQueryResult(rawFromPage);
  eq(consumed.ok && consumed.coverId, 'COVER-99', 'L2-CHAIN', '注入输出与后台消费端到端形状啮合');
}

// ==================== L4. 版本不变量（绝不写死当期版本号） ====================
{
  const ver = readFileSync(new URL('VERSION', ROOT), 'utf8').trim();
  const manifestVer = JSON.parse(readFileSync(new URL('manifest.json', ROOT), 'utf8')).version;
  const topLog = (/^## v([\d.]+)/m.exec(readFileSync(new URL('CHANGELOG.md', ROOT), 'utf8')) || [])[1];
  eq(ver, manifestVer, 'L4-VER-1', 'VERSION 与 manifest.json 一致');
  eq(ver, topLog, 'L4-VER-2', 'CHANGELOG 顶部条目与当前 VERSION 一致');
}

console.log(`\n汇总: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
```

---

## 三、零依赖 Node 变异测试骨架（`tmp/<feature>.mutation.mjs`）

> **控制论意义**：变异测试是对“测试传感器”本身的标定。全绿却怎么改源码都不红的测试等于零护栏。
> 使用 **纯 Node 内置模块** 编写（无需 Python 环境，跨机器 100% 可跑），严守五条铁律：
> 1. **锚点必须命中且全文件唯一**（否则改错位置或静默原样返回导致假绿）；
> 2. **变异后仍须通过 `node --check`**（防语法错误冒充断言捕获）；
> 3. **跑全部关联测试套件**；
> 4. **必须命中预期的那条断言标签 `[expectTag]`**（改 A 却红在 B 说明归因错误）；
> 5. **`finally` 原样写回并强制校验 SHA-256 一致**。

```js
#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = process.cwd();
const TESTS = ['tmp/example-feature.test.mjs'];

// 只挑 3~5 条「一旦悄悄坏掉就会造成用户事故」的核心不变量！
const MUTATIONS = [
  {
    label: 'M1 未知模式错误坍缩到写模式 apply（安全底线失守）',
    file: 'src/lib/example-feature.js',
    oldStr: "return mode === 'apply' ? 'apply' : 'query';",
    newStr: "return mode === 'query' ? 'query' : 'apply';",
    expectTag: 'L1-SAFE-MODE',
  },
  {
    label: 'M2 默认值迁移漏看 statusUserSet（冲掉老用户手动配置）',
    file: 'src/lib/example-feature.js',
    oldStr: "if (!s.statusUserSet && s.statusValue === '1')",
    newStr: "if (s.statusValue === '1')",
    expectTag: 'L1-MIG-2',
  },
];

const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

let bad = 0;
console.log('== 变异测试（传感器牙齿标定）==');

for (const m of MUTATIONS) {
  const target = path.join(ROOT, m.file);
  const bak = target + '.mutbak';
  copyFileSync(target, bak);
  const h0 = sha256(target);

  try {
    const src = readFileSync(target, 'utf8');
    const hits = src.split(m.oldStr).length - 1;
    if (hits !== 1) {
      console.log(`  [WEAK] ${m.label} -> 锚点命中次数=${hits}（必须恰为 1）`);
      bad++;
      continue;
    }
    writeFileSync(target, src.replace(m.oldStr, m.newStr), 'utf8');

    // 确认变异本身语法合法，没有退化成语法错
    const syn = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8', windowsHide: true });
    if (syn.status !== 0) {
      console.log(`  [WEAK] ${m.label} -> 变异造出了语法错误，无效标定`);
      bad++;
      continue;
    }

    let out = '';
    for (const t of TESTS) {
      const r = spawnSync(process.execPath, [path.join(ROOT, t)], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
      out += (r.stdout || '') + '\n' + (r.stderr || '');
    }
    const failLines = out.split(/\r?\n/).filter((l) => l.includes('[FAIL]'));
    const tagged = failLines.filter((l) => l.includes(`[${m.expectTag}]`));

    if (failLines.length > 0 && tagged.length > 0) {
      console.log(`  [OK]   ${m.label} -> 精准命中 [${m.expectTag}]（共 ${failLines.length} 项变红）`);
    } else {
      console.log(`  [WEAK] ${m.label} -> 未命中预期断言 [${m.expectTag}]（总失败=${failLines.length}）`);
      bad++;
    }
  } finally {
    copyFileSync(bak, target);
    unlinkSync(bak);
    if (sha256(target) !== h0) {
      console.error(`  [FATAL] ${m.file} 还原后 SHA-256 不一致，请立即手工核查！`);
      process.exit(2);
    }
  }
}

console.log(bad === 0 ? '\n✅ 全部变异均被预期断言精准拦截，且源码哈希 100% 还原。' : `\n❌ 存在 ${bad} 条薄弱护栏需加固。`);
process.exit(bad ? 1 : 0);
```
