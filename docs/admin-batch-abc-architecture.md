# 管理端缺口治理 ABC 批次 · 架构设计与任务分解（v1.0）

- 作者：高见远（架构师）｜ 输入：admin-batch-abc-prd.md v1.0
- 纪律：只做加法，不动 v1 仪表盘契约与 6 段护栏；UTC/null 纪律沿用；新端点全部登记 `src/docs/catalog.ts`（api-docs 库存测试会 fail 先行）；部署顺序 worker 先、前端跟进；改动留工作区不 commit。

## 0. 三个待确认项结论

### ⑤ 全局搜索：单端点 + 输入格式预判路由（不每次 UNION）
- **结论**：单端点 `GET /api/admin/search`，服务端按输入格式预判路由到**单表精确查询**；无法预判时才降级为 3 路并行前缀查询。
- 路由决策（输入 trim 后 1..64 字符）：
  1. 含 `@` → users.email（精确优先，miss 则 `LIKE 前缀%`）
  2. 匹配 `^post_[A-Za-z0-9_-]{16,128}$`（与 adminBatch.ts POST_ID_PATTERN 共享常量）→ community_posts.id 精确
  3. 匹配卡密格式（与发码端点共享同一校验常量，抽出 `src/lib/codeFormat.ts`）→ vip_codes.code 精确
  4. 匹配 UID 格式（与登录端点共享校验，常量放 `src/lib/users.ts`）→ users.uid 精确
  5. 其余 → 并行 3 路：users(email/display_name 前缀)、community_posts(标题前缀)、vip_codes(前缀)，Promise.all
- **P95 预算**：预判命中单表 ≤50ms；降级 3 路并行 ≤200ms（每路 LIMIT 5 + COUNT total）；验收按 PRD 抽样 20 次。
- **防注入**：全部参数化 bind；LIKE 值先转义 `%`/`_` 并用 `ESCAPE '\'`；输入长度/字符白名单预校验（含 `@`、`post_`、UID/卡密格式外的非法字符直接空态，不打 DB）。每组 `{items: ≤5, total}`，空结果显示空态。

### ⑫ 埋点落表：新表 announcement_events（0025），不用 user_activity_logs
- **理由**：① 查询模式全部按 announcement_id 聚合（触达/点击率），独立表 + `(announcement_id, action)` 索引查询高效；② user_activity_logs 是仪表盘错误率分母与多段查询源，公告已读属高频曝光事件，混入会稀释既有索引与扫描性能；③ 行量可控：PK `(announcement_id, uid, action)` + `INSERT OR IGNORE` 天然去重，同一用户同公告同动作只一行，上限 = 活跃用户 × 公告数 × 2，线性且有限。
- **隐私**：只存 uid + announcement_id + action（read/click）三字段；不提供单用户已读明细查询。

### ⑩ URL 参数命名：模块前缀 + 统一键
- 规范：`<模块前缀>_<键>`，全小写；保留名单 `section/range/preset`（既有深链）+ `limit/offset`（API 直传）禁用作新键。
- 统一键：`_q` 搜索词、`_pg` 页码（1 起）、`_st` 状态、`_from`/`_to` UTC 日期（YYYY-MM-DD）、`_et` 事件类型、`_act` 操作者、`_sort` 排序。
- 前缀表：用户 `u_`、积分 `cr_`、兑换码 `cd_`、福利 `wf_`、社区内容 `cm_`、标签字典 `td_`、违禁词 `bw_`、操作审计 `ol_`、运行日志 `rl_`、公告 `an_`、错误事件 `er_`、配置 `cf_`。例：`rl_et=checkin&rl_from=2026-01-01&rl_pg=2`。
- 工具（前端单 hook 复用）：`src/components/admin/adminUrlState.ts`
  ```ts
  function useAdminUrlState<S extends Record<string, string|number>>(prefix: string, defaults: S): [S, (patch: Partial<S>) => void]
  function readAdminUrlState(search: string, prefix: string, schema: S): S   // 纯函数，非法值回默认，便于单测
  function writeAdminUrlState(prefix: string, patch: Partial<S>): void       // history.replaceState，不触发整页刷新
  ```
  popstate 还原由 AdminConsole 现有 `fromHistory` 机制承接；序列化表写入口径声明。

