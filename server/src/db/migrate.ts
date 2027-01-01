/**
 * 幂等数据库迁移脚本（兼容既有 21 张 MySQL 8 表 + 新增第 22 张 projects 表）
 */
import { pathToFileURL } from 'node:url';
import { closeDb, getPool } from './client.js';
import { logger } from '../logger.js';

const TABLE_DDLS: Array<{ name: string; sql: string }> = [
  {
    name: 'categories',
    sql: `CREATE TABLE IF NOT EXISTS categories (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(50) NOT NULL UNIQUE,
      slug VARCHAR(80) NOT NULL UNIQUE,
      description VARCHAR(255) DEFAULT '',
      color VARCHAR(20) DEFAULT '#e4573d',
      sort INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'tags',
    sql: `CREATE TABLE IF NOT EXISTS tags (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(50) NOT NULL UNIQUE,
      slug VARCHAR(80) NOT NULL UNIQUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'articles',
    sql: `CREATE TABLE IF NOT EXISTS articles (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(200) NOT NULL,
      slug VARCHAR(220) NOT NULL UNIQUE,
      summary VARCHAR(500) DEFAULT '',
      content MEDIUMTEXT NOT NULL,
      cover VARCHAR(500) DEFAULT '',
      category_id INT UNSIGNED NULL,
      status ENUM('draft','published') DEFAULT 'draft',
      is_top TINYINT(1) DEFAULT 0,
      views INT DEFAULT 0,
      likes INT DEFAULT 0,
      allow_comment TINYINT(1) DEFAULT 1,
      allow_copy TINYINT(1) DEFAULT 1,
      published_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_articles_status_published_at (status, published_at),
      KEY idx_articles_category_id (category_id),
      CONSTRAINT fk_articles_cat FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'article_tags',
    sql: `CREATE TABLE IF NOT EXISTS article_tags (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      article_id INT UNSIGNED NOT NULL,
      tag_id INT UNSIGNED NOT NULL,
      UNIQUE KEY article_tags_article_id_tag_id_unique (article_id, tag_id),
      KEY idx_article_tags_tag_id (tag_id),
      KEY idx_article_tags_article_id (article_id),
      CONSTRAINT fk_at_article FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
      CONSTRAINT fk_at_tag FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'comments',
    sql: `CREATE TABLE IF NOT EXISTS comments (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      article_id INT UNSIGNED NOT NULL,
      parent_id INT UNSIGNED NULL,
      nickname VARCHAR(50) NOT NULL,
      email VARCHAR(100) DEFAULT '',
      website VARCHAR(200) DEFAULT '',
      content VARCHAR(2000) NOT NULL,
      ip VARCHAR(64) DEFAULT '',
      status ENUM('pending','approved','rejected') DEFAULT 'approved',
      ai_reason VARCHAR(120) DEFAULT '',
      likes INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_comments_article_status (article_id, status),
      CONSTRAINT fk_comments_article FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'links',
    sql: `CREATE TABLE IF NOT EXISTS links (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      url VARCHAR(300) NOT NULL,
      avatar VARCHAR(500) DEFAULT '',
      description VARCHAR(200) DEFAULT '',
      email VARCHAR(100) DEFAULT '',
      status ENUM('pending','approved','rejected') DEFAULT 'pending',
      sort INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_links_status_sort (status, sort)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'settings',
    sql: `CREATE TABLE IF NOT EXISTS settings (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      \`key\` VARCHAR(80) NOT NULL UNIQUE,
      \`value\` TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'users',
    sql: `CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(50) NOT NULL UNIQUE,
      password VARCHAR(200) NOT NULL,
      nickname VARCHAR(50) DEFAULT '',
      avatar VARCHAR(500) DEFAULT '',
      role VARCHAR(20) DEFAULT 'admin',
      totp_secret VARCHAR(64) NULL,
      totp_enabled TINYINT(1) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'sessions',
    sql: `CREATE TABLE IF NOT EXISTS sessions (
      jti VARCHAR(64) PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      fp VARCHAR(128) DEFAULT '',
      ip VARCHAR(64) DEFAULT '',
      ua VARCHAR(255) DEFAULT '',
      revoked TINYINT(1) DEFAULT 0,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_sessions_user_id (user_id),
      CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'audit_logs',
    sql: `CREATE TABLE IF NOT EXISTS audit_logs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NULL,
      username VARCHAR(50) DEFAULT '',
      action VARCHAR(120) NOT NULL,
      detail VARCHAR(200) DEFAULT '',
      ip VARCHAR(64) DEFAULT '',
      fp VARCHAR(128) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audit_logs_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'visits',
    sql: `CREATE TABLE IF NOT EXISTS visits (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      day DATE NOT NULL UNIQUE,
      pv INT DEFAULT 0,
      uv INT DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'messages',
    sql: `CREATE TABLE IF NOT EXISTS messages (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      nickname VARCHAR(50) NOT NULL,
      email VARCHAR(100) DEFAULT '',
      content VARCHAR(2000) NOT NULL,
      ip VARCHAR(64) DEFAULT '',
      status ENUM('pending','approved','rejected') DEFAULT 'approved',
      ai_reason VARCHAR(120) DEFAULT '',
      reply VARCHAR(2000) DEFAULT '',
      replied_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_messages_status_created (status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'gate_tickets',
    sql: `CREATE TABLE IF NOT EXISTS gate_tickets (
      jti VARCHAR(32) PRIMARY KEY,
      issued_at BIGINT NOT NULL,
      renews INT DEFAULT 0,
      expires_at TIMESTAMP NOT NULL,
      KEY idx_gate_tickets_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'ip_bans',
    sql: `CREATE TABLE IF NOT EXISTS ip_bans (
      ip VARCHAR(64) PRIMARY KEY,
      banned_until TIMESTAMP NOT NULL,
      ban_count INT DEFAULT 1,
      reason VARCHAR(120) DEFAULT '',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'visit_uv',
    sql: `CREATE TABLE IF NOT EXISTS visit_uv (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      day DATE NOT NULL,
      h VARCHAR(32) NOT NULL,
      UNIQUE KEY visit_uv_day_h_unique (day, h)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'security_config',
    sql: `CREATE TABLE IF NOT EXISTS security_config (
      id VARCHAR(16) PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'notes',
    sql: `CREATE TABLE IF NOT EXISTS notes (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      content MEDIUMTEXT NOT NULL,
      images TEXT,
      excerpt VARCHAR(500) DEFAULT '',
      mood VARCHAR(40) DEFAULT '',
      location VARCHAR(80) DEFAULT '',
      likes INT DEFAULT 0,
      is_pinned TINYINT(1) DEFAULT 0,
      status ENUM('draft','published') DEFAULT 'draft',
      published_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_notes_public_sort (status, is_pinned, published_at, id),
      KEY idx_notes_status_published_at (status, published_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'ai_sessions',
    sql: `CREATE TABLE IF NOT EXISTS ai_sessions (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      kind ENUM('admin','visitor') NOT NULL DEFAULT 'admin',
      user_id INT UNSIGNED NULL,
      token_hash VARCHAR(64) DEFAULT '',
      title VARCHAR(80) DEFAULT '新会话',
      summary TEXT,
      message_count INT DEFAULT 0,
      last_active_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_ai_sessions_user (kind, user_id, last_active_at),
      KEY idx_ai_sessions_token (token_hash, expires_at),
      CONSTRAINT fk_ai_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'ai_messages',
    sql: `CREATE TABLE IF NOT EXISTS ai_messages (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      session_id INT UNSIGNED NOT NULL,
      seq INT NOT NULL DEFAULT 0,
      role ENUM('user','assistant','tool') NOT NULL,
      content MEDIUMTEXT,
      tool_calls TEXT,
      tool_call_id VARCHAR(80) DEFAULT '',
      meta TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ai_messages_session (session_id, seq),
      CONSTRAINT fk_ai_messages_session FOREIGN KEY (session_id) REFERENCES ai_sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'ai_usage',
    sql: `CREATE TABLE IF NOT EXISTS ai_usage (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      kind ENUM('admin','visitor') NOT NULL DEFAULT 'admin',
      session_id INT UNSIGNED NULL,
      model VARCHAR(80) DEFAULT '',
      prompt_tokens INT DEFAULT 0,
      completion_tokens INT DEFAULT 0,
      total_tokens INT DEFAULT 0,
      tool_calls INT DEFAULT 0,
      tools TEXT,
      duration_ms INT DEFAULT 0,
      ok TINYINT(1) DEFAULT 1,
      error_code VARCHAR(40) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ai_usage_created (created_at, kind)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'article_drafts',
    sql: `CREATE TABLE IF NOT EXISTS article_drafts (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      article_id INT UNSIGNED NOT NULL DEFAULT 0,
      user_id INT UNSIGNED NOT NULL,
      title VARCHAR(200) DEFAULT '',
      content MEDIUMTEXT,
      slug VARCHAR(220) DEFAULT '',
      cover VARCHAR(500) DEFAULT '',
      summary VARCHAR(500) DEFAULT '',
      category_id INT UNSIGNED NULL,
      tags TEXT,
      published_at VARCHAR(32) DEFAULT '',
      rev INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY article_drafts_user_article_unique (user_id, article_id),
      KEY idx_article_drafts_user (user_id, updated_at),
      CONSTRAINT fk_drafts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
  {
    name: 'projects',
    sql: `CREATE TABLE IF NOT EXISTS projects (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      slug VARCHAR(120) NOT NULL UNIQUE,
      title VARCHAR(120) NOT NULL,
      tagline VARCHAR(200) DEFAULT '',
      description TEXT,
      tech_stack TEXT,
      cover VARCHAR(500) DEFAULT '',
      demo_url VARCHAR(500) DEFAULT '',
      repo_url VARCHAR(500) DEFAULT '',
      highlights TEXT,
      status ENUM('draft','published') DEFAULT 'published',
      sort INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_projects_status_sort (status, sort)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  },
];

export async function runMigrations(): Promise<void> {
  const pool = getPool();
  for (const t of TABLE_DDLS) {
    await pool.query(t.sql);
    logger.debug({ table: t.name }, 'table ready');
  }
  logger.info({ tables: TABLE_DDLS.length }, 'All database tables ready');
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntry) {
  runMigrations()
    .then(() => closeDb())
    .catch(async (err) => {
      logger.error({ err }, 'Migration failed');
      await closeDb();
      process.exit(1);
    });
}
