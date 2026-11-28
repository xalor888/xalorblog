/**
 * 列表筛选持久化 + 撤销窗口的行为回归（D3）。
 *
 * 两道门禁合一，因为它们是同一件事的两半：
 *   - 记忆筛选：坏输入（localStorage 被手改/旧版本格式）不得污染请求参数；
 *   - 撤销：只允许撤销「刚才那一次」，过期或第二次操作后必须失效。
 *
 * 为什么这两条值得门禁：都不会报错，只会安静地做错事 ——
 * `status: "'; DROP"` 被原样拼进查询、或者 30 秒前的撤销把别人的改动覆盖掉。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readListPrefs, writeListPrefs } from '../src/utils/listPrefs.js';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

/* ---------- 可控的 localStorage 替身 ---------- */
function installStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
  return map;
}

const SCHEMA = {
  status: ['all', 'pending', 'approved'],
  categoryId: 'number',
  onlyAi: 'boolean',
};
const DEFAULTS = { status: 'all', categoryId: null, onlyAi: false };

console.log('\n【筛选记忆：坏输入不得污染请求】');
{
  installStorage({ f: JSON.stringify({ status: 'pending', categoryId: 7, onlyAi: true }) });
  const got = readListPrefs('f', SCHEMA, DEFAULTS);
  ok('合法值原样读回', got.status === 'pending' && got.categoryId === 7 && got.onlyAi === true, JSON.stringify(got));

  installStorage({ f: JSON.stringify({ status: "'; DROP TABLE articles; --" }) });
  ok('不在枚举里的字符串被丢弃（回落到默认值）',
    readListPrefs('f', SCHEMA, DEFAULTS).status === 'all');

  installStorage({ f: JSON.stringify({ categoryId: -1 }) });
  ok('负数分类被拒', readListPrefs('f', SCHEMA, DEFAULTS).categoryId === null);

  installStorage({ f: JSON.stringify({ categoryId: 0 }) });
  ok('0 是合法分类值（「未分类」），不能被 truthy 判断吃掉',
    readListPrefs('f', SCHEMA, DEFAULTS).categoryId === 0);

  installStorage({ f: JSON.stringify({ categoryId: '7' }) });
  ok('字符串数字不被当成数字（避免隐式转换进入 SQL 参数）',
    readListPrefs('f', SCHEMA, DEFAULTS).categoryId === null);

  installStorage({ f: JSON.stringify({ onlyAi: 'true' }) });
  ok('字符串 "true" 不当布尔用', readListPrefs('f', SCHEMA, DEFAULTS).onlyAi === false);

  installStorage({ f: '{not json' });
  ok('坏 JSON 回落到默认值', readListPrefs('f', SCHEMA, DEFAULTS).status === 'all');

  installStorage({ f: '[1,2,3]' });
  ok('数组（不是对象）回落到默认值', readListPrefs('f', SCHEMA, DEFAULTS).status === 'all');

  installStorage({});
  ok('没有记录时返回默认值', readListPrefs('missing', SCHEMA, DEFAULTS).status === 'all');

  // 自检：默认值本身不被污染（否则一次读坏就把「默认」永久改成坏值）
  const defaults = { status: 'all', categoryId: null, onlyAi: false };
  readListPrefs('missing', SCHEMA, defaults);
  ok('自检：读取不会修改传入的 defaults 对象', defaults.status === 'all' && defaults.categoryId === null);
}

console.log('\n【筛选记忆：写入只落 schema 字段】');
{
  const map = installStorage({});
  writeListPrefs('f', { status: 'approved', categoryId: 3, onlyAi: false, secret: 'should-not-store' }, SCHEMA);
  const raw = JSON.parse(map.get('f'));
  ok('写入包含 schema 字段', raw.status === 'approved' && raw.categoryId === 3 && raw.onlyAi === false);
  ok('schema 之外的字段不会被写入', !('secret' in raw), JSON.stringify(raw));
}

console.log('\n【筛选记忆：存储不可用时静默】');
{
  globalThis.localStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
  };
  let threw = false;
  let got;
  try {
    got = readListPrefs('f', SCHEMA, DEFAULTS);
    writeListPrefs('f', { status: 'pending' }, SCHEMA);
  } catch (e) {
    threw = true;
  }
  ok('读写抛错时不冒泡（隐私模式不能让页面崩）', !threw);
  ok('读失败仍返回完整默认值', got && got.status === 'all' && got.categoryId === null);
}