## 1. A 批：导出 / 日志筛选 / 字典搜索 / 配置回滚

**改动文件（worker）**：`src/lib/csvExport.ts`、`src/routes/adminOps.ts`、`src/routes/adminCommunityTagDictionary.ts`、`src/routes/adminCommunityBannedWords.ts`、`src/routes/admin.ts`（回滚端点）、`src/docs/catalog.ts`、`src/index.ts`
**改动文件（前端）**：`CsvExportButton.tsx`（8 类+各模块入口）、`RunLogsSection.tsx`、`CronRunsPanel.tsx`、`AdminCommunityTagDictionary.tsx`、`AdminBannedWords.tsx`、`SettingsDiffView.tsx`（历史+恢复按钮）、`adminCodesLogsModel.ts`

### ① CSV 扩 4 类（`CSV_EXPORT_DEFINITIONS` 追加，框架/流式/500 keyset 不动）
| type | capability | cursor | 列 |
|---|---|---|---|
| welfare_grants | credits.read | granted_at + gid | rule_id, uid, amount_units, granted_at |
| credit_checkins | credits.read | created_at + id | id, uid, day_key, streak_days, cycle_day, reward_units, bucket_id, created_at |
| user_activity_logs | logs.read | occurred_at + id | id, actor_uid, event_type, entity_type, entity_id, metadata_json, occurred_at |
| announcements | announcements.read | created_at + id | id, title, status, is_pinned, audience, publish_at, expire_at, created_by, created_at, updated_at |

- welfare_grants 无唯一 id 列：定义 `FROM (SELECT rule_id || ':' || uid AS gid, ... FROM welfare_grants)`，游标 `{column:'granted_at', id:'gid'}` 保证 keyset 不漏行（需单测覆盖同毫秒多规则）。
- **筛选同步**：`CsvExportDefinition` 增加可选 `filters?: Array<{param, clause, bind?}>` 白名单（仅白名单参数生效、全部参数化）：user_activity_logs→event_type/actor/from/to；announcements→status；credit_checkins→uid/from；welfare_grants→rule_id；其余沿用全量。导出失败 stream error，不产 0 行假文件（框架现状）。
- 文件名规范沿用 `csvExportFilename`：`welfare_grants-20260712.csv`。

### ② 日志筛选（adminOps.ts）
- `listRunLogs` activity 分支（现无筛选）补：`eventType`（`event_type = ?`）、`actor`（`actor_uid = ?`）、`from/to`（UTC 日界，`occurred_at >= ?` / `< to+86400000`），AND 组装 + count 同 WHERE；audit 分支补 action/from/to。模式照抄 listOperationLogs（adminOps.ts L60-97）。
- `listCronRuns` 补 `from/to`（按 run_date）筛选；排序已稳定（run_date DESC, task_name ASC）不动。

### ③ 字典/违禁词搜索
- 两端点加 `q` 参数（1..50 字符，转义后 `LIKE ? ESCAPE '\'` 前缀匹配）；字典默认已按 usage_count DESC，维持；违禁词加 `sort=created|word`。500 条封顶逻辑不动。前端加搜索框 + 防抖 300ms + 使用次数列。

### ④ 配置回滚
- 新端点 `POST /api/admin/system-settings/rollback`，`defineAdminWrite({capability:'config.write', action:'settings.rollback', targetType:'system_setting'})`。
- 入参 `{key, historyId, idempotencyKey}`；校验：history 行存在且 `action LIKE 'settings.%'` 且 `target_id = key`；取该行 `before_json` 为恢复值；若恢复值与当前 `value_json` 相等 → 409「已是该版本」；写回走与 upsertSystemSetting 相同路径 → defineAdminWrite 自动生成新 diff 历史（含 actor_uid，可再回滚，双向可逆）。前端：SettingsDiffView 历史行加「恢复此版本」，确认弹窗复用 diff 红绿摘要，展示将被覆盖字段；idempotencyKey 防双击重放。

## 2. B 批：全局搜索 / 用户下钻 / 错误事件闭环

