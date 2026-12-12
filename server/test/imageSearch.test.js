/**
 * 多源合规搜图套件（零真实网络、零 DB）
 *
 * 覆盖：
 *   A. 中文 / 英文关键词支持（Pexels locale=zh-CN、Unsplash lang=zh、Openverse / Wikimedia UTF-8 直传）
 *   B. 四个图库适配器（Openverse / Pexels / Unsplash / Wikimedia）的请求、鉴权与归一化
 *   C. 合规底线：缺 license / 缺来源页 / 非 https / 私网 IP / 矢量图 / 低分辨率一律过滤
 *   D. 缺 Key 与上游故障自动降级到免 Key 图库（Pexels/Unsplash 无 Key → Openverse → Wikimedia）
 *   E. 封面直用兼容（结果 url 均可通过 aiWriter.validateWriterToolCall('set_cover')）
 *   F. 缓存命中与隔离、超时与源码契约（redirect: 'error'、TTL、容量上限）
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const fs = require('fs');
const path = require('path');
const { stripCommentLines } = require('./helpers/sourceText');
const {
  IMAGESEARCH_PROVIDERS,
  hasCjk,
  formatOpenverseLicense,
  normalizeImageItem,
  resolveImageSearchConfig,
  resolveProviderChain,
  searchImages,
} = require('../src/utils/imageSearch');
const { validateWriterToolCall } = require('../src/utils/aiWriter');

let passCount = 0;
let failCount = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passCount += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failCount += 1;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const realFetch = global.fetch;
let calls = [];

function mockFetch(respond) {
  calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return respond(String(url), init);
  };
}

const jsonRes = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
  text: async () => '',
});

let seq = 0;
const uniq = (tag) => `${tag}-${++seq}`;

async function run() {
  console.log('=== A. 基础输入、中文检测与许可格式化 ===');
  {
    check('支持 5 个后端模式', IMAGESEARCH_PROVIDERS.join(',') === 'auto,openverse,pexels,unsplash,wikimedia');
    check('hasCjk 正确识别中文', hasCjk('雪山日出') === true && hasCjk('Vue 编程') === true && hasCjk('mountain') === false);
    check('formatOpenverseLicense 规范化 CC 协议',
      formatOpenverseLicense('by', '4.0') === 'CC BY 4.0'
      && formatOpenverseLicense('by-sa', '2.0') === 'CC BY-SA 2.0'
      && formatOpenverseLicense('cc0', '1.0') === 'CC0 1.0'
      && formatOpenverseLicense('pdm', '1.0') === 'Public Domain');

    mockFetch(() => jsonRes({}));
    const empty = await searchImages('   ');
    check('空搜索词直接返回错误且不发请求', empty.ok === false && empty.error === '搜索词为空' && calls.length === 0);
  }

  console.log('\n=== B. Openverse（免 Key 默认主力，支持中文） ===');
  {
    mockFetch(() => jsonRes({
      results: [
        {
          url: 'https://live.staticflickr.com/65535/sunrise.jpg',
          thumbnail: 'https://api.openverse.org/v1/images/abc/thumb/',
          title: '雪山日出',
          creator: 'Alice Zhang',
          license: 'by',
          license_version: '4.0',
          foreign_landing_url: 'https://www.flickr.com/photos/alice/12345',
          width: 1600,
          height: 900,
        },
        // 不合规样本：缺来源页 → 必须过滤
        {
          url: 'https://cdn.example.com/no-page.jpg',
          title: '无来源页',
          creator: 'Bob',
          license: 'by',
          foreign_landing_url: '',
          width: 1200,
          height: 800,
        },
        // 不安全样本：内网 IP → 必须过滤
        {
          url: 'https://192.168.1.10/secret.jpg',
          title: '内网图',
          creator: 'Evil',
          license: 'cc0',
          foreign_landing_url: 'https://example.com/p',
          width: 1200,
          height: 800,
        },
        // 矢量图 SVG → 过滤
        {
          url: 'https://cdn.example.com/icon.svg',
          title: 'SVG',
          creator: 'Vec',
          license: 'cc0',
          foreign_landing_url: 'https://example.com/svg',
          width: 1200,
          height: 800,
        },
        // 分辨率过小 → 过滤
        {
          url: 'https://cdn.example.com/tiny.jpg',
          title: '小图',
          creator: 'Tiny',
          license: 'by',
          foreign_landing_url: 'https://example.com/tiny',
          width: 320,
          height: 200,
        },
      ],
    }));
    const r = await searchImages('雪山日出', { provider: 'auto' });
    check('Openverse 免 Key 命中中文查询', r.ok === true && r.source === 'openverse' && r.fallback === false);
    check('过滤掉无来源页/内网/SVG/小图，仅保留合规项', r.images.length === 1, JSON.stringify(r.images));
    const img = r.images[0];
    check('结果完整携带 license + creator + page + source',
      img.license === 'CC BY 4.0'
      && img.creator === 'Alice Zhang'
      && img.page === 'https://www.flickr.com/photos/alice/12345'
      && img.source === 'openverse');
    check('请求 URL 含编码后的中文且显式 redirect:error',
      calls[0].url.startsWith('https://api.openverse.org/v1/images/?')
      && calls[0].url.includes(encodeURIComponent('雪山日出'))
      && calls[0].init.redirect === 'error');
    check('结果 url 可直接通过 set_cover 工具校验',
      validateWriterToolCall({ name: 'set_cover', args: { url: img.url } }).ok === true);
  }

  console.log('\n=== C. Pexels 与 Unsplash（中文参数自动附加 + 合规元数据） ===');
  {
    mockFetch(() => jsonRes({
      photos: [
        {
          width: 1920,
          height: 1080,
          url: 'https://www.pexels.com/photo/coffee-123/',
          photographer: 'Chen Wei',
          alt: '手冲咖啡与笔记本电脑',
          src: {
            large2x: 'https://images.pexels.com/photos/123/large2x.jpeg',
            large: 'https://images.pexels.com/photos/123/large.jpeg',
            medium: 'https://images.pexels.com/photos/123/medium.jpeg',
          },
        },
      ],
    }));
    const px = await searchImages('手冲咖啡', { provider: 'pexels', apiKey: 'pexels-key-123' });
    check('Pexels 中文查询自动附加 locale=zh-CN',
      calls[0].url.includes('locale=zh-CN')
      && calls[0].init.headers.Authorization === 'pexels-key-123'
      && calls[0].init.redirect === 'error');
    check('Pexels 返回合规许可、作者、来源页',
      px.source === 'pexels' && px.fallback === false && px.images.length === 1
      && px.images[0].license === 'Pexels License'
      && px.images[0].creator === 'Chen Wei'
      && px.images[0].page === 'https://www.pexels.com/photo/coffee-123/');

    mockFetch(() => jsonRes({
      results: [
        {
          width: 2400,
          height: 1600,
          alt_description: '终端代码屏幕',
          urls: {
            regular: 'https://images.unsplash.com/photo-abc?w=1080',
            small: 'https://images.unsplash.com/photo-abc?w=400',
          },
          user: { name: 'Lin Tao' },
          links: { html: 'https://unsplash.com/photos/abc' },
        },
      ],
    }));
    const un = await searchImages('代码编程', { provider: 'unsplash', apiKey: 'unsplash-key-456' });
    check('Unsplash 中文查询自动附加 lang=zh 且使用 Client-ID 头',
      calls[0].url.includes('lang=zh')
      && calls[0].init.headers.Authorization === 'Client-ID unsplash-key-456'
      && calls[0].init.redirect === 'error');
    check('Unsplash 返回合规许可、作者、来源页且可直接设封面',
      un.source === 'unsplash' && un.images.length === 1
      && un.images[0].license === 'Unsplash License'
      && un.images[0].creator === 'Lin Tao'
      && un.images[0].page === 'https://unsplash.com/photos/abc'
      && validateWriterToolCall({ name: 'set_cover', args: { url: un.images[0].url } }).ok === true);
  }

  console.log('\n=== D. 缺 Key 与上游故障自动降级到免 Key 图库 ===');
  {
    const ch1 = resolveProviderChain('pexels', '');
    check('Pexels 无 Key 时链条自动降级为 openverse → wikimedia',
      ch1.chain.join(',') === 'openverse,wikimedia' && ch1.degradedFrom === 'pexels');

    const ch2 = resolveProviderChain('unsplash', '');
    check('Unsplash 无 Key 时链条自动降级为 openverse → wikimedia',
      ch2.chain.join(',') === 'openverse,wikimedia' && ch2.degradedFrom === 'unsplash');

    // Openverse 失败时，auto 模式自动回退 Wikimedia Commons
    mockFetch((url) => {
      if (url.includes('api.openverse.org')) return jsonRes({}, 503);
      return jsonRes({
        query: {
          pages: {
            1: {
              index: 1,
              title: 'File:Kyoto_Autumn.jpg',
              imageinfo: [{
                url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto_Autumn.jpg',
                thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Kyoto_Autumn.jpg/800px-Kyoto_Autumn.jpg',
                width: 2000,
                height: 1333,
                descriptionurl: 'https://commons.wikimedia.org/wiki/File:Kyoto_Autumn.jpg',
                extmetadata: {
                  Artist: { value: '<span>Tanaka</span>' },
                  LicenseShortName: { value: 'CC BY-SA 4.0' },
                },
              }],
            },
          },
        },
      });
    });
    const fb = await searchImages(uniq('京都红叶'), { provider: 'auto' });
    check('Openverse 503 时自动降级到 Wikimedia 并成功返回',
      fb.ok === true && fb.source === 'wikimedia' && fb.fallback === true && fb.images.length === 1,
      JSON.stringify({ source: fb.source, fallback: fb.fallback, count: fb.images.length }));
    check('Wikimedia 结果使用 800px 直链且剥离作者 HTML 标签',
      fb.images[0].url.includes('800px-')
      && fb.images[0].creator === 'Tanaka'
      && fb.images[0].license === 'CC BY-SA 4.0'
      && fb.images[0].page === 'https://commons.wikimedia.org/wiki/File:Kyoto_Autumn.jpg');
    check('两次请求分别是 openverse 与 wikimedia',
      calls.length === 2 && calls[0].url.includes('openverse') && calls[1].url.includes('wikimedia'));

    // Pexels 缺 Key 时不请求 Pexels，直接打免 Key Openverse
    mockFetch(() => jsonRes({
      results: [{
        url: 'https://cdn.example.com/ok.jpg',
        title: 'Fallback Photo',
        creator: 'Author',
        license: 'cc0',
        license_version: '1.0',
        foreign_landing_url: 'https://example.com/photo/1',
        width: 1200,
        height: 800,
      }],
    }));
    const noKeyPexels = await searchImages(uniq('森林'), { provider: 'pexels', apiKey: '' });
    check('Pexels 缺 Key 不发 Pexels 请求，直接降级至 Openverse 且带 fallbackReason',
      noKeyPexels.source === 'openverse' && noKeyPexels.fallback === true
      && /降级/.test(noKeyPexels.fallbackReason || '')
      && calls.length === 1 && calls[0].url.includes('openverse'));
  }

  console.log('\n=== E. 归一化边界与配置解析 ===');
  {
    check('缺 license 的结果被拒绝（合规底线）',
      normalizeImageItem({ url: 'https://a.com/1.jpg', page: 'https://a.com/p', creator: 'x', license: '', width: 800 }, 'openverse') === null);
    check('http 来源页被拒绝',
      normalizeImageItem({ url: 'https://a.com/1.jpg', page: 'http://a.com/p', creator: 'x', license: 'CC0', width: 800 }, 'openverse') === null);
    check('resolveImageSearchConfig 正确识别是否配置 Key',
      resolveImageSearchConfig({ imagesearch_provider: 'pexels', imagesearch_api_key: 'k123' }).keyConfigured === true
      && resolveImageSearchConfig({ imagesearch_provider: 'auto' }).ready === true);
  }

  console.log('\n=== F. 缓存与源码契约 ===');
  {
    const q = uniq('缓存图');
    mockFetch(() => jsonRes({
      results: [{
        url: 'https://cdn.example.com/c.jpg',
        title: 'Cached',
        creator: 'C',
        license: 'by',
        license_version: '4.0',
        foreign_landing_url: 'https://example.com/c',
        width: 1000,
        height: 700,
      }],
    }));
    const first = await searchImages(q, { provider: 'auto' });
    const second = await searchImages(q, { provider: 'auto' });
    check('相同查询第二次命中缓存不再发请求', calls.length === 1 && first.cached === undefined && second.cached === true);

    const src = stripCommentLines(fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'imageSearch.js'), 'utf8'));
    check('缓存有 TTL 与上限常量', /CACHE_TTL\s*=\s*\d+/.test(src) && /CACHE_MAX\s*=\s*\d+/.test(src));
    check('所有 fetch 显式 redirect: error',
      (src.match(/await fetch\(/g) || []).length === (src.match(/redirect:\s*'error'/g) || []).length);
  }

  global.fetch = realFetch;
  console.log(`\nimageSearch 套件结果: ${passCount} 通过, ${failCount} 失败`);
  if (failCount) process.exit(1);
}

run().catch((e) => {
  global.fetch = realFetch;
  console.error('测试执行异常:', e);
  process.exit(1);
});
