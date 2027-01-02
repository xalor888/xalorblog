import { z } from 'zod';
import {
  ARTICLE_STATUS,
  HERO_STATUS,
  PROJECT_STATUS,
  REVIEW_STATUS,
} from './enums.js';

/** 统一 API 响应信封 */
export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
  errorCode?: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  has_more?: boolean;
}

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

export const articleCreateSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(200),
  slug: z.string().trim().max(220).optional(),
  summary: z.string().max(500).optional(),
  content: z.string().max(100_000).default(''),
  cover: z.string().max(500).optional().nullable(),
  category_id: z.coerce.number().int().positive().nullable().optional(),
  tags: z.array(z.union([z.string().trim().min(1).max(50), z.coerce.number().int().positive()])).max(20).optional(),
  status: z.enum(ARTICLE_STATUS).default('draft'),
  is_top: z.boolean().optional(),
  allow_comment: z.boolean().optional(),
  allow_copy: z.boolean().optional(),
  published_at: z.string().nullable().optional(),
});

export const articleUpdateSchema = articleCreateSchema.partial();

export const noteCreateSchema = z.object({
  content: z.string().trim().min(1, '内容不能为空').max(50_000),
  images: z.array(z.string().max(500)).max(9).optional(),
  excerpt: z.string().max(500).optional(),
  mood: z.string().max(40).optional(),
  location: z.string().max(80).optional(),
  is_pinned: z.boolean().optional(),
  status: z.enum(ARTICLE_STATUS).default('draft'),
  published_at: z.string().nullable().optional(),
});

export const noteUpdateSchema = noteCreateSchema.partial();

export const projectCreateSchema = z.object({
  title: z.string().trim().min(1, '项目名称不能为空').max(120),
  slug: z.string().trim().max(120).optional(),
  tagline: z.string().trim().max(200).default(''),
  description: z.string().max(5000).default(''),
  tech_stack: z.array(z.string().trim().min(1).max(40)).max(16).default([]),
  cover: z.string().max(500).optional().nullable(),
  demo_url: z.string().max(500).optional().nullable(),
  repo_url: z.string().max(500).optional().nullable(),
  highlights: z.array(z.string().trim().min(1).max(160)).max(8).default([]),
  status: z.enum(PROJECT_STATUS).default('published'),
  sort: z.coerce.number().int().min(-1000).max(10000).default(0),
});

export const projectUpdateSchema = projectCreateSchema.partial();

export const categorySchema = z.object({
  name: z.string().trim().min(1, '分类名不能为空').max(50),
  slug: z.string().trim().max(80).optional(),
  description: z.string().max(255).default(''),
  color: z.string().trim().max(20).default('#e4573d'),
  sort: z.coerce.number().int().min(0).max(1000).default(0),
});

export const tagSchema = z.object({
  name: z.string().trim().min(1, '标签名不能为空').max(50),
  slug: z.string().trim().max(80).optional(),
});

export const commentSubmitSchema = z.object({
  article_id: z.coerce.number().int().positive(),
  parent_id: z.coerce.number().int().positive().nullable().optional(),
  nickname: z.string().trim().min(1, '请填写昵称').max(50),
  email: z.string().max(100).optional().default(''),
  website: z.string().max(200).optional().default(''),
  content: z.string().trim().min(1, '请填写评论内容').max(2000),
  form_token: z.string().optional(),
});

export const messageSubmitSchema = z.object({
  nickname: z.string().trim().min(1, '请填写昵称').max(50),
  email: z.string().max(100).optional().default(''),
  content: z.string().trim().min(1, '请填写留言内容').max(2000),
  form_token: z.string().optional(),
});

export const linkSubmitSchema = z.object({
  name: z.string().trim().min(1, '请填写站点名称').max(80),
  url: z.string().trim().min(1, '请填写站点地址').max(300),
  avatar: z.string().max(500).optional().default(''),
  description: z.string().max(200).optional().default(''),
  email: z.string().max(100).optional().default(''),
  form_token: z.string().optional(),
});

export const reviewStatusSchema = z.object({
  status: z.enum(REVIEW_STATUS),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(200),
  totp: z.string().trim().max(16).optional(),
  totp_code: z.string().trim().max(16).optional(),
});

export interface HomeSummaryPost {
  id: number;
  title: string;
  slug: string;
  summary: string;
  cover: string;
  published_at: string | null;
}

export interface HomeSummaryNote {
  id: number;
  excerpt: string;
  cover: string;
  cover_thumb?: string;
  image_count: number;
  mood: string;
  location: string;
  likes: number;
  is_pinned: boolean;
  published_at: string | null;
}

export interface ShowcaseProject {
  id: number;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  tech_stack: string[];
  cover: string;
  demo_url: string;
  repo_url: string;
  highlights: string[];
  status?: 'draft' | 'published';
  sort: number;
}

export interface HomeSummary {
  site_name: string;
  site_desc: string;
  avatar: string;
  announcement: string;
  icp: string;
  home_site_url: string;
  hero: {
    greeting: string;
    role: string;
    quote: string;
    status: (typeof HERO_STATUS)[number];
    image?: string;
  };
  card: {
    tagline: string;
    location: string;
    email: string;
    url: string;
    motto: string;
  };
  since_date: string;
  running_days: number;
  about_excerpt: string;
  social: {
    github: string;
    weibo: string;
    email: string;
    extra: Array<{ label: string; url: string }>;
  };
  links: Array<{ id: number; name: string; url: string; avatar: string; description: string }>;
  stats: {
    article_count: number;
    note_count: number;
    project_count: number;
  };
  recent_posts: HomeSummaryPost[];
  recent_notes: HomeSummaryNote[];
  projects: ShowcaseProject[];
}