**改动文件（worker）**：新增 `src/routes/adminSearch.ts`、`src/routes/adminUserDrill.ts`、`src/routes/adminErrorEvents.ts`；改 `src/index.ts`、`src/docs/catalog.ts`
**改动文件（前端）**：`AdminConsole.tsx`（顶栏搜索框）、`AdminUsers.tsx`（详情抽屉 4 分区）、`RunLogsSection.tsx`（新增「错误事件」页签）、`dashboard/DashboardQuality.tsx`（深链）、`adminRequest.ts`

### ⑤ 全局搜索（契约）
```
GET /api/admin/search?q=<1..64 字符>
→ 200 { users:  { items: [{uid, email, displayName, isVip}] ≤5, total },
        posts:  { items: [{id, title, authorUid, publishedAt, state}] ≤5, total },
        codes:  { items: [{code, days, redeemedAt, userUid}] ≤5, total } }
```
- capability `users.read`（codes/posts 分支各自再校验 codes.read / community.moderate 不强制——统一 users.read + logs.read 取交集，实现时按现有权限树取最宽松公共键并登记 catalog）。前端置顶精确命中组，每组尾「去 XX 模块查看全部」深链（URL 由 ⑩ hook 承载）。

### ⑥ 用户详情下钻 4 子端点（adminUserDrill.ts，均 `users.read`，limit/offset 分页）
| 端点 | SQL 要点 |
|---|---|
| GET /api/admin/users/drill/works | `works WHERE uid = ?`（列名以 0001_normalize_schema 为准），created DESC |
| GET /api/admin/users/drill/posts | `community_posts WHERE author_uid = ? AND withdrawn_at IS NULL`，published DESC |
| GET /api/admin/users/drill/moderation | `admin_operation_logs WHERE target_type='user' AND target_id=? AND action LIKE 'users.%'` UNION `audit_logs` 同义行，倒序时间线：UTC 时间、action、operator_uid（可空→「—」）、reason |
| GET /api/admin/users/drill/ledger | `credit_ledger WHERE uid = ?` ORDER created_at DESC，**limit 默认 50、≤100 强制分页**；附加 `serverBalance`（users 当前可用余额）与 `ledgerNet`（服务端 SUM(delta_available_units)）两个校验字段，前端展示一致性比对，禁止前端累加 |

空分区返回空态 `{items: [], total: 0}`，不报错不造假。

### ⑦ 错误事件闭环（adminErrorEvents.ts）
- `GET /api/admin/error-events?resolved=open|resolved|all&from=&to=&limit=&offset=`（默认 open，occurred_at DESC；走既有 idx_error_events_open / idx_error_events_occurred_at，无需新索引）。返回含 error_code、message、fingerprint、context_json（解析）、user_uid、occurred_at、resolved_at。
- `POST /api/admin/error-events/resolve {id}` → `defineAdminWrite({capability:'admins.write', action:'errors.resolve', targetType:'error_event'})`：`UPDATE error_events SET resolved_at=?, resolved_by=? WHERE id=? AND resolved_at IS NULL`；changes=0 → 409「已解决，不可重复标记」。写审计含 actor_uid。
- **仪表盘联动口径确认**：`unresolvedErrors` 现口径 = 「窗口内发生且 resolved_at IS NULL 的事件数」（adminDashboard.ts L~UNION 分支）。resolve 后下次仪表盘刷新自然 -1，**仪表盘端零改动**（契约不动）。前端 DashboardQuality 未处理错误数字旁加深链 `?section=runLogs&er_st=open`（第一波 URL hook 接入）。

## 3. C 批：批量审核 / 批量扩展 / URL 状态 / 暗色 / 公告效果

**改动文件（worker）**：`src/routes/adminCommunityReview.ts`、`src/routes/adminBatch.ts`、`src/routes/publicAnnouncements.ts`（或新 `announcementTrack.ts`）、新增 `src/routes/adminAnnouncementMetrics.ts`、`src/index.ts`、`src/docs/catalog.ts`、`migrations/0025_announcement_events.sql`
**改动文件（前端）**：新增 `adminUrlState.ts`、`AdminThemeToggle.tsx`；改 `AdminConsole.tsx`、`useAdminChartColors.ts`、`BatchActionBar.tsx`、`AdminCommunityPosts.tsx`、`AdminUsers.tsx`、`AdminAnnouncementsConfig.tsx`、用户端公告组件（埋点上报）

