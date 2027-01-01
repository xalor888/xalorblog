import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { count, eq } from 'drizzle-orm';
import { closeDb, getDb, schema } from './client.js';
import { runMigrations } from './migrate.js';
import { logger } from '../logger.js';

const STARTER_PROJECTS = [
  {
    slug: 'project-slot-01',
    title: '代表作品一（占位）',
    tagline: '在后台「代表项目」里替换为你想展示的第一个作品。',
    description: '支持填写项目简介、技术栈标签、要点列表、封面截图、演示链接与源码仓库地址。',
    tech_stack: JSON.stringify(['TypeScript', 'Vue 3', 'Node.js']),
    highlights: JSON.stringify([
      '后台可视化增删改排，保存即同步首页深黑反转舞台',
      '支持草稿与发布态切换，未发布项目不会对外暴露',
    ]),
    cover: '',
    demo_url: '',
    repo_url: '',
    status: 'published' as const,
    sort: 10,
  },
  {
    slug: 'project-slot-02',
    title: '代表作品二（占位）',
    tagline: '另一处可随时替换的开源工具或实验作品席位。',
    description: '个人主页的滚动演播舞台会随章节进度自动平滑切换当前项目卡片与细节。',
    tech_stack: JSON.stringify(['GLSL', 'GSAP', 'Design']),
    highlights: JSON.stringify([
      '内置柔和景深切换与无障碍键盘交互支持',
      '留空链接时自动隐藏外跳按钮，不出现死链',
    ]),
    cover: '',
    demo_url: '',
    repo_url: '',
    status: 'published' as const,
    sort: 20,
  },
];

export async function seed(): Promise<void> {
  await runMigrations();
  const db = getDb();

  // 确保有至少一个管理员账号（仅当 users 表为空时创建）
  const [{ cnt: userCnt }] = await db.select({ cnt: count() }).from(schema.users);
  if (Number(userCnt) === 0) {
    const pw = process.env.SEED_ADMIN_PASSWORD || '';
    if (!pw || pw.length < 12) {
      throw new Error('首次 seed 必须设置 SEED_ADMIN_PASSWORD（≥12 位强密码）');
    }
    const hash = await bcrypt.hash(pw, 12);
    await db.insert(schema.users).values({
      username: 'admin',
      password: hash,
      nickname: 'Xalor',
      role: 'admin',
    });
    logger.info('Seeded initial admin user: admin');
  }

  // 若 projects 表为空，写入两条通用占位示例（不泄露任何私有项目名）
  const [{ cnt: projCnt }] = await db.select({ cnt: count() }).from(schema.projects);
  if (Number(projCnt) === 0) {
    await db.insert(schema.projects).values(STARTER_PROJECTS);
    logger.info({ count: STARTER_PROJECTS.length }, 'Seeded generic starter projects');
  }

  // 确保基础分类存在
  const existingCat = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(eq(schema.categories.slug, 'notes'))
    .limit(1);
  if (!existingCat.length) {
    await db.insert(schema.categories).values({
      name: '随笔',
      slug: 'notes',
      description: '日常记录与思考',
      color: '#e4573d',
      sort: 10,
    });
  }

  logger.info('Seed complete');
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntry) {
  seed()
    .then(() => closeDb())
    .catch(async (err) => {
      logger.error({ err }, 'Seed failed');
      await closeDb();
      process.exit(1);
    });
}
