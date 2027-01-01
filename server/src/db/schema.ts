import {
  bigint,
  boolean,
  date,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { AI_MESSAGE_ROLE, AI_SESSION_KIND, ARTICLE_STATUS, PROJECT_STATUS, REVIEW_STATUS } from '@xalor/shared';

export const categories = mysqlTable('categories', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  name: varchar('name', { length: 50 }).notNull().unique('categories_name_unique'),
  slug: varchar('slug', { length: 80 }).notNull().unique('categories_slug_unique'),
  description: varchar('description', { length: 255 }).default(''),
  color: varchar('color', { length: 20 }).default('#e4573d'),
  sort: int('sort').default(0),
  created_at: timestamp('created_at').defaultNow(),
  updated_at: timestamp('updated_at').defaultNow(),
});

export const tags = mysqlTable('tags', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  name: varchar('name', { length: 50 }).notNull().unique('tags_name_unique'),
  slug: varchar('slug', { length: 80 }).notNull().unique('tags_slug_unique'),
  created_at: timestamp('created_at').defaultNow(),
});

export const articles = mysqlTable(
  'articles',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    slug: varchar('slug', { length: 220 }).notNull().unique('articles_slug_unique'),
    summary: varchar('summary', { length: 500 }).default(''),
    content: mediumtext('content').notNull(),
    cover: varchar('cover', { length: 500 }).default(''),
    category_id: int('category_id', { unsigned: true }).references(() => categories.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', [...ARTICLE_STATUS]).default('draft'),
    is_top: boolean('is_top').default(false),
    views: int('views').default(0),
    likes: int('likes').default(0),
    allow_comment: boolean('allow_comment').default(true),
    allow_copy: boolean('allow_copy').default(true),
    published_at: timestamp('published_at'),
    created_at: timestamp('created_at').defaultNow(),
    updated_at: timestamp('updated_at').defaultNow(),
  },
  (t) => [
    index('idx_articles_status_published_at').on(t.status, t.published_at),
    index('idx_articles_category_id').on(t.category_id),
  ],
);

export const articleTags = mysqlTable(
  'article_tags',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    article_id: int('article_id', { unsigned: true }).notNull().references(() => articles.id, { onDelete: 'cascade' }),
    tag_id: int('tag_id', { unsigned: true }).notNull().references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('article_tags_article_id_tag_id_unique').on(t.article_id, t.tag_id),
    index('idx_article_tags_tag_id').on(t.tag_id),
    index('idx_article_tags_article_id').on(t.article_id),
  ],
);

export const comments = mysqlTable(
  'comments',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    article_id: int('article_id', { unsigned: true }).notNull().references(() => articles.id, { onDelete: 'cascade' }),
    parent_id: int('parent_id', { unsigned: true }),
    nickname: varchar('nickname', { length: 50 }).notNull(),
    email: varchar('email', { length: 100 }).default(''),
    website: varchar('website', { length: 200 }).default(''),
    content: varchar('content', { length: 2000 }).notNull(),
    ip: varchar('ip', { length: 64 }).default(''),
    status: mysqlEnum('status', [...REVIEW_STATUS]).default('approved'),
    ai_reason: varchar('ai_reason', { length: 120 }).default(''),
    likes: int('likes').notNull().default(0),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_comments_article_status').on(t.article_id, t.status)],
);

export const links = mysqlTable(
  'links',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 80 }).notNull(),
    url: varchar('url', { length: 300 }).notNull(),
    avatar: varchar('avatar', { length: 500 }).default(''),
    description: varchar('description', { length: 200 }).default(''),
    email: varchar('email', { length: 100 }).default(''),
    status: mysqlEnum('status', [...REVIEW_STATUS]).default('pending'),
    sort: int('sort').default(0),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_links_status_sort').on(t.status, t.sort)],
);

export const settings = mysqlTable('settings', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  key: varchar('key', { length: 80 }).notNull().unique('settings_key_unique'),
  value: text('value'),
  updated_at: timestamp('updated_at').defaultNow(),
});

