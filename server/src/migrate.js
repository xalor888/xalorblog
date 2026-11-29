/**
 * 数据库建表脚本：确保所有表存在（幂等，可重复执行）
 */
const db = require('./db');
const { classifyRedundantIndex, planDraftKeyMigration } = require('./utils/indexAnalysis');
// 枚举的**唯一来源**是 utils/enums.js（运行时校验与展示都读它）。
// schema 里的 `t.enum(...)` 曾经把同一份取值各写一遍（5 处 / 2 组），于是「改常量忘迁移」
// 与「改迁移忘常量」都能让状态集合悄悄分叉 —— 而现在两边同源，分不出岔。
// 注意：这不会自动迁移既有库（改 enum 需要 ALTER），这里保证的是「新建库与常量一致」。
const { ARTICLE_STATUS, REVIEW_STATUS } = require('./utils/enums');

/** 删除被唯一索引完全覆盖的冗余索引（不满足条件时只记一条说明，不动数据库） */
async function dropRedundantIndex(table, indexName, keeperName) {
  const exists = await db.schema.hasTable(table);
  if (!exists) return;
  const rows = await db.raw(`SHOW INDEX FROM \`${table}\``).then(([r]) => r);
  const verdict = classifyRedundantIndex(rows, indexName, keeperName);
  if (!verdict.drop) {
    if (verdict.reason !== '目标索引不存在（无需处理）') {
      console.log(`[migrate] 跳过删除 ${table}.${indexName}：${verdict.reason}`);
    }
    return;
  }
  await db.raw(`ALTER TABLE \`${table}\` DROP INDEX \`${indexName}\``);
  console.log(`[migrate] ${table}.${indexName} 已删除（${verdict.reason}，省一次写放大）`);
}

/**
 * 草稿唯一键自愈：`article_id` 全局唯一 → `(user_id, article_id)` 复合唯一。
 *
 * 老库建表时 `article_id` 是 `.unique()`，而接口按 `(article_id, user_id)` 隔离，
 * 于是第二个管理员编辑同一篇文章（或同一个人开第二个新稿标签页之外的冲突场景）
 * 会撞唯一键、保存直接 500。这里按 `planDraftKeyMigration` 的判定做替换，
 * 目标形态下不产生任何 DDL —— 部署每次都会跑 migrate，必须保证可重复执行。
 */
async function ensureDraftUserScopedKey() {
  const exists = await db.schema.hasTable('article_drafts');
  if (!exists) return;
  const rows = await db.raw('SHOW INDEX FROM `article_drafts`').then(([r]) => r);
  const plan = planDraftKeyMigration(rows);
  if (!plan.drop.length && !plan.create) return;
  // 先建新键再删旧键：中途失败时旧约束仍在，不会出现「没有任何唯一键」的窗口。
  // 新键与旧键可以短暂共存（旧键在 article_id 上，新键在 user_id+article_id 上），
  // 共存期间写入更严格而非更宽松，是安全方向。
  if (plan.create) {
    await db.raw('ALTER TABLE `article_drafts` ADD UNIQUE KEY `article_drafts_user_article_unique` (`user_id`, `article_id`)');
  }
  for (const name of plan.drop) {
    await db.raw(`ALTER TABLE \`article_drafts\` DROP INDEX \`${name}\``);
  }
  console.log(`[migrate] article_drafts 唯一键已迁移（${plan.reason}）`);
}