### ⑧ 批量审核（复用 adminBatch 逐条+聚合审计模式）
- `POST /api/admin/community/review/batch {ids, action: 'approve'|'reject', reason, template?}`；从 reviewCommunityPost 提取单条决策 helper（batch 内逐条调用，单条失败不中断）；`writeBatchAudit(action:'community.review_batch')` + writeAudit 沿用；>50 数量确认沿用 BatchActionBar 现有逻辑；驳回必须 reason（模板或自定义，逐条写入审计）。
- 原因模板常量：前端 `REVIEW_REASON_TEMPLATES`（4 个运营预设 + 自定义），选中即填充 reason。

### ⑨ 批量操作扩展（adminBatch.ts ALLOWED_OPS 扩展，MAX_BATCH_IDS=100 不变）
- `users.assignTag`（params.tagId，目标标签须存在于 user-tags 体系，否则 400 提示先创建——不静默新建）、`users.grantVip`（params.days/memberType；抽 `src/lib/vipGrant.ts` helper，与 redeem 逻辑共用 member_expire/member_type/member_source 写法；生效时间/时长入审计）、`announcements.offline`（`UPDATE announcements SET status='withdrawn', updated_by, updated_at WHERE id=? AND status IN ('draft','scheduled','published')`；能力 announcements.write；前端二次确认展示受影响公告数）。
- 三类均走 writeBatchAudit 聚合审计（操作人 + 目标清单摘要，失败明细 ≤20 条）。

### ⑩ URL 状态接入第一波（按 §0 规范，优先级）
1. P0：runLogs（rl_et/rl_act/rl_from/rl_to/rl_pg，承接 ② 验收 3）、errorEvents 页签（er_st）、users（u_q/u_st/u_pg）
2. P1：operationLogs（ol_act/ol_act-from…）、tagDictionary/bannedwords（td_q/bw_q）
3. P2：codes/anouncements/cr_ 系列后续批接。非法参数回退默认值；前进/后退由现有 popstate 机制承接。

### ⑪ 暗色模式
- admin.css 已有 `.admin-root[data-admin-theme='dark']` token（L23-24），只接线不改 token。
- `AdminThemeToggle.tsx` 放 AdminConsole header（刷新按钮旁）；localStorage key `admin-theme`（'light'|'dark'）；切换即设 `.admin-root` 的 data-admin-theme 属性并持久化；无 key/清 storage → 默认亮色。
- 图表重渲：切换后 dispatch `CustomEvent('admin-theme-change')`（bubbles 于 .admin-root）；`useAdminChartColors.ts` 挂载时 addEventListener 重读 DOM 变量（单点改动，全部图表 hook 共用生效）。验收：全局搜 hex 抽查无硬编码残留。

### ⑫ 公告效果（0025 + 埋点先行）
```sql
-- migrations/0025_announcement_events.sql
CREATE TABLE IF NOT EXISTS announcement_events (
  announcement_id TEXT NOT NULL,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('read','click')),
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, uid, action)
);
CREATE INDEX IF NOT EXISTS idx_announcement_events_agg
  ON announcement_events(announcement_id, action);
```
- 埋点上报：`POST /api/announcements/track {announcementId, action}`，`route('user')`（公告已读主体为登录用户）；`INSERT OR IGNORE` 去重；仅三字段，无内容/停留时长。回滚 = DROP TABLE（0025 尾部附 `-- ROLLBACK: DROP TABLE announcement_events;`）。
- 聚合端点 `GET /api/admin/announcements/metrics?limit=&offset=`（announcements.read）：每公告 `reach = COUNT(DISTINCT uid AND action='read')`、`clicks = COUNT(DISTINCT uid AND action='click')`、`ctr = reach>0 ? clicks/reach : null`（0 → null →「—」）；join announcements 支持前端按触达排序（sort=reach）。
- 历史公告：无任何 announcement_events 行 → 显示「无埋点数据」空态，不显示 0% 假点击率。前端 AdminAnnouncementsConfig 列表加触达/点击率列 + 详情数据。

## 4. 任务分解（每批一个检查点，做完一批停下报告）

**Required packages**：无新增第三方依赖（React 19 / Vite / TS / Workers 现栈覆盖全部需求）。