export const users = mysqlTable('users', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  username: varchar('username', { length: 50 }).notNull().unique('users_username_unique'),
  password: varchar('password', { length: 200 }).notNull(),
  nickname: varchar('nickname', { length: 50 }).default(''),
  avatar: varchar('avatar', { length: 500 }).default(''),
  role: varchar('role', { length: 20 }).default('admin'),
  totp_secret: varchar('totp_secret', { length: 64 }),
  totp_enabled: boolean('totp_enabled').default(false),
  created_at: timestamp('created_at').defaultNow(),
});

export const sessions = mysqlTable(
  'sessions',
  {
    jti: varchar('jti', { length: 64 }).primaryKey(),
    user_id: int('user_id', { unsigned: true }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    fp: varchar('fp', { length: 128 }).default(''),
    ip: varchar('ip', { length: 64 }).default(''),
    ua: varchar('ua', { length: 255 }).default(''),
    revoked: boolean('revoked').default(false),
    expires_at: timestamp('expires_at').notNull(),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_sessions_user_id').on(t.user_id)],
);

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    user_id: int('user_id', { unsigned: true }),
    username: varchar('username', { length: 50 }).default(''),
    action: varchar('action', { length: 120 }).notNull(),
    detail: varchar('detail', { length: 200 }).default(''),
    ip: varchar('ip', { length: 64 }).default(''),
    fp: varchar('fp', { length: 128 }).default(''),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_audit_logs_created').on(t.created_at)],
);

export const visits = mysqlTable('visits', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  day: date('day', { mode: 'string' }).notNull().unique('visits_day_unique'),
  pv: int('pv').default(0),
  uv: int('uv').default(0),
});

export const messages = mysqlTable(
  'messages',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    nickname: varchar('nickname', { length: 50 }).notNull(),
    email: varchar('email', { length: 100 }).default(''),
    content: varchar('content', { length: 2000 }).notNull(),
    ip: varchar('ip', { length: 64 }).default(''),
    status: mysqlEnum('status', [...REVIEW_STATUS]).default('approved'),
    ai_reason: varchar('ai_reason', { length: 120 }).default(''),
    reply: varchar('reply', { length: 2000 }).default(''),
    replied_at: timestamp('replied_at'),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_messages_status_created').on(t.status, t.created_at)],
);

export const gateTickets = mysqlTable(
  'gate_tickets',
  {
    jti: varchar('jti', { length: 32 }).primaryKey(),
    issued_at: bigint('issued_at', { mode: 'number' }).notNull(),
    renews: int('renews').default(0),
    expires_at: timestamp('expires_at').notNull(),
  },
  (t) => [index('idx_gate_tickets_expires').on(t.expires_at)],
);

export const ipBans = mysqlTable('ip_bans', {
  ip: varchar('ip', { length: 64 }).primaryKey(),
  banned_until: timestamp('banned_until').notNull(),
  ban_count: int('ban_count').default(1),
  reason: varchar('reason', { length: 120 }).default(''),
  updated_at: timestamp('updated_at').defaultNow(),
});

export const visitUv = mysqlTable(
  'visit_uv',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    day: date('day', { mode: 'string' }).notNull(),
    h: varchar('h', { length: 32 }).notNull(),
  },
  (t) => [uniqueIndex('visit_uv_day_h_unique').on(t.day, t.h)],
);

export const securityConfig = mysqlTable('security_config', {
  id: varchar('id', { length: 16 }).primaryKey(),
  data: text('data').notNull(),
  updated_at: timestamp('updated_at').defaultNow(),
});

export const notes = mysqlTable(
  'notes',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    content: mediumtext('content').notNull(),
    images: text('images'),
    excerpt: varchar('excerpt', { length: 500 }).default(''),
    mood: varchar('mood', { length: 40 }).default(''),
    location: varchar('location', { length: 80 }).default(''),
    likes: int('likes').default(0),
    is_pinned: boolean('is_pinned').default(false),
    status: mysqlEnum('status', [...ARTICLE_STATUS]).default('draft'),
    published_at: timestamp('published_at'),
    created_at: timestamp('created_at').defaultNow(),
    updated_at: timestamp('updated_at').defaultNow(),
  },
  (t) => [
    index('idx_notes_public_sort').on(t.status, t.is_pinned, t.published_at, t.id),
    index('idx_notes_status_published_at').on(t.status, t.published_at),
  ],
);

