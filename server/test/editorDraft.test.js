/**
 * 编辑器服务端草稿（D4，离线零 DB）
 *
 * 自动保存最容易坏在三处，且**坏了都没有报错**：
 *   - 乱序请求把旧稿覆盖新稿（用户看到的是「刚写的一段不见了」）；
 *   - 字段白名单漏了某个键 → 草稿成为绕过文章校验的第二条写入路径；
 *   - 恢复判定永远为真 → 每次打开编辑器都弹一次「检测到未保存草稿」，
 *     用户点几次之后就条件反射地点「丢弃」，真正的丢稿也就没人看见了。
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const {
  MAX_DRAFT_CONTENT,
  NEW_ARTICLE_ID,
  draftKey,
  normalizeDraft,
  shouldApplyDraft,
  draftIsNewer,
} = require('../src/utils/editorDraft');

let passed = 0;
let failed = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('\n【A. 草稿主键】');
{
  ok('正整数原样返回', draftKey(42) === 42);
  ok('字符串数字归一为数字', draftKey('42') === 42);
  ok('空值落到新稿槽位 0', draftKey(undefined) === NEW_ARTICLE_ID && draftKey(null) === NEW_ARTICLE_ID);
  ok('负数被拒', draftKey(-1) === null);
  ok('小数被拒', draftKey(1.5) === null);
  ok('非数字字符串被拒', draftKey('abc') === null);
  ok('0 合法（就是新稿槽位）', draftKey(0) === 0);
}

console.log('\n【B. 载荷规范化】');
{
  const d = normalizeDraft({
    article_id: '7',
    title: '标题',
    content: '# 正文',
    slug: 'hello',
    cover: '/uploads/a.webp',
    summary: '摘要',
    category_id: '3',
    tags: ['a', 'b', '', 'c'],
    published_at: '2026-01-01 00:00:00',
    rev: 4,
    status: 'published', // 必须被丢弃
    is_top: true,        // 必须被丢弃
  });
  ok('合法载荷无 error', !d.error);
  ok('article_id 归一', d.article_id === 7);
  ok('rev 保留', d.rev === 4);
  ok('tags 过滤空项', JSON.stringify(d.tags) === JSON.stringify(['a', 'b', 'c']));
  ok('category_id 归一', d.category_id === 3);
  ok('status 不进草稿（不能绕过发布确认）', !('status' in d));
  ok('is_top 不进草稿', !('is_top' in d));

  ok('缺 rev 被拒', !!normalizeDraft({ content: 'x' }).error);
  ok('负 rev 被拒', !!normalizeDraft({ content: 'x', rev: -1 }).error);
  ok('非整数 rev 被拒', !!normalizeDraft({ content: 'x', rev: 1.2 }).error);
  ok('article_id 非法被拒', !!normalizeDraft({ article_id: -5, rev: 1 }).error);
  ok('超长正文被拒而不是截断',
    !!normalizeDraft({ content: 'x'.repeat(MAX_DRAFT_CONTENT + 1), rev: 1 }).error);
  ok('刚好到上限可以保存',
    !normalizeDraft({ content: 'x'.repeat(MAX_DRAFT_CONTENT), rev: 1 }).error);
  ok('null 输入不崩且被拒', !!normalizeDraft(null).error);
}

console.log('\n【C. 乐观并发】');
{
  ok('更大的版本被接受', shouldApplyDraft(3, 4));
  ok('相等版本被拒（重复提交不白写）', !shouldApplyDraft(4, 4));
  ok('更小的版本被拒（乱序旧稿不覆盖新稿）', !shouldApplyDraft(4, 3));
  ok('库里没有草稿时任何合法版本都被接受', shouldApplyDraft(-1, 0));
  ok('非法入参被拒', !shouldApplyDraft(1, 'x') && !shouldApplyDraft(1, null));
}

console.log('\n【D. 恢复新鲜度】');
{
  ok('草稿比文章新 → 提示恢复', draftIsNewer('2026-01-02 00:00:00', '2026-01-01 00:00:00'));
  ok('草稿比文章旧 → 不打扰', !draftIsNewer('2026-01-01 00:00:00', '2026-01-02 00:00:00'));
  ok('时间相同 → 不打扰', !draftIsNewer('2026-01-01 00:00:00', '2026-01-01 00:00:00'));
  ok('文章没有更新时间（新稿）→ 提示恢复', draftIsNewer('2026-01-01 00:00:00', ''));
  ok('草稿时间不可解析 → 不提示（宁可少弹一次）', !draftIsNewer('not-a-date', '2026-01-01 00:00:00'));
}

console.log(`\neditorDraft 套件结果: ${passed} 通过, ${failed} 失败`);
if (failed) {
  console.log('\n失败项：');
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