| ID | 任务 | 文件清单 | 依赖 | 优先级 |
|---|---|---|---|---|
| T01 | A 批后端：CSV 4 类+筛选白名单、日志筛选、字典搜索、回滚端点 | csvExport.ts, adminOps.ts, adminCommunityTagDictionary.ts, adminCommunityBannedWords.ts, admin.ts, index.ts, catalog.ts, 单测（worker test/） | — | P0 |
| T02 | A 批前端：导出入口 8 类、日志筛选 UI、搜索框、回滚按钮+确认弹窗 | CsvExportButton.tsx, RunLogsSection.tsx, CronRunsPanel.tsx, AdminCommunityTagDictionary.tsx, AdminBannedWords.tsx, SettingsDiffView.tsx, 对应 .test.ts | T01 | P0 |
| T03 | B 批全栈：全局搜索、用户下钻 4 端点、错误事件列表+resolve+仪表盘深链 | adminSearch.ts, adminUserDrill.ts, adminErrorEvents.ts（新增）；index.ts, catalog.ts；AdminConsole.tsx, AdminUsers.tsx, RunLogsSection.tsx, DashboardQuality.tsx + 单测 | T02（检查点 A 后开工） | P0 |
| T04 | C 批后端：批量审核/批量扩展三 op、0025 migration、埋点上报+聚合端点 | adminCommunityReview.ts, adminBatch.ts, lib/vipGrant.ts, publicAnnouncements.ts, adminAnnouncementMetrics.ts, migrations/0025_announcement_events.sql, index.ts, catalog.ts + 单测 | T03（检查点 B 后开工） | P0 |
| T05 | C 批前端：URL 状态 hook+第一波接入、暗色 toggle、批量操作 UI、公告效果列 | adminUrlState.ts（新增）, AdminThemeToggle.tsx（新增）, AdminConsole.tsx, useAdminChartColors.ts, BatchActionBar.tsx, AdminCommunityPosts.tsx, AdminUsers.tsx, AdminAnnouncementsConfig.tsx, 用户端公告组件 + 单测 | T04（检查点 C 后收尾） | P0/P1（⑪⑫ 为 P1） |

- **验收命令**：worker `cd D:/Build_Apps/stellabean-worker && npm test`（api-docs 库存测试强制 catalog 同步）；前端 `cd D:/Build_Apps/pindouwangge && npm test` + `npm run build`。每批另按 PRD §2 对应验收标准手验抽样。
- **migration 清单**：仅 `0025_announcement_events.sql`（建表 + 聚合索引 + 内嵌回滚语句）。其余批零迁移（搜索/错误事件复用既有索引；users.email 索引若缺失，工程在 0025 同批补 `idx_users_email` 并在任务里标注确认步骤）。

## 5. 回滚预案（每批独立）
- A 批：全部为端点/定义新增，删除即回退，无迁移。
- B 批：同上；resolve 写入的 resolved_at 数据无破坏性。
- C 批：批量端点删除即回退；0025 → `DROP TABLE announcement_events;`（幂等 IF EXISTS）；暗色 toggle 删组件即回退，data-admin-theme 属性缺失时 CSS 自动回亮色。

## 6.  UNCLEAR / 假设
1. works 表列名以 0001_normalize_schema.sql 为准，实现时先确认（下钻作品端点）。
2. 卡密格式常量需与发码端点对齐抽出共享；若现无格式约束则定义为长度 ≥6 的 `[A-Z0-9]` 白名单。
3. 处罚时间线依赖 admin_operation_logs/audit_logs 历史行完整性，早期行 operator_uid 可空 → 前端「—」展示；验收抽样 2 用户确认覆盖面。
4. announcements.read 能力键若权限树未细分，实现时按 admin.ts 公告端点现用键对齐。
5. 错误事件 resolve 复用 `admins.write` 能力键（监控治理域，避免扩权限树）；如需独立键另提增量。

## 7. 最大风险（2 条）
1. **全局搜索格式预判依赖共享常量**（UID/卡密/帖子 ID）：常量与生成端不一致会路由错表漏结果 → 全部常量抽共享模块 + fallback 3 路并行兜底 + 单测覆盖每类格式。
2. **welfare_grants 导出游标**：表无唯一自增 id，靠 `rule_id||':'||uid` 拼接 gid 保序不漏行，必须单测覆盖同毫秒多规则发放边界，否则导出静默漏行。
