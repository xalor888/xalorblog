/**
 * 上传路径白名单与目录枚举的单元测试（零 DB、零网络、零服务）。
 *
 * 这组断言锁的是三条互相咬合的契约：
 *   1. `safeUploadRel`（sanitize.js）—— 什么算合法的上传相对路径；
 *   2. `resolveUploadPath` / `listUploadFiles`（utils/uploads.js）—— 同一套规则在
 *      文件系统层必须一致，否则会出现「能设成封面但列表里看不到」「清理扫不到」；
 *   3. `safeCover` —— 封面字段接受 `/uploads/<rel>`，且**不接受** `..` 与三层以上。
 *
 * 背景缺陷：白名单曾只认单段（`^/uploads/[A-Za-z0-9._-]+$`），而 AI 转存图落在
 * `/uploads/ai/<name>` —— 这类图当封面会被静默置空，孤儿清理与列表又都只扫顶层。
 * 同时旧正则能匹配 `/uploads/..`（`[A-Za-z0-9._-]+` 包含点），一旦被删除接口复用
 * 就是路径穿越。下面的用例把这两件事一起钉住。
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { safeUploadRel, safeCover } = require('../src/utils/sanitize');
const {
  resolveUploadPath,
  listUploadFiles,
  removeThumb,
  cleanupOrphanThumbs,
  validateSvgBuffer,
} = require('../src/utils/uploads');

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('=== A. safeUploadRel：合法形态 ===');
ok('单段文件名', safeUploadRel('a1b2c3.png') === 'a1b2c3.png');
ok('一层子目录（AI 转存图）', safeUploadRel('ai/x.png') === 'ai/x.png');
ok('剥离前导斜杠', safeUploadRel('/ai/x.png') === 'ai/x.png');
ok('带多点扩展名', safeUploadRel('ai/x.min.webp') === 'ai/x.min.webp');
ok('下划线/连字符开头', safeUploadRel('_tmp/a-b.jpg') === '_tmp/a-b.jpg');

console.log('\n=== B. safeUploadRel：拒绝形态 ===');
ok('空串', safeUploadRel('') === '');
ok('非字符串', safeUploadRel(null) === '' && safeUploadRel(42) === '');
ok('单点段', safeUploadRel('.') === '', safeUploadRel('.'));
ok('双点段（旧正则能通过）', safeUploadRel('..') === '', safeUploadRel('..'));
ok('中间穿越', safeUploadRel('a/../b') === '', safeUploadRel('a/../b'));
ok('三层（当前没有生产者）', safeUploadRel('a/b/c.png') === '');
ok('隐藏文件（以点开头）', safeUploadRel('.env') === '');
ok('反斜杠（Windows 分隔符）', safeUploadRel('ai\\x.png') === '');
ok('空格与百分号', safeUploadRel('a b.png') === '' && safeUploadRel('a%2fb.png') === '');
ok('查询串被拒（含 ?）', safeUploadRel('x.png?v=1') === '');

console.log('\n=== C. safeCover：封面字段的上传白名单 ===');
ok('/logo.png 仍然放行', safeCover('/logo.png') === '/logo.png');
ok('单段上传路径放行', safeCover('/uploads/a.png') === '/uploads/a.png');
ok('ai/ 子目录放行（缺陷修复点）', safeCover('/uploads/ai/a.png') === '/uploads/ai/a.png');
ok('/uploads/.. 被拒（路径穿越）', safeCover('/uploads/..') === '', safeCover('/uploads/..'));
ok('/uploads/a/../b 被拒', safeCover('/uploads/a/../b') === '');
ok('三层被拒', safeCover('/uploads/a/b/c.png') === '');
ok('外链仍走 safeUrl', safeCover('https://example.com/a.png') === 'https://example.com/a.png');

console.log('\n=== D. resolveUploadPath：解析后必须仍在根内 ===');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xalor-uploads-'));
ok('合法相对路径解析成功', resolveUploadPath(root, 'ai/x.png') === path.join(root, 'ai', 'x.png'));
ok('穿越被拒', resolveUploadPath(root, '../etc/passwd') === '');
ok('双点段被拒', resolveUploadPath(root, '..') === '');
ok('空串被拒', resolveUploadPath(root, '') === '');
ok('三层被拒', resolveUploadPath(root, 'a/b/c') === '');

console.log('\n=== E. listUploadFiles：顶层 + 一层子目录 ===');
fs.mkdirSync(path.join(root, 'ai'));
fs.writeFileSync(path.join(root, 'top.png'), 'x');
fs.writeFileSync(path.join(root, 'ai', 'deep.png'), 'y');
fs.mkdirSync(path.join(root, '.git'));
fs.writeFileSync(path.join(root, '.git', 'config'), 'z');
fs.mkdirSync(path.join(root, 'ai', 'nested'));
fs.writeFileSync(path.join(root, 'ai', 'nested', 'too-deep.png'), 'w');

// 顶层也放两个「不合规但真实存在」的文件：点开头 与 含空格
// —— 它们必须与子目录/子文件适用同一套规则（不出现在列表里）
fs.writeFileSync(path.join(root, '.hidden.png'), 'h');
fs.writeFileSync(path.join(root, 'has space.png'), 's');

const listed = listUploadFiles(root).map((f) => f.rel).sort();
ok('列出顶层文件', listed.includes('top.png'));
ok('列出 ai/ 子目录文件', listed.includes('ai/deep.png'));
ok('不列隐藏目录内容', !listed.some((r) => r.startsWith('.git')));
ok('**顶层点开头的文件也不列**（与子目录同一套规则）', !listed.includes('.hidden.png'));
ok('**顶层含空格的文件也不列**', !listed.includes('has space.png'));
ok('合规顶层文件仍然列出（不是把顶层全关掉）', listed.includes('top.png'));
ok('不列三层文件', !listed.some((r) => r.includes('nested')));
ok('每项带 size/mtime', listUploadFiles(root).every((f) => Number.isFinite(f.size) && Number.isFinite(f.mtime)));
ok('目录不存在时返回空数组', listUploadFiles(path.join(root, 'nope')).length === 0);

console.log('\n=== F. validateSvgBuffer：收紧事件/实体/标签拦截 ===');
const svgBuf = (s) => Buffer.from(s, 'utf8');
ok('正常矢量 SVG 放行（含 version / font-size / path）',
  validateSvgBuffer(svgBuf('<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" font-size="14"/></svg>')));
ok('缺少 <svg 拒绝', !validateSvgBuffer(svgBuf('<html><body>hi</body></html>')));
ok('空 Buffer / 非 Buffer 拒绝', !validateSvgBuffer(Buffer.alloc(0)) && !validateSvgBuffer('<svg/>'));
for (const [label, payload] of [
  ['script 标签', '<svg><script>alert(1)</script></svg>'],
  ['onclick 事件（旧版遗漏）', '<svg><rect onclick="alert(1)" width="10" height="10"/></svg>'],
  ['onmouseover 事件（旧版遗漏）', '<svg onmouseover="alert(1)"></svg>'],
  ['onfocus + 空格等号（旧版遗漏）', '<svg onfocus = "alert(1)"></svg>'],
  ['斜杠分隔事件 <svg/onload=1>', '<svg/onload=alert(1)>'],
  ['object 标签', '<svg><object data="x"></object></svg>'],
  ['foreignObject 标签', '<svg><foreignObject><body/></foreignObject></svg>'],
  ['SMIL attributeName=onmouseover', '<svg><set attributeName="onmouseover" to="alert(1)"/></svg>'],
  ['SMIL attributeName=href', '<svg><set attributeName="href" to="javascript:alert(1)"/></svg>'],
  ['xml-stylesheet 处理指令', '<?xml-stylesheet type="text/xsl" href="evil.xsl"?><svg/>'],
  ['数字实体编码 javascript:', '<svg><a href="jav&#x61;script:alert(1)"><rect/></a></svg>'],
  ['数字实体编码 onclick=', '<svg><rect &#111;nclick="alert(1)"/></svg>'],
  ['data:text/html 负载', '<svg><a xlink:href="data:text/html,<script>alert(1)</script>">x</a></svg>'],
  ['XXE ENTITY', '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>'],
]) {
  ok(`SVG 拦截：${label}`, !validateSvgBuffer(svgBuf(payload)));
}

console.log('\n=== G. removeThumb / cleanupOrphanThumbs：缩略图联动清理 ===');
{
  const thumbRoot = path.join(root, 'thumbs');
  fs.mkdirSync(path.join(thumbRoot, 'ai'), { recursive: true });
  fs.writeFileSync(path.join(thumbRoot, 'top.webp'), 't1');
  fs.writeFileSync(path.join(thumbRoot, 'ai', 'deep.webp'), 't2');
  fs.writeFileSync(path.join(thumbRoot, 'orphan-top.webp'), 'o1');
  fs.writeFileSync(path.join(thumbRoot, 'ai', 'orphan-ai.webp'), 'o2');

  ok('removeThumb 删除顶层原图对应的缩略图', removeThumb(root, 'top.png') === true && !fs.existsSync(path.join(thumbRoot, 'top.webp')));
  ok('removeThumb 对已删除/不存在的缩略图返回 false', removeThumb(root, 'top.png') === false);
  ok('removeThumb 拒绝路径穿越', removeThumb(root, '../etc/passwd.png') === false);

  const swept = cleanupOrphanThumbs(root).sort();
  ok('cleanupOrphanThumbs 清理原图已删的顶层与子目录孤儿缩略图',
    swept.includes('thumbs/orphan-top.webp') && swept.includes('thumbs/ai/orphan-ai.webp'),
    JSON.stringify(swept));
  ok('cleanupOrphanThumbs 保留原图仍在的缩略图（ai/deep.webp）',
    fs.existsSync(path.join(thumbRoot, 'ai', 'deep.webp')));
}

// 清理临时目录（失败不影响断言结果）
try {
  fs.rmSync(root, { recursive: true, force: true });
} catch (e) { /* 忽略 */ }

console.log(`\nuploads 套件结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
