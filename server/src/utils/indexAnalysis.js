/**
 * 数据库索引判定工具（**纯函数，不 require db**）。
 *
 * 拆出来的理由：`classifyRedundantIndex` 原本住在 `migrate.js` 里，而那个文件
 * 顶层就 `require('./db')` —— 于是任何想测这个纯函数的套件都得先准备一份
 * 合法的 `DB_PASSWORD` 环境变量来骗过 config.js 的校验，纯函数测试被迫拖上数据库配置。
 * 现在 `redundantIndex.test.js` 只 require 这个文件，零环境依赖。
 */

/**
 * 判断「indexName 是否被 keeperName 完全覆盖、可以安全删除」。
 *
 * 只在三条同时成立时返回 drop：
 *   1. 两个索引都存在；
 *   2. 列与顺序**完全一致**，或它是覆盖索引的**左前缀**（(a) ⊂ (a,b)，唯一索引同样服务 (a) 的扫描）；
 *   3. keeper 是 **UNIQUE** 索引 —— 删掉非唯一那个不会削弱任何约束。
 *
 * 为什么会有重复索引：建表时 `.string('slug').unique()` 自动产出 `articles_slug_unique`，
 * 而后续的 `ensureIndex('articles','idx_articles_slug',['slug'])` 又建了一条同列的普通索引。
 * 两条索引意味着每次 INSERT/UPDATE 都要维护两棵 B+ 树，读路径却只用得到一条。
 *
 * 判定必须偏向"不删"：删错索引不可逆（要重建），删对了只省一点写放大。
 *
 * @param {Array} rows SHOW INDEX 的原始行
 * @param {string} indexName 候选删除的索引
 * @param {string} keeperName 覆盖它的索引
 * @returns {{ drop: boolean, reason: string }}
 */
function classifyRedundantIndex(rows, indexName, keeperName) {
  const list = Array.isArray(rows) ? rows : [];
  const colsOf = (name) => list
    .filter((r) => r && r.Key_name === name)
    .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
    .map((r) => r.Column_name);
  const target = colsOf(indexName);
  const keeper = colsOf(keeperName);
  if (!target.length) return { drop: false, reason: '目标索引不存在（无需处理）' };
  if (!keeper.length) return { drop: false, reason: '覆盖索引不存在（不敢删）' };
  const exact = target.join(',') === keeper.join(',');
  // 左前缀覆盖：短的 (a) 被长的 UNIQUE (a,b) 完整覆盖 —— 唯一索引同样能服务 (a) 的等值/范围扫描，
  // 于是短的这条是纯冗余（多维护一棵 B+ 树，读路径用不到）。
  // 顺序必须一致：(a) 是 (a,b) 的前缀，但不是 (b,a) 的前缀。
  const prefix = !exact && keeper.length > target.length
    && keeper.slice(0, target.length).join(',') === target.join(',');
  if (!exact && !prefix) {
    return { drop: false, reason: `列不一致（${target.join(',')} vs ${keeper.join(',')}）` };
  }
  const keeperUnique = list
    .filter((r) => r && r.Key_name === keeperName)
    .every((r) => Number(r.Non_unique) === 0);
  if (!keeperUnique) return { drop: false, reason: '覆盖索引不是 UNIQUE（删了会丢约束）' };
  return {
    drop: true,
    reason: exact
      ? `已由 UNIQUE 索引 ${keeperName} 完全覆盖`
      : `已由 UNIQUE 索引 ${keeperName} 的左前缀覆盖（${target.join(',')} ⊂ ${keeper.join(',')}）`,
  };
}

/**
 * 草稿表唯一键的迁移计划。
 *
 * 背景：`article_drafts` 最初把 `article_id` 建成**全局唯一**（`0` 表示新稿槽位），
 * 但接口读写一律按 `(article_id, user_id)` 隔离 —— 于是两个管理员编辑同一篇文章时，
 * 第二个人插入会撞 `article_drafts_article_id_unique`，保存直接 500。
 * 约束应该是 `(user_id, article_id)`：同一个人的同一篇文章只有一份草稿，
 * 不同人之间互不可见。
 *
 * 判定同样偏向"不删"：只在**确认存在**「仅 article_id 的唯一索引」且
 * **不存在**「(user_id, article_id) 唯一索引」时才给出替换计划；
 * 结构已经是目标形态时返回空计划，重复执行不产生任何 DDL。
 *
 * @param {Array} rows SHOW INDEX FROM article_drafts 的原始行
 * @returns {{ drop: string[], create: boolean, reason: string }}
 */
function planDraftKeyMigration(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const byKey = new Map();
  for (const r of list) {
    if (!r || !r.Key_name) continue;
    if (!byKey.has(r.Key_name)) byKey.set(r.Key_name, []);
    byKey.get(r.Key_name).push(r);
  }
  const colsOf = (rowsOfKey) => rowsOfKey
    .slice()
    .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
    .map((r) => r.Column_name);
  const uniques = [...byKey.entries()]
    .filter(([, rowsOfKey]) => rowsOfKey.every((r) => Number(r.Non_unique) === 0))
    .map(([name, rowsOfKey]) => ({ name, cols: colsOf(rowsOfKey) }));
  const hasTarget = uniques.some((u) => u.cols.join(',') === 'user_id,article_id');
  const articleOnly = uniques
    .filter((u) => u.cols.length === 1 && u.cols[0] === 'article_id')
    .map((u) => u.name);
  // 目标键已存在：只剩「多余的 article_id 单列唯一」要清掉，DDL 仍然幂等。
  // 新库从建表起就是目标形态，这里 drop 为空、create=false，不产生任何 DDL。
  if (hasTarget) {
    return { drop: articleOnly, create: false, reason: '目标唯一键已存在' };
  }
  if (!articleOnly.length) {
    return { drop: [], create: false, reason: '找不到仅 article_id 的唯一索引（不敢动）' };
  }
  return {
    drop: articleOnly,
    create: true,
    reason: 'article_id 全局唯一 → (user_id, article_id) 复合唯一',
  };
}

module.exports = { classifyRedundantIndex, planDraftKeyMigration };
