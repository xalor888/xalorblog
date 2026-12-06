/**
 * 部署脚本的静态检查（零依赖，不执行任何脚本）。
 *
 * 为什么检查这个：`deploy/` 是此前**唯一没覆盖过的目录**，
  *而部署脚本出错的代价最大* —— 备份失败可能几个月都没人发现
  *（唯一的证据是 `backups/` 里少了几份文件，而没人天天去看）。
 *
 * 这里只做**静态**检查：语法、必需的防护、危险的写法。
  *不执行脚本（执行 backup.sh 会真的连数据库）。
 */

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { stripCommentLines } = require('./helpers/sourceText');

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

const DEPLOY = path.join(__dirname, '..', '..', 'deploy');
const backup = fs.readFileSync(path.join(DEPLOY, 'backup.sh'), 'utf8');
const unit = fs.readFileSync(path.join(DEPLOY, 'xalor-blog.service'), 'utf8');
const nginxExample = fs.readFileSync(path.join(DEPLOY, 'nginx.conf.example'), 'utf8');
const { isImmutableAsset, isNoStore, hitRatio } = require('../scripts/lib/cacheRules');
const {
  assetsFromHtml, assetDrift, contentDrift, cspCovers, sha256,
} = require('../scripts/lib/deployDrift');

console.log('=== A. backup.sh 的防护 ===');
ok('有 set -euo pipefail（任一命令失败就停）', /set -euo pipefail/.test(backup));
ok('设了 umask 077（备份文件默认仅属主可读）', /umask 077/.test(backup));
ok('密码走 MYSQL_PWD 而不是命令行参数',
  /export MYSQL_PWD=/.test(backup) && !/-p"?\$DB_PASS/.test(backup),
  '命令行传密码会出现在 ps 与 shell history 里');
ok('备份失败时会删掉半截文件', /rm -f "\$DB_BACKUP"/.test(backup));
ok('没用 source 读 .env（会执行文件里的任意 shell 代码）',
  !/^\s*source\s/.test(backup) && !/^\s*\.\s+\S*\.env/.test(backup));