export const aiSessions = mysqlTable(
  'ai_sessions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    kind: mysqlEnum('kind', [...AI_SESSION_KIND]).notNull().default('admin'),
    user_id: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'cascade' }),
    token_hash: varchar('token_hash', { length: 64 }).default(''),
    title: varchar('title', { length: 80 }).default('新会话'),
    summary: text('summary'),
    message_count: int('message_count').default(0),
    last_active_at: timestamp('last_active_at').defaultNow(),
    expires_at: timestamp('expires_at'),
    created_at: timestamp('created_at').defaultNow(),
    updated_at: timestamp('updated_at').defaultNow(),
  },
  (t) => [
    index('idx_ai_sessions_user').on(t.kind, t.user_id, t.last_active_at),
    index('idx_ai_sessions_token').on(t.token_hash, t.expires_at),
  ],
);

export const aiMessages = mysqlTable(
  'ai_messages',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    session_id: int('session_id', { unsigned: true }).notNull().references(() => aiSessions.id, { onDelete: 'cascade' }),
    seq: int('seq').notNull().default(0),
    role: mysqlEnum('role', [...AI_MESSAGE_ROLE]).notNull(),
    content: mediumtext('content'),
    tool_calls: text('tool_calls'),
    tool_call_id: varchar('tool_call_id', { length: 80 }).default(''),
    meta: text('meta'),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_ai_messages_session').on(t.session_id, t.seq)],
);

export const aiUsage = mysqlTable(
  'ai_usage',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    kind: mysqlEnum('kind', [...AI_SESSION_KIND]).notNull().default('admin'),
    session_id: int('session_id', { unsigned: true }),
    model: varchar('model', { length: 80 }).default(''),
    prompt_tokens: int('prompt_tokens').default(0),
    completion_tokens: int('completion_tokens').default(0),
    total_tokens: int('total_tokens').default(0),
    tool_calls: int('tool_calls').default(0),
    tools: text('tools'),
    duration_ms: int('duration_ms').default(0),
    ok: boolean('ok').default(true),
    error_code: varchar('error_code', { length: 40 }).default(''),
    created_at: timestamp('created_at').defaultNow(),
  },
  (t) => [index('idx_ai_usage_created').on(t.created_at, t.kind)],
);

export const articleDrafts = mysqlTable(
  'article_drafts',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    article_id: int('article_id', { unsigned: true }).notNull().default(0),
    user_id: int('user_id', { unsigned: true }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).default(''),
    content: mediumtext('content'),
    slug: varchar('slug', { length: 220 }).default(''),
    cover: varchar('cover', { length: 500 }).default(''),
    summary: varchar('summary', { length: 500 }).default(''),
    category_id: int('category_id', { unsigned: true }),
    tags: text('tags'),
    published_at: varchar('published_at', { length: 32 }).default(''),
    rev: int('rev').notNull().default(0),
    created_at: timestamp('created_at').defaultNow(),
    updated_at: timestamp('updated_at').defaultNow(),
  },
  (t) => [
    uniqueIndex('article_drafts_user_article_unique').on(t.user_id, t.article_id),
    index('idx_article_drafts_user').on(t.user_id, t.updated_at),
  ],
);

/** 第 22 张表（新增，无损兼容）：个人主页代表项目互动舞台 */
export const projects = mysqlTable(
  'projects',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    slug: varchar('slug', { length: 120 }).notNull().unique('projects_slug_unique'),
    title: varchar('title', { length: 120 }).notNull(),
    tagline: varchar('tagline', { length: 200 }).default(''),
    description: text('description'),
    tech_stack: text('tech_stack'), // JSON string[]
    cover: varchar('cover', { length: 500 }).default(''),
    demo_url: varchar('demo_url', { length: 500 }).default(''),
    repo_url: varchar('repo_url', { length: 500 }).default(''),
    highlights: text('highlights'), // JSON string[]
    status: mysqlEnum('status', [...PROJECT_STATUS]).default('published'),
    sort: int('sort').default(0),
    created_at: timestamp('created_at').defaultNow(),
    updated_at: timestamp('updated_at').defaultNow(),
  },
  (t) => [index('idx_projects_status_sort').on(t.status, t.sort)],
);
export { serial };