async function migrate() {
  // ---------- 分类 ----------
  await db.schema.hasTable('categories').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('categories', (t) => {
        t.increments('id').primary();
        t.string('name', 50).notNullable().unique();
        t.string('slug', 80).notNullable().unique();
        t.string('description', 255).defaultTo('');
        t.string('color', 20).defaultTo('#6366f1'); // 卡片主题色
        t.integer('sort').defaultTo(0); // 前台展示顺序（0-100，小在前）
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] categories 表已创建');
    } else {
      // 老库升级：补齐 sort / updated_at 列（sitemap 与分类排序功能依赖）
      const cols = await db('categories').columnInfo();
      if (!cols.sort) {
        await db.schema.alterTable('categories', (t) => t.integer('sort').defaultTo(0));
        console.log('[migrate] categories.sort 列已补齐');
      }
      if (!cols.updated_at) {
        await db.schema.alterTable('categories', (t) => t.timestamp('updated_at').defaultTo(db.fn.now()));
        console.log('[migrate] categories.updated_at 列已补齐');
      }
    }
  });

  // ---------- 标签 ----------
  await db.schema.hasTable('tags').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('tags', (t) => {
        t.increments('id').primary();
        t.string('name', 50).notNullable().unique();
        t.string('slug', 80).notNullable().unique();
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] tags 表已创建');
    }
  });

  // ---------- 文章 ----------
  await db.schema.hasTable('articles').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('articles', (t) => {
        t.increments('id').primary();
        t.string('title', 200).notNullable();
        t.string('slug', 220).notNullable().unique();
        t.string('summary', 500).defaultTo('');
        t.mediumtext('content').notNullable(); // Markdown 原文
        t.string('cover', 500).defaultTo(''); // 封面图 URL
        t.integer('category_id').unsigned().references('id').inTable('categories').onDelete('SET NULL');
        t.enum('status', [...ARTICLE_STATUS]).defaultTo('draft');
        t.boolean('is_top').defaultTo(false); // 置顶
        t.integer('views').defaultTo(0);
        t.integer('likes').defaultTo(0);
        t.boolean('allow_comment').defaultTo(true);
        // 允许复制（正文可被选中/复制）。与 allow_comment 同构：单篇覆盖全局 settings.allow_copy
        t.boolean('allow_copy').defaultTo(true);
        t.timestamp('published_at').nullable();
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] articles 表已创建');
    } else {
      const cols = await db('articles').columnInfo();
      if (cols.content && String(cols.content.type).toLowerCase() === 'text') {
        await db.schema.alterTable('articles', (t) => {
          t.mediumtext('content').notNullable().alter();
        });
        console.log('[migrate] articles.content 已升级为 mediumtext');
      }
      // allow_copy：老库补列，已有文章默认「允许复制」（与站点默认一致）
      if (!cols.allow_copy) {
        await db.schema.alterTable('articles', (t) => t.boolean('allow_copy').defaultTo(true));
        console.log('[migrate] articles.allow_copy 列已补齐');
      }
    }
  });

  // ---------- 文章-标签 关联 ----------
  await db.schema.hasTable('article_tags').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('article_tags', (t) => {
        t.increments('id').primary();
        t.integer('article_id').unsigned().notNullable().references('id').inTable('articles').onDelete('CASCADE');
        t.integer('tag_id').unsigned().notNullable().references('id').inTable('tags').onDelete('CASCADE');
        t.unique(['article_id', 'tag_id']);
      });
      console.log('[migrate] article_tags 表已创建');
    }
  });

  // ---------- 评论 ----------
  await db.schema.hasTable('comments').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('comments', (t) => {
        t.increments('id').primary();
        t.integer('article_id').unsigned().notNullable().references('id').inTable('articles').onDelete('CASCADE');
        t.integer('parent_id').unsigned().nullable().references('id').inTable('comments').onDelete('CASCADE'); // 楼中楼回复
        t.string('nickname', 50).notNullable();
        t.string('email', 100).defaultTo('');
        t.string('website', 200).defaultTo('');
        t.string('content', 2000).notNullable();
        t.string('ip', 64).defaultTo('');
        t.enum('status', [...REVIEW_STATUS]).defaultTo('approved');
        t.string('ai_reason', 120).defaultTo(''); // AI 审核标记原因（管理员可见，定位可疑评论）
        t.integer('likes').notNullable().defaultTo(0); // 评论点赞数
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] comments 表已创建');
    } else {
      // 老库升级：补齐 ai_reason / likes 列
      await db.schema.hasColumn('comments', 'ai_reason').then(async (has) => {
        if (!has) {
          await db.schema.alterTable('comments', (t) => t.string('ai_reason', 120).defaultTo(''));
          console.log('[migrate] comments.ai_reason 列已补齐');
        }
      });
      await db.schema.hasColumn('comments', 'likes').then(async (has) => {
        if (!has) {
          await db.schema.alterTable('comments', (t) => t.integer('likes').notNullable().defaultTo(0));
          console.log('[migrate] comments.likes 列已补齐');
        }
      });
    }
  });

  // ---------- 友链 ----------
  await db.schema.hasTable('links').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('links', (t) => {
        t.increments('id').primary();
        t.string('name', 80).notNullable();
        t.string('url', 300).notNullable();
        t.string('avatar', 500).defaultTo('');
        t.string('description', 200).defaultTo('');
        t.string('email', 100).defaultTo(''); // 申请时留下的联系方式
        t.enum('status', [...REVIEW_STATUS]).defaultTo('pending');
        t.integer('sort').defaultTo(0);
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] links 表已创建');
    }
  });

  // ---------- 站点设置 ----------
  await db.schema.hasTable('settings').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('settings', (t) => {
        t.increments('id').primary();
        t.string('key', 80).notNullable().unique();
        t.text('value'); // JSON 字符串
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] settings 表已创建');
    }
  });

  // ---------- 用户 ----------
  await db.schema.hasTable('users').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('users', (t) => {
        t.increments('id').primary();
        t.string('username', 50).notNullable().unique();
        t.string('password', 200).notNullable();
        t.string('nickname', 50).defaultTo('');
        t.string('avatar', 500).defaultTo('');
        t.string('role', 20).defaultTo('admin');
        t.string('totp_secret', 64).nullable(); // TOTP 密钥（Base32），启用两步验证后非空
        t.boolean('totp_enabled').defaultTo(false); // 是否启用两步验证
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] users 表已创建');
    } else {
      // 老库升级：补齐 TOTP 两列
      const cols = await db('users').columnInfo();
      if (!cols.totp_secret) {
        await db.schema.alterTable('users', (t) => {
          t.string('totp_secret', 64).nullable();
        });
        console.log('[migrate] users.totp_secret 列已补齐');
      }
      if (!cols.totp_enabled) {
        await db.schema.alterTable('users', (t) => {
          t.boolean('totp_enabled').defaultTo(false);
        });
        console.log('[migrate] users.totp_enabled 列已补齐');
      }
    }
  });

  // ---------- 会话（JWT 服务端管理：可撤销/枚举） ----------
  await db.schema.hasTable('sessions').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('sessions', (t) => {
        t.string('jti', 64).primary();
        t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
        t.string('fp', 128).defaultTo('');
        t.string('ip', 64).defaultTo('');
        t.string('ua', 255).defaultTo('');
        t.boolean('revoked').defaultTo(false);
        t.timestamp('expires_at').notNullable();
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] sessions 表已创建');
    }
  });

  // ---------- 管理员操作审计日志 ----------
  await db.schema.hasTable('audit_logs').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('audit_logs', (t) => {
        t.increments('id').primary();
        t.integer('user_id').unsigned().nullable();
        t.string('username', 50).defaultTo('');
        t.string('action', 120).notNullable();
        t.string('detail', 200).defaultTo('');
        t.string('ip', 64).defaultTo('');
        t.string('fp', 128).defaultTo('');
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.index('created_at');
      });
      console.log('[migrate] audit_logs 表已创建');
    }
  });

  // ---------- 访问统计（按日） ----------
  await db.schema.hasTable('visits').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('visits', (t) => {
        t.increments('id').primary();
        t.date('day').notNullable().unique(); // 日期 YYYY-MM-DD
        t.integer('pv').defaultTo(0);
        t.integer('uv').defaultTo(0);
      });
      console.log('[migrate] visits 表已创建');
    }
  });

  // ---------- 留言板 ----------
  await db.schema.hasTable('messages').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('messages', (t) => {
        t.increments('id').primary();
        t.string('nickname', 50).notNullable();
        t.string('email', 100).defaultTo('');
        t.string('content', 2000).notNullable();
        t.string('ip', 64).defaultTo(''); // 用于重复内容检测
        t.enum('status', [...REVIEW_STATUS]).defaultTo('approved');
        t.string('ai_reason', 120).defaultTo(''); // AI 审核标记原因
        t.string('reply', 2000).defaultTo(''); // 站长回复
        t.timestamp('replied_at').nullable(); // 回复时间
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] messages 表已创建');
    } else {
      // 列补齐：确保 ai_reason 字段存在（老库升级）
      const cols = await db('messages').columnInfo();
      if (!cols.ai_reason) {
        await db.schema.alterTable('messages', (t) => t.string('ai_reason', 120).defaultTo(''));
        console.log('[migrate] messages.ai_reason 列已补齐');
      }
      if (!cols.reply) {
        await db.schema.alterTable('messages', (t) => {
          t.string('reply', 2000).defaultTo('');
          t.timestamp('replied_at').nullable();
        });
        console.log('[migrate] messages.reply 列已补齐（留言回复功能）');
      }
      if (!cols.ip) {
        await db.schema.alterTable('messages', (t) => {
          t.string('ip', 64).defaultTo('');
        });
        console.log('[migrate] messages.ip 列已补齐');
      }
    }
  });

  // ---------- 通行证登记（重启后未过期票据仍有效） ----------
  await db.schema.hasTable('gate_tickets').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('gate_tickets', (t) => {
        t.string('jti', 32).primary();
        t.bigInteger('issued_at').notNullable();
        t.integer('renews').defaultTo(0);
        t.timestamp('expires_at').notNullable();
        t.index('expires_at', 'idx_gate_tickets_expires');
      });
      console.log('[migrate] gate_tickets 表已创建');
    }
  });

  // ---------- IP 封禁持久化（重启不丢封禁） ----------
  await db.schema.hasTable('ip_bans').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('ip_bans', (t) => {
        t.string('ip', 64).primary();
        t.timestamp('banned_until').notNullable();
        t.integer('ban_count').defaultTo(1);
        t.string('reason', 120).defaultTo('');
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] ip_bans 表已创建');
    } else {
      // 老库升级：补齐 reason 列
      const cols = await db('ip_bans').columnInfo();
      if (!cols.reason) {
        await db.schema.alterTable('ip_bans', (t) => {
          t.string('reason', 120).defaultTo('');
        });
        console.log('[migrate] ip_bans.reason 列已补齐');
      }
    }
  });

  // ---------- UV 去重日志（持久化：重启后 UV 统计不虚高） ----------
  await db.schema.hasTable('visit_uv').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('visit_uv', (t) => {
        t.increments('id').primary();
        t.date('day').notNullable();
        t.string('h', 32).notNullable(); // sha256(day:ip:fp) 前 32 位，防明文 IP 留存
        t.unique(['day', 'h']);
      });
      console.log('[migrate] visit_uv 表已创建');
    }
  });

  // ---------- 安全中心配置（WAF 开关/白名单/阈值；独立表防公开 settings 接口泄露） ----------
  await db.schema.hasTable('security_config').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('security_config', (t) => {
        t.string('id', 16).primary();
        t.text('data').notNullable();
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] security_config 表已创建');
    }
  });

  // ---------- 手记（个人主页的「朋友圈」短文时间线） ----------
  // 与 articles 平行的一张内容表：content 为 Markdown 原文（传输层加密与文章同一套），
  // images 为 JSON 数组（最多 9 张，站内 /uploads 或外链），excerpt 供列表与 RSS 用。
  await db.schema.hasTable('notes').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('notes', (t) => {
        t.increments('id').primary();
        t.mediumtext('content').notNullable(); // Markdown 原文
        t.text('images'); // JSON 数组字符串（图片 URL）
        t.string('excerpt', 500).defaultTo(''); // 列表摘要（纯文本）
        t.string('mood', 40).defaultTo(''); // 心情标签
        t.string('location', 80).defaultTo(''); // 地点
        t.integer('likes').defaultTo(0); // 点赞数（IP 维度防刷在应用层）
        t.boolean('is_pinned').defaultTo(false); // 置顶
        t.enum('status', [...ARTICLE_STATUS]).defaultTo('draft');
        t.timestamp('published_at').nullable();
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] notes 表已创建');
    } else {
      // 老库升级：逐列补齐，保证幂等可重复执行
      const cols = await db('notes').columnInfo();
      const added = [];
      if (!cols.images) {
        await db.schema.alterTable('notes', (t) => t.text('images'));
        added.push('images');
      }
      if (!cols.excerpt) {
        await db.schema.alterTable('notes', (t) => t.string('excerpt', 500).defaultTo(''));
        added.push('excerpt');
      }
      if (!cols.mood) {
        await db.schema.alterTable('notes', (t) => t.string('mood', 40).defaultTo(''));
        added.push('mood');
      }
      if (!cols.location) {
        await db.schema.alterTable('notes', (t) => t.string('location', 80).defaultTo(''));
        added.push('location');
      }
      if (!cols.likes) {
        await db.schema.alterTable('notes', (t) => t.integer('likes').defaultTo(0));
        added.push('likes');
      }
      if (!cols.is_pinned) {
        await db.schema.alterTable('notes', (t) => t.boolean('is_pinned').defaultTo(false));
        added.push('is_pinned');
      }
      if (!cols.published_at) {
        await db.schema.alterTable('notes', (t) => t.timestamp('published_at').nullable());
        added.push('published_at');
      }
      if (added.length) console.log(`[migrate] notes 列已补齐: ${added.join(', ')}`);
    }
  });

  // ---------- 索引优化（幂等：仅在缺失时创建） ----------
  // ---------- AI 会话 / 消息 / 用量（A3–A5） ----------
  // 后台写作助手与公开阅读助手共用会话表：kind 区分 admin / visitor。
  // visitor 用 token_hash 归并同一浏览器，2 小时滑动过期；admin 持久保存。
  await db.schema.hasTable('ai_sessions').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('ai_sessions', (t) => {
        t.increments('id').primary();
        t.enum('kind', ['admin', 'visitor']).notNullable().defaultTo('admin');
        t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('CASCADE');
        t.string('token_hash', 64).defaultTo('');
        t.string('title', 80).defaultTo('新会话');
        t.text('summary'); // 长对话压缩后的纪要
        t.integer('message_count').defaultTo(0);
        t.timestamp('last_active_at').defaultTo(db.fn.now());
        t.timestamp('expires_at').nullable();
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.timestamp('updated_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] ai_sessions 表已创建');
    }
  });

  await db.schema.hasTable('ai_messages').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('ai_messages', (t) => {
        t.increments('id').primary();
        t.integer('session_id').unsigned().notNullable().references('id').inTable('ai_sessions').onDelete('CASCADE');
        t.integer('seq').notNullable().defaultTo(0);
        t.enum('role', ['user', 'assistant', 'tool']).notNullable();
        t.mediumtext('content');
        t.text('tool_calls'); // assistant 的工具调用 JSON
        t.string('tool_call_id', 80).defaultTo('');
        t.text('meta'); // 面板展示用（图片卡片/引用/动作标签），不含密钥
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] ai_messages 表已创建');
    }
  });

  // 只存计量字段：调用数 / token / 耗时 / 工具次数 / 成功失败码。
  // 绝不存 prompt、正文或密钥 —— 后台用量页会直接展示这张表。
  await db.schema.hasTable('ai_usage').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('ai_usage', (t) => {
        t.increments('id').primary();
        t.enum('kind', ['admin', 'visitor']).notNullable().defaultTo('admin');
        t.integer('session_id').unsigned().nullable();
        t.string('model', 80).defaultTo('');
        t.integer('prompt_tokens').defaultTo(0);
        t.integer('completion_tokens').defaultTo(0);
        t.integer('total_tokens').defaultTo(0);
        t.integer('tool_calls').defaultTo(0);
        t.text('tools'); // 按工具计数 JSON：{tool_name: count}，不含参数/结果
        t.integer('duration_ms').defaultTo(0);
        t.boolean('ok').defaultTo(true);
        t.string('error_code', 40).defaultTo('');
        t.timestamp('created_at').defaultTo(db.fn.now());
      });
      console.log('[migrate] ai_usage 表已创建');
    }
    // 老库自愈：A5 先落地了不带 tools 列的版本，这里补列（幂等）
    await db.schema.hasColumn('ai_usage', 'tools').then(async (has) => {
      if (!has) {
        await db.schema.alterTable('ai_usage', (t) => t.text('tools'));
        console.log('[migrate] ai_usage.tools 列已添加');
      }
    });
  });

  // ---------- 编辑器服务端草稿（D4） ----------
  // 每个人每篇文章最多一份草稿（(user_id, article_id) 唯一，新稿挂 0），rev 做乐观并发。
  // 早期版本把 article_id 建成全局唯一，多管理员场景会撞键；老库由
  // ensureDraftUserScopedKey() 在索引段自愈。
  // 不建历史版本表：草稿的价值是「找回最后一次」，历史版本会让表随编辑次数线性增长，
  // 而真正需要历史时该用的是文章本身的更新记录，不是自动保存的中间态。
  await db.schema.hasTable('article_drafts').then(async (exists) => {
    if (!exists) {
      await db.schema.createTable('article_drafts', (t) => {
        t.increments('id').primary();
        // 0 = 还没保存过的新文章。不用 NULL 是因为 MySQL 的 UNIQUE 允许多个 NULL，
        // 那样每个新标签页都会各建一份草稿，永远互相看不见。
        // 唯一性必须是 (user_id, article_id)：草稿按用户隔离，不能跨用户互斥。
        t.integer('article_id').unsigned().notNullable().defaultTo(0);
        t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
        t.string('title', 200).defaultTo('');
        t.mediumtext('content');
        t.string('slug', 220).defaultTo('');
        t.string('cover', 500).defaultTo('');
        t.string('summary', 500).defaultTo('');
        t.integer('category_id').unsigned().nullable();
        t.text('tags');
        t.string('published_at', 32).defaultTo('');
        t.integer('rev').notNullable().defaultTo(0);
        t.timestamp('created_at').defaultTo(db.fn.now());
        t.timestamp('updated_at').defaultTo(db.fn.now());
        t.unique(['user_id', 'article_id'], { indexName: 'article_drafts_user_article_unique' });
      });
      console.log('[migrate] article_drafts 表已创建');
    }
  });
  await ensureDraftUserScopedKey();

  // ---------- 索引优化（幂等：仅在缺失时创建） ----------
  async function ensureIndex(table, indexName, columns) {
    const exists = await db.schema.hasTable(table);
    if (!exists) return;
    const indexes = await db.raw(`SHOW INDEX FROM \`${table}\``).then(([rows]) => rows.map((r) => r.Key_name));
    if (!indexes.includes(indexName)) {
      await db.schema.alterTable(table, (t) => {
        t.index(columns, indexName);
      });
      console.log(`[migrate] ${table}.${indexName} 索引已创建`);
    }
  }

  await ensureIndex('articles', 'idx_articles_status_published_at', ['status', 'published_at']);
  await ensureIndex('articles', 'idx_articles_category_id', ['category_id']);
  // 详情页按 slug 查询（高频读路径）。
  // 这里原来调 ensureIndex 建 idx_articles_slug，但建表时 `.unique()` 已经产出了
  // articles_slug_unique —— 同列两条索引，每次写入维护两棵树，读却只用一条。
  // 改成「若被唯一索引完全覆盖就删掉」，老库会自愈，新库本来就没有这条。
  await dropRedundantIndex('articles', 'idx_articles_slug', 'articles_slug_unique');
  await ensureIndex('comments', 'idx_comments_article_status', ['article_id', 'status']);
  await ensureIndex('article_tags', 'idx_article_tags_tag_id', ['tag_id']);
  // 文章标签反查（列表/详情聚合）
  await ensureIndex('article_tags', 'idx_article_tags_article_id', ['article_id']);
  // ⚠ 这两条原来都是 `ensureIndex(...)` —— 而建表时已经用 `.unique()` 产出了
  // `visits_day_unique` / `visit_uv_day_h_unique`。结果是**每个新库都自带两条重复索引**：
  // 写入维护两棵 B+ 树，读路径只用得到一条。判定交给分类器（它支持「左前缀覆盖」），
  // 老库会自愈、新库本来就不会再建。
  await dropRedundantIndex('visits', 'idx_visits_day', 'visits_day_unique');
  await dropRedundantIndex('visit_uv', 'idx_visit_uv_day', 'visit_uv_day_h_unique');
  // 手记列表的排序键是 (is_pinned DESC, published_at DESC, id DESC)，最左的 is_pinned
  // 不在任何索引里 —— 复合索引只能覆盖「等值列之后」的排序键，缺最左键就整体用不上，
  // 所以 EXPLAIN 一直有 Using filesort。实测（notesSortIndex.test.js 的探针组）：
  //   (status, id)           → 仍然 filesort（无效修法）
  //   (status, is_pinned, published_at, id) → filesort 消失（覆盖索引）
  // 数据量小的时候这条只是「顺手」，但它是**唯一**有效的那条，且成本仅是写放大一点点。
  await ensureIndex('notes', 'idx_notes_public_sort', ['status', 'is_pinned', 'published_at', 'id']);
  await ensureIndex('sessions', 'idx_sessions_user_id', ['user_id']);
  // `jti` 本身就是主键（`t.string('jti', 64).primary()`），这条普通索引是纯冗余：
  // 同列已有 UNIQUE 的 PRIMARY，再建一条只让写入多维护一棵树。老库删、新库不建。
  await dropRedundantIndex('sessions', 'idx_sessions_jti', 'PRIMARY');
  // 留言板状态筛选与排序
  await ensureIndex('messages', 'idx_messages_status_created', ['status', 'created_at']);
  // 友链状态筛选
  await ensureIndex('links', 'idx_links_status_sort', ['status', 'sort']);
  // 手记时间线：前台按状态 + 发布时间倒序翻页
  await ensureIndex('notes', 'idx_notes_status_published_at', ['status', 'published_at']);
  // 审计日志按时间与用户筛选
  await ensureIndex('audit_logs', 'idx_audit_logs_created', ['created_at']);
  // AI 会话：后台按用户列最近会话；访客按 token 哈希 + 过期时间取当前会话
  await ensureIndex('ai_sessions', 'idx_ai_sessions_user', ['kind', 'user_id', 'last_active_at']);
  await ensureIndex('ai_sessions', 'idx_ai_sessions_token', ['token_hash', 'expires_at']);
  await ensureIndex('ai_messages', 'idx_ai_messages_session', ['session_id', 'seq']);
  await ensureIndex('ai_usage', 'idx_ai_usage_created', ['created_at', 'kind']);
  // 草稿按用户隔离查询（(user_id, article_id) 唯一键已覆盖「某用户某篇」的等值查找）
  await ensureIndex('article_drafts', 'idx_article_drafts_user', ['user_id', 'updated_at']);

  console.log('[migrate] 所有表已就绪 ✓');
}

// 仅直接运行时执行（npm run migrate）；被其他模块 require 时不触发
if (require.main === module) {
  migrate()
    .then(() => db.destroy())
    .catch((err) => {
      console.error('[migrate] 失败:', err.message);
      db.destroy();
      process.exit(1);
    });
}
// classifyRedundantIndex 已迁到 utils/indexAnalysis（纯函数，不依赖 db）。
// 这里继续导出是为了不破坏既有调用方；新代码请直接 require utils/indexAnalysis。
module.exports = { classifyRedundantIndex, migrate };