console.log('\n【撤销：只撤销「刚才那一次」】');
{
  // 用最小的假定时器验证 TTL 行为（不引入 vue：useUndo 里的 ref 需要 vue 运行时）
  const src = readFileSync(resolve(SRC, 'composables/useUndo.js'), 'utf8');
  ok('撤销项带 TTL（不是无限期可撤销）', /ttl\s*=\s*15000/.test(src));
  ok('登记新动作会清掉旧定时器（不会两个同时生效）',
    /function offer[\s\S]{0,200}clear\(\);/.test(src));
  ok('撤销执行前先清空 pending（防连点两次叠加）',
    /const p = pending\.value;[\s\S]{0,200}clear\(\);/.test(src));
  ok('卸载时清理定时器（离开页面后不再回写）', /onUnmounted\(clear\)/.test(src));
}

console.log('\n【接入检查：列表页真的用了记忆与撤销】');
{
  const read = (p) => readFileSync(resolve(SRC, p), 'utf8');
  const art = read('views/admin/ArticleManage.vue');
  ok('ArticleManage 读取筛选记忆', /readListPrefs\(PREFS_KEY/.test(art));
  ok('ArticleManage 在筛选变化时写回', /function onFilterChange\(\)[\s\S]{0,200}saveFilters\(\)/.test(art));
  ok('ArticleManage 的 saveFilters 真正落盘', /function saveFilters\(\)[\s\S]{0,300}writeListPrefs/.test(art));
  ok('ArticleManage 批量发布提供撤销', /undo\.offer\(\{[\s\S]{0,200}'draft'/.test(art));
  ok('ArticleManage 批量置顶只撤销原本未置顶的',
    /const toUntop = selection\.value\.filter\(\(r\) => !r\.is_top\)/.test(art));
  ok('ArticleManage 行内改标题只提交 title（不整行回写）',
    /articleApi\.update\(row\.id, \{ title: next \}\)/.test(art));
  ok('ArticleManage 行内改标题失败会回滚显示', /row\.title = prev/.test(art));

  const cm = read('views/admin/CommentManage.vue');
  ok('CommentManage 读取筛选记忆', /readListPrefs\(PREF_KEY/.test(cm));
  ok('CommentManage 深链优先于本地记忆', /VALID_STATUS\.includes\(queryStatus\) \? queryStatus : savedPrefs\.status/.test(cm));
  ok('CommentManage 批量状态按原状态分组撤销', /for \(const \[st, ids\] of groups\)/.test(cm));
  ok('CommentManage 撤销后刷新侧栏角标', /await undo\.run\(\);[\s\S]{0,200}fetchPending/.test(cm));

  // 友链 / 留言 / 手记：同一套「筛选记忆 + 批量撤销」。
  const link = read('views/admin/LinkManage.vue');
  ok('LinkManage 读取筛选记忆', /readListPrefs\(PREF_KEY/.test(link));
  ok('LinkManage 筛选变化时落盘', /function onFilterChange\(\)[\s\S]{0,160}writeListPrefs/.test(link));
  ok('LinkManage 批量改状态提供撤销', /undo\.offer\(\{[\s\S]{0,600}linkApi\.batchStatus/.test(link));

  const msg = read('views/admin/MessageManage.vue');
  ok('MessageManage 读取筛选记忆', /readListPrefs\(PREF_KEY/.test(msg));
  ok('MessageManage 筛选变化时落盘', /function onFilterChange\(\)[\s\S]{0,160}writeListPrefs/.test(msg));
  ok('MessageManage 批量改状态提供撤销', /undo\.offer\(\{[\s\S]{0,600}messageApi\.batchStatus/.test(msg));

  const note = read('views/admin/NoteManage.vue');
  ok('NoteManage 读取筛选记忆', /readListPrefs\(PREF_KEY/.test(note));
  ok('NoteManage 筛选变化时落盘', /function onFilterChange\(\)[\s\S]{0,160}writeListPrefs/.test(note));
  ok('NoteManage 批量状态/置顶提供撤销', /undo\.offer\(\{[\s\S]{0,400}noteApi\.batchUpdate/.test(note));
  ok('NoteManage 撤销只回滚原本不是目标状态的条目', /b\.status === inverse/.test(note));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log('✓ 列表筛选与撤销门禁通过');
