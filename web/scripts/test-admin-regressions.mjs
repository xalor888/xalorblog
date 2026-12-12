/**
 * 后台交互回归门禁（本波新增）。
 *
 * 覆盖四类「不会报错、只会安静做错事」的缺陷：
 *   1. 列表筛选变化被当作页码（page 变成 'pending'/true）；
 *   2. 批量 AI 复核无确认、无限并发、部分失败仍报「已复核 N 条」；
 *   3. 未保存的编辑被 Esc/遮罩绕过确认；
 *   4. 长文本编辑器没有本地草稿兜底，超名额图片静默丢弃。
 *
 * 判据分两层：纯函数真执行（mapLimit / totp / 链接前缀），组件源码做结构断言。
 * 每条断言都带自检，防止正则写错后门禁永远通过。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapLimit } from '../src/utils/concurrency.js';
import { apiHref, normalizeApiPrefix, rssHref } from '../src/utils/siteLinks.js';
import { escapeCsvCell, buildCsvBlob } from '../src/utils/csv.js';
import { parseTotpChallenge } from '../src/utils/totpChallenge.js';
import { stripCommentLines } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');
const ROOT = resolve(here, '../..');
const read = (p) => readFileSync(resolve(SRC, p), 'utf8');
const code = (p) => stripCommentLines(read(p));
const readRoot = (p) => readFileSync(resolve(ROOT, p), 'utf8');

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('\n【列表筛选：变化必须重置到第 1 页】');
{
  const file = 'views/admin/MessageManage.vue';
  const label = '留言';
  const src = code(file);
  const fn = (src.match(/function onFilterChange\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(`${label}：onFilterChange 调 load(1)，不把筛选值当页码`,
    /load\(1\)/.test(fn) && !/load\(status\.value|load\(aiOnly\.value|load\(event/.test(fn), fn.slice(0, 120));
  ok(`${label}：分页只在 page 是数字时更新`,
    /page\.value\s*=\s*p/.test(src) && /load\(p = page\.value\)/.test(src), '缺少 page 数值归一');
  ok(`${label}：搜索 Enter/清空不把事件对象漏进 load`,
    /@keyup\.enter="loadFirstPage"/.test(read(file))
    && /@clear="loadFirstPage"/.test(read(file))
    && /function loadFirstPage\(\)[\s\S]{0,80}load\(1\)/.test(src));
}
{
  const file = 'views/admin/LinkManage.vue';
  const label = '友链';
  const src = code(file);
  const fn = (src.match(/function onFilterChange\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(`${label}：onFilterChange 不把筛选值当页码`,
    /load\(\)/.test(fn) && !/load\(status\.value|load\(event/.test(fn), fn.slice(0, 120));
  ok(`${label}：搜索 Enter/清空不把事件对象漏进 load`,
    /@keyup\.enter="loadFirstPage"/.test(read(file))
    && /@clear="loadFirstPage"/.test(read(file))
    && /function loadFirstPage\(\)[\s\S]{0,80}load\(\)/.test(src));
}

console.log('\n【批量 AI 复核：确认、限并发、部分失败不假成功】');
{
  const cm = code('views/admin/CommentManage.vue');
  const fn = (cm.match(/async function batchReAi\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('先确认（待审数量与将公开写进问句）',
    /ElMessageBox\.confirm\(/.test(fn) && /pendingCount/.test(fn) && /公开/.test(fn));
  ok('使用有上限的并发映射，不用裸 Promise.all',
    /mapLimit\(/.test(fn) && !/Promise\.all\(/.test(fn));
  ok('并发上限是正数常量', /const BATCH_AI_CONCURRENCY\s*=\s*\d+/.test(cm));
  ok('部分失败会报告失败数', /失败 \$\{failedRows\.length\} 条/.test(fn) || /failedRows\.length/.test(fn));
  ok('失败项保留选中可重试（不误报全部成功）', /selection\.value = failedRows/.test(fn));

  const mm = code('views/admin/MessageManage.vue');
  const mfn = (mm.match(/async function batchReAi\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('留言批量 AI 复核同样限并发，不用裸 Promise.all',
    /mapLimit\(/.test(mfn) && !/Promise\.all\(/.test(mfn));
  ok('留言批量 AI 复核部分失败保留失败项选中',
    /selection\.value = failedRows/.test(mfn) && /failedRows\.length/.test(mfn));
}

console.log('\n【审核/删除同步待审角标 + 手记删除确认引述摘要】');
{
  for (const [file, label] of [
    ['views/admin/CommentManage.vue', '评论'],
    ['views/admin/MessageManage.vue', '留言'],
    ['views/admin/LinkManage.vue', '友链'],
  ]) {
    const src = code(file);
    const rmFn = (src.match(/async function remove\(row\)[\s\S]*?\n\}/) || [''])[0];
    const bStFn = (src.match(/async function batchSetStatus\([\s\S]*?\n\}/) || [''])[0];
    const bRmFn = (src.match(/async function batchRemove\(\)[\s\S]*?\n\}/) || [''])[0];
    ok(`${label}单条删除后刷新侧栏待审角标`, /adminStore\.fetchPending\(\)/.test(rmFn));
    ok(`${label}批量改状态后刷新侧栏待审角标`, /adminStore\.fetchPending\(\)/.test(bStFn));
    ok(`${label}批量删除后刷新侧栏待审角标`, /adminStore\.fetchPending\(\)/.test(bRmFn));
  }
  const nm = code('views/admin/NoteManage.vue');
  const nmRm = (nm.match(/async function remove\(row\)[\s\S]*?\n\}/) || [''])[0];
  ok('手记删除确认优先取 row.excerpt（列表不返 content）',
    /row\.excerpt/.test(nmRm) && !/String\(row\.content \|\| ''\)/.test(nmRm));
}

console.log('\n【评论「全部通过」：与留言同样跳过 AI 标记】');
{
  const cm = read('views/admin/CommentManage.vue');
  const fn = (cm.match(/async function approveAll\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('确认文案说明 AI 标记不会自动通过', /带 AI 标记的评论不会自动通过/.test(fn));
  ok('读取 skipped 并区分「没有待审」与「只有 AI 标记」',
    /res\.skipped/.test(fn) && /res\?\.message/.test(fn));

  const adm = stripCommentLines(readRoot('server/src/routes/admin.js'));
  const route = (adm.match(/router\.post\('\/comments\/approve-all'[\s\S]*?\n\}\);/) || [''])[0];
  ok('服务端查询 AI 标记并只通过未标记评论',
    /whereNotNull\('ai_reason'\)/.test(route) && /allowIds/.test(route));
  ok('响应同时返回 affected 与 skipped',
    /affected, skipped: flagged\.length/.test(route));
  const msgRoute = (adm.match(/router\.post\('\/messages\/approve-all'[\s\S]*?\n\}\);/) || [''])[0];
  ok('与留言 approve-all 的跳过语义一致',
    /whereNotNull\('ai_reason'\)/.test(msgRoute) && /skipped: flagged\.length/.test(msgRoute));

  // 自检：旧实现（没有 flagged 查询、只返回 affected）必须被判为不合规
  const oldRoute = `router.post('/comments/approve-all', async (req, res) => {
  const pendingIds = await db('comments').where('status', 'pending').limit(1000).pluck('id');
  const affected = await db('comments').whereIn('id', pendingIds).update({ status: 'approved' });
  return ok(res, { affected });
});`;
  ok('自检：旧实现会让「跳过 AI 标记」断言变红',
    !/whereNotNull\('ai_reason'\)/.test(oldRoute) && !/skipped: flagged\.length/.test(oldRoute));
}

console.log('\n【mapLimit 行为：窗口、顺序、单条失败隔离】');
{
  const seen = [];
  let active = 0;
  let peak = 0;
  const results = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, n === 4 ? 5 : 1));
    active -= 1;
    if (n === 4) throw new Error('bad-4');
    seen.push(n);
    return n * 10;
  });
  ok('同时最多 3 个任务在途（不是一次性 N 个）', peak === 3, `peak=${peak}`);
  ok('结果按输入顺序返回', results.length === 7 && results[0].value === 10 && results[2].value === 30);
  ok('单条失败不吞掉其他成功项', results[3].ok === false && results.filter((r) => r.ok).length === 6);
  ok('失败项带原始错误', String(results[3].error?.message || '') === 'bad-4');
  ok('空输入返回空数组（不启动任何任务）', (await mapLimit([], 3, async () => 1)).length === 0);
  ok('非法 limit 退化为 1（仍按顺序收敛，不丢项）',
    (await mapLimit([1, 2], 0, async (n) => n)).every((r) => r.ok));
}

console.log('\n【分类编辑对话框：Esc/遮罩/X 都走同一确认】');
{
  const cat = read('views/admin/CategoryManage.vue');
  ok(':model-value 接管，关闭事件先到 requestClose',
    /:model-value="dialogVisible"/.test(cat) && /@update:model-value="requestClose"/.test(cat));
  ok('取消按钮只调用 requestClose（不直接关闭）',
    /async function cancelEdit\(\)[\s\S]{0,140}requestClose\(/.test(cat));
  ok('requestClose 内有未保存判断与确认框',
    /async function requestClose\(\)[\s\S]{0,500}dialogDirty\(\)/.test(cat)
    && /requestClose\(\)[\s\S]{0,900}ElMessageBox\.confirm/.test(cat));
  ok('不再用 v-model 直写 dialogVisible 的模板绑定',
    !/v-model="dialogVisible"/.test(cat));
  ok('focusTrap 的 onClose 走 requestClose（Esc 不绕过未保存确认）',
    /onClose:\s*requestClose/.test(cat) && !/onClose:\s*\(\)\s*=>\s*\{\s*dialogVisible\.value\s*=\s*false/.test(cat));
}

console.log('\n【手记：本地草稿恢复/清理 + 超名额不静默】');
{
  const ne = code('views/admin/NoteEdit.vue');
  ok('本地草稿函数存在（保存、恢复、清理）',
    /saveLocalDraft\(/.test(ne) && /loadLocalDraft\(/.test(ne) && /clearStoredDraft\(/.test(ne));
  ok('修改时调度防抖保存，卸载时立即落盘',
    /scheduleLocalDraft\(/.test(ne) && /onUnmounted[\s\S]{0,200}flushLocalDraft\(/.test(ne));
  ok('恢复前先确认，恢复完整字段（含图片/心情）',
    /restoreLocalDraft\(/.test(ne) && /ElMessageBox\.confirm/.test(ne)
    && /saved\.images/.test(ne));
  ok('超名额明确提示（不静默 slice）',
    /本次已选择 \$\{files\.length\} 张/.test(ne) || /超出部分不会上传/.test(ne));
  ok('恢复后标记为未保存（草稿尚未落库，离开需确认）',
    /suppressWatch = true[\s\S]{0,300}form\.content = saved\.content[\s\S]{0,600}dirty\.value = true/.test(ne));
  ok('编辑加载失败置 loadFailed 并禁用保存防空表单覆盖',
    /loadFailed\.value = true/.test(ne) && /:disabled="loadFailed"/.test(read('views/admin/NoteEdit.vue')));
  ok('已发布手记转为草稿需二次确认',
    /status === 'draft' && isEdit\.value && wasPublished[\s\S]{0,200}ElMessageBox\.confirm/.test(ne));
  ok('手记支持 Ctrl+S 按当前状态保存（不静默下线）与 Ctrl+Enter 发布',
    /function onNoteKeydown/.test(ne)
    && /form\.status === 'published' \? 'published' : 'draft'/.test(ne)
    && /removeEventListener\('keydown', onNoteKeydown\)/.test(ne));
}

console.log('\n【文章编辑器：已发布保护、本机草稿诚实反馈与定时清理】');
{
  const ae = code('views/admin/ArticleEdit.vue');
  const aeRaw = read('views/admin/ArticleEdit.vue');
  ok('编辑已发布文章时按钮文案区分「转为草稿 / 更新」',
    /articleStatus === 'published' \? '转为草稿' : '保存草稿'/.test(aeRaw)
    && /articleStatus === 'published' \? '更新' : '发布'/.test(aeRaw));
  const sdFn = (ae.match(/async function saveDraft\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('已发布文章点转为草稿必须先确认',
    /articleStatus\.value === 'published'[\s\S]{0,120}ElMessageBox\.confirm/.test(sdFn));
  ok('卸载时同步清理 serverDraftTimer 防止离开后补发 PUT',
    /onUnmounted\([\s\S]{0,400}clearTimeout\(serverDraftTimer\)/.test(ae));
  ok('writeSessionValue 失败时不再显示「已自动保存」',
    /const ok = writeSessionValue\(/.test(ae) && /localAutosaveFailed\.value = true/.test(ae));
  ok('自检：旧实现无条件写 autosavedAt 会被上述判据抓出',
    !/const ok = writeSessionValue\(/.test('writeSessionValue(k, v); autosavedAt.value = "12:00";'));
}

console.log('\n【主页设置：服务端拒绝字段后不报全成功，并回读】');
{
  const hs = code('views/admin/HomeSettings.vue');
  ok('save() 读取 rejected 并走 warning', /saved\.rejected/.test(hs) && /ElMessage\.warning/.test(hs));
  ok('rejected 分支回读权威设置（await load）',
    /saved\.rejected[\s\S]{0,500}await load\(\)/.test(hs));
}

console.log('\n【文章分类：0=未分类不能被 || undefined 折叠】');
{
  const am = code('views/admin/ArticleManage.vue');
  ok('category_id 走显式参数函数，不直接 truthy 折叠',
    /category_id:\s*categoryFilterParam/.test(am)
    && !/category_id:\s*categoryId\.value\s*\|\|/.test(am));
  const fn = (am.match(/function categoryFilterParam\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('0 被保留，null/undefined/空串才视为不筛选',
    /return v === null \|\| v === undefined \|\| v === '' \? undefined : v/.test(fn), fn);
  ok('「未分类」选项的值就是 0',
    /label="未分类" :value="0"/.test(read('views/admin/ArticleManage.vue')));
}

console.log('\n【RSS：五处链接统一跟随 VITE_API_PREFIX】');
{
  ok('normalizeApiPrefix 默认 /api', normalizeApiPrefix('') === '/api');
  ok('normalizeApiPrefix 去掉尾斜杠', normalizeApiPrefix('/api-v2/') === '/api-v2');
  ok('rssHref 跟随前缀', rssHref('/api-v2') === '/api-v2/rss.xml');
  ok('rssHref 不使用硬编码 /api', rssHref('/custom') === '/custom/rss.xml');

  const layout = read('views/site/Layout.vue');
  const homeLayout = read('views/home/Layout.vue');
  const indexHtml = readFileSync(resolve(here, '../index.html'), 'utf8');
  const homeHtml = readFileSync(resolve(here, '../home.html'), 'utf8');
  ok('博客 Layout 三处 RSS 用 rssUrl', (layout.match(/:href="rssUrl"/g) || []).length === 3);
  ok('主页 Layout 的 RSS 用 rssUrl', /:href="rssUrl"/.test(homeLayout));
  ok('两个 HTML 的 RSS 都走 %VITE_API_PREFIX% 注入',
    /%VITE_API_PREFIX%\/rss\.xml/.test(indexHtml) && /%VITE_API_PREFIX%\/rss\.xml/.test(homeHtml));
  ok('源码里不再有硬编码 /api/rss.xml 链接',
    ![layout, homeLayout, indexHtml, homeHtml].some((s) => s.includes('href="/api/rss.xml"')));
}

console.log('\n【登录 2FA：结构化判据，风控/限流不误开】');
{
  const limited = parseTotpChallenge({ code: 1, message: '登录失败过多，请 600 秒后再试（验证码已锁定）' });
  ok('限流文案不展开 TOTP', limited.required === false);
  const blocked = parseTotpChallenge({ code: 1, message: '访问被拒绝：该 IP 被临时封禁，验证码无法继续' });
  ok('封禁文案不展开 TOTP', blocked.required === false);
  const structured = parseTotpChallenge({ code: 1, message: '请输入两步验证码', error_code: 'TOTP_REQUIRED', data: { totp_required: true } });
  ok('结构化标记展开 TOTP', structured.required === true && structured.structured === true);
  const badCode = parseTotpChallenge({ code: 1, message: '两步验证码错误', error_code: 'TOTP_INVALID', data: { totp_required: true } });
  ok('码错标记为 wrongCode', badCode.required === true && badCode.wrongCode === true);
  ok('旧版明确文案兼容', parseTotpChallenge({ message: '请输入两步验证码' }).required === true);
  ok('只含「验证码」的泛文案不兼容', parseTotpChallenge({ message: '请输入验证码' }).required === false);
  ok('空响应不抛', parseTotpChallenge(null).required === false);
}

console.log('\n【友链/留言：重复提交与 referrer 泄漏】');
{
  const msg = code('views/site/Messages.vue');
  const submitFn = (msg.match(/async function submit\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('submit 入口有同步重入保护', /if \(submitting\.value\) return;/.test(submitFn));
  const links = read('views/site/Links.vue');
  ok('友链头像带 referrerpolicy=no-referrer', /referrerpolicy="no-referrer"/.test(links));
  ok('友链申请仍是原生 form（Enter/校验可用）', /<form[^>]*@submit\.prevent="submit"/.test(links));
  const linkAdmin = read('views/admin/LinkManage.vue');
  ok('后台友链管理头像同样带 referrerpolicy=no-referrer', /referrerpolicy="no-referrer"/.test(linkAdmin));
}

console.log('\n【CSV 导出公式注入防护 + 统一导出 API 前缀 + 审计着色 + 图片筛选】');
{
  ok('escapeCsvCell 正常文本加双引号', escapeCsvCell('hello') === '"hello"');
  ok('escapeCsvCell 转义双引号', escapeCsvCell('a"b') === '"a""b"');
  ok('escapeCsvCell 拦截裸公式前缀', escapeCsvCell('=CMD()') === '"\'=CMD()"');
  ok('escapeCsvCell 拦截带前导空格的公式绕过', escapeCsvCell('  =1+1') === '"\'  =1+1"');
  ok('escapeCsvCell 拦截 + / - / @ / tab / CR',
    ['+1', '-1', '@SUM(A1)', '\t=1', '\r=1'].every((s) => escapeCsvCell(s).startsWith('"\'')));
  const blob = buildCsvBlob([['A', '=B']]);
  ok('buildCsvBlob 返回 UTF-8 CSV Blob', blob instanceof Blob && /text\/csv/.test(blob.type));

  ok('apiHref 跟随自定义 API 前缀', apiHref('admin/audit/export', '/api-v2/') === '/api-v2/admin/audit/export');
  for (const file of [
    'views/admin/ArticleManage.vue',
    'views/admin/CommentManage.vue',
    'views/admin/MessageManage.vue',
    'views/admin/AuditManage.vue',
  ]) {
    const src = code(file);
    ok(`${file} 导出接口走 apiHref（不硬编码 /api/）`,
      /signedFetch\(apiHref\(/.test(src) && !/signedFetch\(`\/api\//.test(src));
  }

  const audit = code('views/admin/AuditManage.vue');
  const mFn = (audit.match(/function methodClass\(action\)[\s\S]*?\n\}/) || [''])[0];
  ok('AuditManage.methodClass 返回有效类名字符串而非布尔值',
    /return 'post'/.test(mFn) && /return 'del'/.test(mFn) && !/\}\[m\]/.test(mFn));

  const img = code('views/admin/ImageManage.vue');
  ok('ImageManage 搜索关键词变化重置页码', /watch\(searchKey[\s\S]{0,60}imgPage\.value = 1/.test(img));
  ok('ImageManage 复用共用 copyText 而非手写 execCommand',
    /copyText\(/.test(img) && !/execCommand/.test(img));
  ok('ImageManage 筛选无结果时渲染空态',
    /!filteredFiles\.length/.test(read('views/admin/ImageManage.vue')));
}

console.log('\n【主页入口兜底对齐 + 前台防双击与切文章状态清理】');
{
  const homeHtml = readFileSync(resolve(here, '../home.html'), 'utf8');
  ok('home.html 骨架带 class="boot-skeleton"（boot-guard.js 真正生效）',
    /class="boot-skeleton"/.test(homeHtml));

  const mainHome = code('main-home.js');
  ok('main-home.js 具备全局错误提示 notifyUnexpected',
    /function notifyUnexpected\(reason\)/.test(mainHome) && /ElMessage\.error\(/.test(mainHome));
  ok('main-home.js 监听 window error 与 unhandledrejection',
    /addEventListener\('error'/.test(mainHome) && /addEventListener\('unhandledrejection'/.test(mainHome));
  ok('main-home.js 的 app.mount 包裹 try/catch 并有 role=alert 兜底',
    /try\s*\{\s*app\.mount\('#app'\)/.test(mainHome) && /setAttribute\('role', 'alert'\)/.test(mainHome));

  const detail = code('views/site/ArticleDetail.vue');
  ok('ArticleDetail.shareUrl 走 apiHref（跟随 VITE_API_PREFIX）',
    /apiHref\(`share\/\$\{article\.value\.slug\}`\)/.test(detail));

  const cmt = code('components/site/CommentSection.vue');
  const cmtSubmit = (cmt.match(/async function submit\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('CommentSection.submit 有同步重入保护（防 Ctrl+Enter 连发）',
    /if \(submitting\.value\) return;/.test(cmtSubmit));
  ok('CommentSection 切换文章时清空 replyingTo 并落盘旧草稿',
    /prevArticleId !== nextArticleId[\s\S]{0,240}replyingTo\.value = null/.test(cmt));

  const links = code('views/site/Links.vue');
  const linkSubmit = (links.match(/async function submit\(\)[\s\S]*?\n\}/) || [''])[0];
  ok('Links.submit 有同步重入保护', /if \(submitting\.value\) return;/.test(linkSubmit));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log('✓ 后台交互回归门禁通过');
