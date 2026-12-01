# 2026-12-05 回归证据（红→绿）

每项都临时回退到修复前实现、跑门禁确认变红，再恢复实现跑绿。原始输出见同目录 `.txt`。

| 缺陷 | 回退的代码 | 红灯 | 绿灯 |
|---|---|---|---|
| 文章「未分类」`0` 被 `|| undefined` 折叠 | `category_id: categoryId.value || undefined` | `red-article.txt`：53 通过 / 1 失败 | 54 通过 / 0 失败 |
| 评论「全部通过」不跳过 AI 标记 | `/comments/approve-all` 去掉 flagged 查询 | `red-comment.txt`：52 通过 / 2 失败 | 54 通过 / 0 失败 |
| 登录 TOTP 用宽泛「验证码」文案 | `parseTotpChallenge` 退回 ` /验证码/ ` 文案匹配 | `red-totp.txt`：51 通过 / 3 失败 | 54 通过 / 0 失败 |
| `adminAuthz` 静默审计主工作区 | 恢复 `/Users/xalor/Documents/Xalorblog/...` 绝对路径 | `red-authz.txt`：12 通过 / 1 失败 | 13 通过 / 0 失败 |

命令：

```bash
cd web && node scripts/test-admin-regressions.mjs
cd server && node test/adminAuthz.test.js
```

补充：`server/test/sanitize.test.js` 原来在离线链里真的发起一次 MySQL 查询
（`getAdminNicknames().then(...)` 既未 await 断言，也无 DB 替身）。已改为不触库的
归一化契约断言；离线链在没有数据库的机器上也能完整跑完。
