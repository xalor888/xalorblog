/**
 * 后台核心任务的点击深度门禁（D2）。
 *
 * 规则：四件事必须在 **≤3 次点击**内完成 —— 发文章、审评论、改设置、传图片。
 * 为什么值得一道门禁：这类退化不会让任何测试变红，只会让每天用后台的人多按两下。
 * 而「多按两下」的真实代价是：新入口被藏在三级菜单里，于是没人用，
 * 于是下一轮重构顺手删掉，最后又回到「侧栏 → 列表 → 新建」。
 *
 * 判据是**静态锚点**：每个步骤声明它依赖的那个入口在哪个文件、长什么样。
 * 入口被删掉 / 改名 / 挪走，锚点失配，门禁变红。
 * 这不是浏览器点击测试 —— 它守的是「入口存在且指向正确」，运行期行为由
 * `test-admin-path` / `test-data-states` 与人工验收覆盖。
 *
 * 计数口径：一次「点击」= 一次用户主动的指针/键盘激活。输入文字不算，
 * 系统文件选择框不算（它是上传按钮的延续）。侧栏导航算 1 次（任意页面可达）。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');
const read = (p) => stripCommentLines(readFileSync(resolve(SRC, p), 'utf8'));

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

const MAX_CLICKS = 3;

/**
 * 核心任务 → 步骤。每步都必须在指定文件里找到锚点。
 * `budget` 是允许的点击上限；断言同时检查「步骤数」与「声明值」，
 * 避免有人把步骤删到 2 条却把 budget 写成 5 来糊弄。
 */
const TASKS = [
  {
    name: '发文章',
    budget: 2,
    steps: [
      { file: 'views/admin/Dashboard.vue', anchor: /adminHref\('articles\/new'\)/, what: '仪表盘「写文章」直达链接' },
      // 模板里是 `@click="publish"`（不带括号）；带括号的 `publish()` 在脚本里，
      // 第一版把锚点写成了带括号的形式，门禁红了一次 —— 这正是它该做的事。
      { file: 'views/admin/ArticleEdit.vue', anchor: /@click="publish"/, what: '编辑器「发布」按钮' },
    ],
  },
  {
    name: '审评论',
    budget: 2,
    steps: [
      { file: 'views/admin/Dashboard.vue', anchor: /adminHref\('comments'\)/, what: '仪表盘「待审核评论」卡片' },
      { file: 'views/admin/CommentManage.vue', anchor: /@click="setStatus\(row, 'approved'\)"/, what: '评论行「通过」按钮' },
    ],
  },
  {
    name: '改设置',
    budget: 2,
    steps: [
      { file: 'views/admin/Layout.vue', anchor: /path: 'settings'/, what: '侧栏「站点设置」' },
      { file: 'views/admin/Settings.vue', anchor: /@click="save"/, what: '「保存全部设置」按钮' },
    ],
  },
  {
    name: '传图片',
    budget: 2,
    steps: [
      { file: 'views/admin/Dashboard.vue', anchor: /adminHref\('images'\)/, what: '仪表盘「传图片」直达链接' },
      { file: 'views/admin/ImageManage.vue', anchor: /@click="\$refs\.uploadInput\?\.click\(\)"/, what: '「上传图片」按钮' },
    ],
  },
];

/** 锚点判定（抽出来是为了自检能直接调用） */
function stepResolves(src, anchor) {
  return anchor instanceof RegExp ? anchor.test(src) : String(src).includes(anchor);
}

/** 路径是否在预算内：步骤数 ≤ budget ≤ MAX_CLICKS，且每步都解析得到 */
function pathWithinBudget(task, sources) {
  if (!Array.isArray(task.steps) || task.steps.length === 0) return false;
  if (!(task.budget >= task.steps.length)) return false;
  if (task.budget > MAX_CLICKS) return false;
  return task.steps.every((s) => stepResolves(sources[s.file] || '', s.anchor));
}

/* ---------- 自检：判据能抓到真问题 ---------- */
console.log('\n【自检：规则能抓到真问题】');
{
  const fake = { 'a.vue': '<button @click="save">保存</button>', 'b.vue': '<a href="/new">写</a>' };

  ok('正例：2 步 / budget 2 通过',
    pathWithinBudget({ budget: 2, steps: [
      { file: 'a.vue', anchor: /@click="save"/ },
      { file: 'b.vue', anchor: /href="\/new"/ },
    ] }, fake));

  ok('反例：4 步超过 MAX_CLICKS 被拒',
    !pathWithinBudget({ budget: 4, steps: [
      { file: 'a.vue', anchor: /@click="save"/ },
      { file: 'b.vue', anchor: /href="\/new"/ },
      { file: 'a.vue', anchor: /保存/ },
      { file: 'b.vue', anchor: /写/ },
    ] }, fake));

  ok('反例：声明 budget 小于步骤数被拒（防止少写步骤假装更快）',
    !pathWithinBudget({ budget: 1, steps: [
      { file: 'a.vue', anchor: /@click="save"/ },
      { file: 'b.vue', anchor: /href="\/new"/ },
    ] }, fake));

  ok('反例：锚点不存在被拒（入口被删/改名）',
    !pathWithinBudget({ budget: 2, steps: [
      { file: 'a.vue', anchor: /@click="publish"/ },
      { file: 'b.vue', anchor: /href="\/new"/ },
    ] }, fake));

  ok('反例：引用了不存在的文件被拒（不是静默当成空串通过）',
    !pathWithinBudget({ budget: 1, steps: [{ file: 'missing.vue', anchor: /x/ }] }, fake));

  ok('反例：空步骤列表被拒', !pathWithinBudget({ budget: 0, steps: [] }, fake));
}