console.log('\n=== B. backup.sh 能读 server/.env ===');
{
  ok('定义了 read_env_key', /read_env_key\(\)/.test(backup));
  ok('DB_USER 会从 .env 回退读取',
    /DB_USER="\$\{DB_USER:-\$\(read_env_key DB_USER/.test(backup));
  ok('DB_PASS 从 DB_PASSWORD 读（.env 叫 DB_PASSWORD，脚本叫 DB_PASS —— 别搞混）',
    /DB_PASS="\$\{DB_PASS:-\$\(read_env_key DB_PASSWORD/.test(backup));
  ok('read_env_key 会剥成对引号', /sed 's\/\^\["'"'"'\]\/\//.test(backup) || /s\/\["'"'"'\]\$\/\//.test(backup));
  ok('非 localhost 的 DB_HOST 会传 -h（否则 mysqldump 连本地 socket）',
    /DB_HOST_ARG=\(-h/.test(backup) && /"\$\{DB_HOST_ARG\[@\]\}"/.test(backup));
}

console.log('\n=== C. systemd unit 的加固项 ===');
{
  const must = [
    ['NODE_ENV=production', /NODE_ENV=production/],
    ['LISTEN_HOST=127.0.0.1（只监听本机）', /LISTEN_HOST=127\.0\.0\.1/],
    ['TRUST_PROXY=loopback（只信同机 nginx）', /TRUST_PROXY=loopback/],
    ['Non-root 用户', /^User=www-data$/m],
    ['ProtectSystem=strict', /^ProtectSystem=strict$/m],
    ['空 CapabilityBoundingSet', /^CapabilityBoundingSet=$/m],
    ['NoNewPrivileges', /^NoNewPrivileges=true$/m],
    ['RestrictAddressFamilies', /RestrictAddressFamilies=/],
    ['Restart=always', /^Restart=always$/m],
  ];
  for (const [name, re] of must) ok(name, re.test(unit));
  ok('禁止 TRUST_PROXY=1/true 写在注释里（避免有人图省事改掉）',
    /禁止 TRUST_PROXY=1\/true/.test(unit));
  // ReadWritePaths 必须存在且只覆盖 uploads —— ProtectSystem=strict 下其余全只读
  const rw = (unit.match(/^ReadWritePaths=(.+)$/m) || [])[1] || '';
  ok('ReadWritePaths 存在', rw.length > 0);
  ok('ReadWritePaths 只授权 uploads（多授权会削弱 ProtectSystem=strict）',
    rw.trim().endsWith('/uploads') && rw.split(':').length === 1, rw);
}

console.log('\n=== D. bash 语法真的能过 ===');
{
  let syntaxOk = true, msg = '';
  try {
    execFileSync('bash', ['-n', path.join(DEPLOY, 'backup.sh')], { stdio: 'pipe' });
  } catch (e) {
    syntaxOk = false;
    msg = String(e.stderr || e.message).slice(0, 120);
  }
  ok('backup.sh 通过 bash -n', syntaxOk, msg);
}

console.log('\n=== E. 自检：判据能区分好坏写法 ===');
{
  const bad = 'set -e\nmysqldump -u root -pPa55w0rd db > out.sql\nsource .env\n';
  ok('自检：命令行传密码会被判为危险', /-p"?\$DB_PASS/.test(bad) === false && /-p[A-Za-z0-9]/.test(bad));
  ok('自检：缺 pipefail 能被识别', !/set -euo pipefail/.test(bad));
  ok('自检：source .env 能被识别', /^\s*source\s/m.test(bad));
  ok('自检：正规写法不会被误判为 source',
    !/^\s*source\s/m.test(stripCommentLines(backup)));
}

console.log('\n=== F. 缓存契约（P5）：nginx 示例必须真的长缓存 /assets ===');
{
  // 数出 `location ^~ /assets/` 出现的次数：博客与主页两个 server 块各一份
  const assetBlocks = [...nginxExample.matchAll(/location \^~ \/assets\/ \{([\s\S]*?)\n    \}/g)].map((m) => m[1]);
  ok(`示例里有两个 /assets/ location（实际 ${assetBlocks.length}）`, assetBlocks.length === 2, `实际 ${assetBlocks.length}`);
  for (const [i, block] of assetBlocks.entries()) {
    ok(`assets 块 #${i + 1}: Cache-Control 为 public + 1 年 + immutable`,
      isImmutableAsset((block.match(/add_header Cache-Control "([^"]+)"/) || [])[1]));
    ok(`assets 块 #${i + 1}: 缺失资源返回 404（不落 SPA 兜底）`,
      /try_files\s+\$uri\s+=404;/.test(block));
    // add_header 在 location 内出现后，上层安全头不再继承 —— 必须重复声明
    ok(`assets 块 #${i + 1}: 重复声明 X-Content-Type-Options（否则继承被切断）`,
      /add_header X-Content-Type-Options "nosniff" always;/.test(block));
    ok(`assets 块 #${i + 1}: 重复声明 Referrer-Policy`,
      /add_header Referrer-Policy "strict-origin-when-cross-origin" always;/.test(block));
  }
  ok('HTML/API 的 no-store 判据能认出来', isNoStore('no-store') && !isNoStore('public, max-age=60'));
  ok('自检：只有 max-age 没有 immutable 会被判红', !isImmutableAsset('public, max-age=31536000'));
  ok('自检：HIT 率只数 HIT，MISS/UNKNOWN 不计',
    hitRatio(['HIT', 'MISS', 'HIT', 'UNKNOWN']) === 0.5);

  // 自检：如果 assets 块只写 Cache-Control（生产现状），上面的「重复声明」判据会红
  const badBlock = 'add_header Cache-Control "public, max-age=31536000, immutable";\n        try_files $uri =404;';
  ok('自检：只写 Cache-Control 的块缺少安全头，会被判红',
    !/add_header X-Content-Type-Options/i.test(badBlock));
}

console.log('\n=== G. 部署流程必须跑 migrate（server.js 不会自动跑） ===');
{
  const brief = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'RALPH-BRIEF.md'), 'utf8');
  const deployBlock = (brief.match(/## 7\. 部署与回滚[\s\S]*?(?=\n## )/) || [''])[0];
  ok('§7 部署步骤里有 node src/migrate.js',
    /node src\/migrate\.js/.test(deployBlock),
    'server.js 的 ExecStart 只起服务；漏掉 migrate，老库的 schema 改动永远不会生效');
  ok('migrate 排在 systemctl restart 之前',
    deployBlock.indexOf('src/migrate.js') > -1
    && deployBlock.indexOf('src/migrate.js') < deployBlock.indexOf('systemctl restart xalor-blog'),
    '先迁移再重启，避免新代码跑在旧表结构上');
  ok('migrate 用 systemd 的 EnvironmentFile 同一份 .env（不是把密码写进命令行）',
    /\. \.\/\.env/.test(deployBlock) && !/DB_PASSWORD=\S/.test(deployBlock));
  ok('§7 的 rsync 都带 --rsync-path="sudo rsync"',
    (deployBlock.match(/^rsync /gm) || []).length > 0
    && (deployBlock.match(/^rsync /gm) || []).length
      === (deployBlock.match(/^rsync .*--rsync-path="sudo rsync"/gm) || []).length,
    '目标目录是 root:www-data 0750，普通用户 rsync 会 Permission denied');

  const service = unit.replace(/#.*$/gm, '');
  ok('systemd 单元确实只启动 server.js（没有 ExecStartPre=migrate 之类的隐形步骤）',
    /ExecStart=.*node src\/server\.js/.test(service) && !/ExecStartPre=.*migrate/.test(service),
    '若以后改成自动迁移，这条断言要跟着改，并确认迁移失败会阻止启动');
  ok('自检：把 migrate 行删掉，判据会红',
    !/node src\/migrate\.js/.test(deployBlock.replace(/node src\/migrate\.js/g, '')));
}

console.log('\n=== H. 部署自动化：workflow 与漂移检查脚本 ===');
{
  const WORKFLOWS = path.join(__dirname, '..', '..', '.github', 'workflows');
  const deployYml = fs.readFileSync(path.join(WORKFLOWS, 'deploy.yml'), 'utf8');
  const driftScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-deploy-drift.js'), 'utf8');

  ok('deploy.yml 存在且在 push main 时触发', /branches:\s*\[main\]/.test(deployYml));
  ok('deploy job 只在 push main 或手动确认时跑（PR 拿不到私钥）',
    /github\.event_name == 'push'/.test(deployYml)
    && /github\.event_name == 'workflow_dispatch'/.test(deployYml));
  ok('有定时 drift 检查（没人部署时也能报线上落后）',
    /schedule:/.test(deployYml) && /cron:/.test(deployYml));
  ok('缺少 secrets 时跳过而不是假装成功',
    /ready=false/.test(deployYml) && /::notice/.test(deployYml));
  ok('rsync 带 --rsync-path="sudo rsync"（目标目录 root:www-data 0750）',
    /--rsync-path="sudo rsync"/.test(deployYml));
  ok('rsync 排除 .env / node_modules / uploads（不覆盖生产凭据与用户数据）',
    /--exclude node_modules --exclude \.env --exclude uploads/.test(deployYml));
  ok('迁移排在 restart 之前（server.js 不会自动 migrate）',
    deployYml.indexOf('src/migrate.js') > -1
    && deployYml.indexOf('src/migrate.js') < deployYml.indexOf('systemctl restart xalor-blog'));
  ok('部署后有漂移断言（--assert）', /check-deploy-drift\.js --assert/.test(deployYml));
  ok('部署前打快照到 /var/backups/xalor/releases', /releases\/pre-/.test(deployYml));
  ok('CI 也安装 nginx 站点配置（rsync 到 /opt 覆盖不到 /etc/nginx）',
    /nginx-site\.conf/.test(deployYml) && /nginx -s reload/.test(deployYml));
  ok('SSH 私钥写在 step 里而不是仓库（用 secrets.DEPLOY_SSH_KEY）',
    /secrets\.DEPLOY_SSH_KEY/.test(deployYml) && !/BEGIN OPENSSH PRIVATE KEY/.test(deployYml));
  ok('健康检查走本机 127.0.0.1:3000（源站直连 443 会被 444）',
    /http:\/\/127\.0\.0\.1:3000\/api\/health\/ready/.test(deployYml));

  ok('drift 脚本默认只读、--assert 才非零退出',
    /--assert/.test(driftScript) && /ASSERT/.test(driftScript));
  ok('drift 脚本对资源做字节比对（不是看 mtime）', /sha256/.test(driftScript));
  ok('drift 脚本校验线上 CSP 覆盖仓库策略', /cspCovers/.test(driftScript));
  ok('drift 脚本用浏览器 UA（ESA 只对浏览器注入 RUM）', /Mozilla\/5\.0/.test(driftScript));
  ok('drift 脚本不打印任何密钥', !/DEPLOY_SSH_KEY|\.env\b/.test(driftScript.replace(/\.env\.example/g, '')));

  const localDeploy = fs.readFileSync(path.join(DEPLOY, 'deploy.sh'), 'utf8');
  let deploySyntaxOk = true, deployMsg = '';
  try {
    execFileSync('bash', ['-n', path.join(DEPLOY, 'deploy.sh')], { stdio: 'pipe' });
  } catch (e) {
    deploySyntaxOk = false;
    deployMsg = String(e.stderr || e.message).slice(0, 120);
  }
  ok('deploy/deploy.sh 通过 bash -n', deploySyntaxOk, deployMsg);
  ok('本地部署脚本有 set -euo pipefail', /set -euo pipefail/.test(localDeploy));
  // 用 "log \"0/6" 这个执行位置判断：注释里也出现了「构建 web」字样，
  // 按子串找会误判（第一版就踩了）。
  const sshStep = localDeploy.search(/log "0\/6/);
  const buildStep = localDeploy.search(/log "1\/6/);
  ok('本地部署脚本先验证 SSH 再构建（失败顺序不误导）',
    sshStep > -1 && buildStep > -1 && sshStep < buildStep);
  ok('本地部署脚本迁移在 restart 之前',
    localDeploy.indexOf('src/migrate.js') < localDeploy.indexOf('systemctl restart xalor-blog'));
  ok('本地部署脚本排除 .env / node_modules / uploads',
    /--exclude node_modules --exclude \.env --exclude uploads/.test(localDeploy));
  ok('本地部署脚本不把密码写进命令行', !/DB_PASSWORD=\S/.test(localDeploy));
  ok('本地部署脚本最后跑漂移断言', /check-deploy-drift\.js --assert/.test(localDeploy));
  // 反代配置在 /etc/nginx，rsync 到 /opt 覆盖不到 —— 这是「dist 换了、CSP 头还是旧的」
  // 的真实来源，所以部署脚本必须显式安装它。
  ok('本地部署脚本安装 nginx 站点配置并 reload',
    /nginx-site\.conf/.test(localDeploy) && /nginx -s reload/.test(localDeploy));
  ok('nginx 配置语法失败时不 reload（不把站点打挂）',
    /nginx -t"\s*\|\|\s*die/.test(localDeploy));

  const siteConf = fs.readFileSync(path.join(DEPLOY, 'nginx-site.conf'), 'utf8');
  const metaCsp = require('../scripts/lib/deployDrift')
    .cspFromHtml(fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'index.html'), 'utf8'));
  const siteHeaders = [...siteConf.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map((m) => m[1]);
  ok(`nginx-site.conf 有 ${siteHeaders.length} 条 CSP（两个 server × 2 处）`, siteHeaders.length === 4,
    `实际 ${siteHeaders.length}`);
  ok('nginx-site.conf 的每条 CSP = 入口 meta + frame-ancestors',
    siteHeaders.every((h) => h === `${metaCsp}; frame-ancestors 'none'`));
  ok('nginx-site.conf 不含源站校验密钥（它在 snippets 里，不入库）',
    !/X-Origin-Verify != "[0-9a-f]{16,}"/.test(siteConf));

  // 自检：判据对「落后 / 一致 / 资源改名」三种情况都要判对
  const local = assetsFromHtml('<script src="/assets/index-AAA.js"></script><link href="/assets/x-BBB.css">');
  ok('自检：能解析入口资源', local.join(',') === '/assets/index-AAA.js,/assets/x-BBB.css');
  ok('自检：资源一致时无差异',
    assetDrift(local, local).missingInLive.length === 0);
  const renamed = assetDrift(local, ['/assets/index-CCC.js', '/assets/x-BBB.css']);
  ok('自检：线上还是旧 hash 会被判为落后',
    renamed.missingInLive.join() === '/assets/index-AAA.js'
    && renamed.extraInLive.join() === '/assets/index-CCC.js');
  ok('自检：同名资源字节不同会被判为落后',
    contentDrift([{ path: '/assets/a.js', sha256: sha256('new') }],
      [{ path: '/assets/a.js', sha256: sha256('old') }]).changed.length === 1);
  ok('自检：线上缺资源会被判为落后',
    contentDrift([{ path: '/assets/a.js', sha256: sha256('new') }], []).missing.length === 1);

  const base = "default-src 'self'; script-src 'self' https://rjsprbi.myalicdn.com";
  ok('自检：CSP 覆盖判定允许反代补 frame-ancestors',
    cspCovers(`${base}; frame-ancestors 'none'`, base).ok);
  ok('自检：CSP 少放行 RUM 域名会被判为不覆盖',
    !cspCovers("default-src 'self'; script-src 'self'; frame-ancestors 'none'", base).ok);
  ok('自检：CSP 多放行来源也会被判为不一致',
    !cspCovers(`${base} https://evil.example; frame-ancestors 'none'`, base).ok);
}

console.log(`\ndeployScripts 套件结果: ${pass} 通过, ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