/* ---------- 核心任务路径 ---------- */
console.log('\n【核心任务：≤3 次点击】');
{
  const sources = {};
  for (const t of TASKS) {
    for (const s of t.steps) {
      if (sources[s.file] === undefined) sources[s.file] = read(s.file);
    }
  }

  for (const t of TASKS) {
    const label = `${t.name}（${t.steps.length} 次点击）`;
    ok(`${label} ≤ ${MAX_CLICKS}`, pathWithinBudget(t, sources));
    ok(`${label} 声明的 budget 与实际步骤数一致`, t.budget === t.steps.length, `budget ${t.budget} / 步骤 ${t.steps.length}`);
    for (const s of t.steps) {
      ok(`${t.name}：${s.what} 存在`, stepResolves(sources[s.file] || '', s.anchor), s.file);
    }
  }
}

/* ---------- 命令面板：同样的动作必须能在面板里一次完成 ---------- */
console.log('\n【命令面板：快捷动作直达】');
{
  const palette = read('components/admin/CommandPalette.vue');
  const layout = read('views/admin/Layout.vue');

  ok('命令面板定义了「写文章」动作', /title: '写文章'/.test(palette));
  ok('命令面板定义了「写手记」动作', /title: '写手记'/.test(palette));
  ok('命令面板定义了「上传图片」动作', /title: '上传图片'/.test(palette));
  ok('命令面板定义了「审待审评论」动作', /title: '审待审评论'/.test(palette));
  ok('命令面板定义了「审待审留言」与「审待审友链」动作',
    /title: '审待审留言'/.test(palette) && /title: '审待审友链'/.test(palette));
  ok('「审待审评论」带 status=pending 深链（落地即筛选）',
    /query: \{ status: 'pending' \}/.test(palette));

  ok('Layout 绑定 ⌘K / Ctrl+K', /metaKey \|\| e\.ctrlKey/.test(layout) && /'k'/.test(layout));
  ok('Layout 实现了非输入态快捷键 N 跳转写文章',
    /!typing[\s\S]{0,120}toLowerCase\(\) === 'n'[\s\S]{0,120}articles\/new/.test(layout));
  ok('Layout 头部有命令面板按钮（窄屏无物理键盘也能开）',
    /class="theme-btn cmd-trigger"/.test(layout) && /打开命令面板/.test(layout));
  ok('命令面板按需挂载（不进后台首屏）',
    /defineAsyncComponent\(\(\) => import\('@\/components\/admin\/CommandPalette\.vue'\)\)/.test(layout)
    && /v-if="cmdMounted"/.test(layout));
  ok('命令面板按钮上直接写键位（可发现性）', /isMac \? '⌘K' : 'Ctrl K'/.test(layout));
}

/* ---------- 深链落地：URL 筛选必须真的被消费 ---------- */
console.log('\n【深链落地：URL 筛选被真正读取】');
{
  const comments = read('views/admin/CommentManage.vue');
  ok('CommentManage 读取 route.query.status', /route\.query\.status/.test(comments));
  ok('CommentManage 对 status 做枚举白名单（不把 URL 直接拼进请求）',
    /VALID_STATUS/.test(comments) && /VALID_STATUS\.includes/.test(comments));
  ok('CommentManage 的初始状态来自该深链', /const status = ref\(initialStatus\)/.test(comments));

  for (const [file, name] of [
    ['views/admin/MessageManage.vue', 'MessageManage'],
    ['views/admin/LinkManage.vue', 'LinkManage'],
    ['views/admin/ArticleManage.vue', 'ArticleManage'],
  ]) {
    const src = read(file);
    ok(`${name} 读取 route.query.status 并做白名单校验`,
      /route\.query\.status/.test(src) && /VALID_STATUS\.includes/.test(src));
  }

  const dash = read('views/admin/Dashboard.vue');
  ok('仪表盘待审卡片带 status=pending 深链',
    /adminHref\('comments'\), query: \{ status: 'pending' \}/.test(dash)
    && /adminHref\('links'\), query: \{ status: 'pending' \}/.test(dash)
    && /adminHref\('messages'\), query: \{ status: 'pending' \}/.test(dash));
  ok('仪表盘草稿卡片带 status=draft 深链',
    /adminHref\('articles'\), query: \{ status: 'draft' \}/.test(dash));
  ok('仪表盘今日访问优先取服务端 today_visit',
    /dashboard\.value\.today_visit/.test(dash));

  const articles = read('views/admin/ArticleManage.vue');
  ok('ArticleManage 有「写文章」按钮（列表页 1 次点击即可新建）',
    /@click="goNew"/.test(articles));

  const settings = read('views/admin/Settings.vue');
  ok('Settings 的保存按钮在页面内（不需再进二级页）', /@click="save"/.test(settings));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log('✓ 后台点击深度门禁通过');
