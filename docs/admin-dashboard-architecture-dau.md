# 管理端仪表盘 P2 增量架构：真 DAU/WAU、7 日留存 + 埋点补身份 v1.0

> 架构师：高见远 ｜ 输入：`admin-dashboard-prd-dau.md` v1.0 ｜ 基线：`admin-dashboard-architecture.md` v1.0 ｜ worker `stellabean-worker` / 前端 `pindouwangge`

## 1. 埋点改造：persistTelemetry 身份注入（最小侵入）

**核心事实**：`enforceRouteAccess`（`src/middleware/access.ts:82-99`）在 handler 之前运行，对 `user` 路由调用 `requireAuth(request, env)` 并**丢弃返回值**（access.ts:89-92）。uid 已在此完成服务端验证（HMAC 签名 JWT + D1 会话版本比对，`auth.ts:106-145`），只需"接住"它。

**改动点（2 文件，~10 行）**：
1. `access.ts`：`enforceRouteAccess` 返回类型 `void` → `Promise<AuthContext | null>`（public → null；user/admin → 已验证的 auth）。
2. `index.ts`：`fetch` 内声明 `let actorUid: string | null = null`；`await enforceRouteAccess(...)` 后赋值（index.ts:583）；`recordResponse`（闭包可见 `actorUid`）构造 `RequestTelemetry` 时带上；`RequestTelemetry`（index.ts:178-185）增 `actorUid: string | null` 字段；`persistTelemetry`（index.ts:494-505）第 2 个 bind 由字面量 `NULL` 改为 `telemetry.actorUid ?? null`。

**论证**：
- **防伪造**：uid 唯一来源是 `requireAuth`/`requireAdmin` 的服务端会话验证；不读任何客户端 body/header 的 uid 字段；客户端无协议改动。
- **白名单限定**：`actor_uid` 仅在 `userActivityEvents` 命中且 2xx 时写入（index.ts:501），行为面不变。
- **未登录 = NULL（实际是"不写行"）**：白名单 19 条路由全部 `route('user',…)`，未登录 → 401（非 2xx）→ 不写行。`actor_uid` 要么是服务端 uid，要么不落行；`?? null` 仅是防御保底。
- **鉴权失败路径**：`enforceRouteAccess` 抛 401/403 时 `actorUid` 保持 null，catch → `recordResponse` → 状态非 2xx → 不写活动行（与现状一致）。
- **free_trial.consumed 登录态核验（PRD 待确认项 2）：✅ 恒登录态**。index.ts:279 `route('user', consumeFreeTrial)` → `enforceRouteAccess('user')` → `requireAuth` 强制。
- **中间件顺序风险**：赋值点在 `routeKey` 已设、rate-limit 与 handler 之前，try/catch 两条路径均先于 `recordResponse`；OPTIONS/404/maintenance 早退路径不产遥测（不变）。无 SSR。admin 路由不在白名单，admin uid 永不入 `user_activity_logs`。

## 2. API 契约（只做加法）：`analytics` 新增 `engagement` 段

```jsonc
"engagement": {
  "activeSource": "telemetry",        // 'telemetry' | 'proxy' | null
  "dau": { "today": 41, "prevSameTime": 33, "deltaPct": 24.24 },
  "wau": 128,                          // 滚动 7 天（含当日）活动集去重
  "stickiness": 0.3203,               // wau>0 ? dau/wau : null（wau=0 → null → 前端「—」）
  "sinceDay": "2025-12-08",           // 埋点上线日（system_settings）；缺失 → null
  "retention": [ { "cohortDate": "2025-11-15", "cohortSize": 9,
    "retainedIn7d": 4, "rate": 0.4444, "observing": false } ]
}
```
- `activeSource` 规则（写死）：`eng_tel_uid_rows > 0`（近 7 天存在 actor_uid 非 NULL 行）→ `'telemetry'`；否则 4 源代理活跃 >0 → `'proxy'`；否则 `null`。前端据此外露口径标注。
- **留存数组规则（写死）**：cohortDate ∈ `[todayStart-30d, todayStart)`（近 30 个完整 UTC 注册日）；`cohortDate < sinceDay` → **不出现在数组**；该日注册数 0 → 不出现；`now < cohortDate+8d`（观察窗 [D+1,D+8) 未走完）→ `observing:true` 且 `retainedIn7d/rate = null`；否则 rate = retainedIn7d/cohortSize（分母恒 >0，因为 0 注册的 cohort 已被剔除）。
- **决策：不新增 series 按天真口径 `activeUsers`**。真口径按天值只存在于上线日后，30 天序列大多数日期为 null——一条大面积断线的序列无法回答问题，还会诱导与代理段的历史对比（PRD §1 决策禁止混画）。真口径只输出「今日 DAU + WAU + 粘性 + 留存曲线」四个可决策数字；`series[].activeUsersProxy` 与 `comparison` 原样保留（接口加法，旧前端兼容）。
- 空值语义沿用 v1：`stickiness`/`rate` 分母 ≤0 → null → 前端「—」。

## 3. SQL 设计：全部并入 S6（telemetry 段），禁第 7 段

**并入段位结论：S6**。理由：S6 现最轻（10 分支/10 参数，全部单表），留存的 numerator 探测与 DAU 活动集是同一"活动集"域；S2 已 16 分支/31 参数，再并入会成最重段。合并后 S6 = 17 分支 / 35 参数（参数上限 999，S2 31 参先例），仍 1 条 prepared statement = 1 连接；`Promise.all` 长度与 `meta.requests` 恒 6（护栏测试不变）。

新窗口值（`DashboardWindow` 增 2 字段）：`weekStart = todayStart - 6*DAY_MS`；`cohortStart = todayStart - 30*DAY_MS`。

追加到 S6 SQL 末尾的 7 个分支（`?` 顺序即 bind 顺序）：

```sql
UNION ALL SELECT 'eng_dau_today', '', COUNT(*) FROM (
    SELECT user_id FROM works WHERE created_at >= ?
    UNION SELECT author_uid FROM community_posts WHERE published_at >= ?
    UNION SELECT uid FROM community_likes WHERE created_at >= ?
    UNION SELECT uid FROM community_favorites WHERE created_at >= ?
    UNION SELECT actor_uid FROM user_activity_logs WHERE actor_uid IS NOT NULL AND occurred_at >= ?)
UNION ALL SELECT 'eng_dau_prev_same', '', COUNT(*) FROM (
    SELECT user_id FROM works WHERE created_at >= ? AND created_at < ?
    UNION SELECT author_uid FROM community_posts WHERE published_at >= ? AND published_at < ?
    UNION SELECT uid FROM community_likes WHERE created_at >= ? AND created_at < ?
    UNION SELECT uid FROM community_favorites WHERE created_at >= ? AND created_at < ?
    UNION SELECT actor_uid FROM user_activity_logs WHERE actor_uid IS NOT NULL AND occurred_at >= ? AND occurred_at < ?)
UNION ALL SELECT 'eng_wau', '', COUNT(*) FROM (
    SELECT user_id FROM works WHERE created_at >= ?
    UNION SELECT author_uid FROM community_posts WHERE published_at >= ?
    UNION SELECT uid FROM community_likes WHERE created_at >= ?
    UNION SELECT uid FROM community_favorites WHERE created_at >= ?
    UNION SELECT actor_uid FROM user_activity_logs WHERE actor_uid IS NOT NULL AND occurred_at >= ?)
UNION ALL SELECT 'eng_tel_uid_rows', '', COUNT(*) FROM user_activity_logs
    WHERE actor_uid IS NOT NULL AND occurred_at >= ?
UNION ALL SELECT 'eng_since', '', (SELECT json_extract(value_json, '$') FROM system_settings WHERE setting_key = 'telemetry.uid_since')
UNION ALL SELECT 'eng_ret_cohort', strftime('%Y-%m-%d', created_at / 1000, 'unixepoch'), COUNT(*)
    FROM users WHERE created_at >= ? AND created_at < ? GROUP BY 2
UNION ALL SELECT 'eng_ret_num', strftime('%Y-%m-%d', u.created_at / 1000, 'unixepoch'), COUNT(*)
    FROM users u WHERE u.created_at >= ? AND u.created_at < ?
      AND EXISTS (
        SELECT 1 FROM works w WHERE w.user_id = u.uid
          AND w.created_at >= (u.created_at / 86400000) * 86400000 + 86400000
          AND w.created_at <  (u.created_at / 86400000) * 86400000 + 8 * 86400000
        UNION ALL SELECT 1 FROM community_posts p WHERE p.author_uid = u.uid
          AND p.published_at >= (u.created_at / 86400000) * 86400000 + 86400000
          AND p.published_at <  (u.created_at / 86400000) * 86400000 + 8 * 86400000
        UNION ALL SELECT 1 FROM community_likes l WHERE l.uid = u.uid
          AND l.created_at >= (u.created_at / 86400000) * 86400000 + 86400000
          AND l.created_at <  (u.created_at / 86400000) * 86400000 + 8 * 86400000
        UNION ALL SELECT 1 FROM community_favorites f WHERE f.uid = u.uid
          AND f.created_at >= (u.created_at / 86400000) * 86400000 + 86400000
          AND f.created_at <  (u.created_at / 86400000) * 86400000 + 8 * 86400000
        UNION ALL SELECT 1 FROM user_activity_logs a WHERE a.actor_uid = u.uid
          AND a.occurred_at >= (u.created_at / 86400000) * 86400000 + 86400000
          AND a.occurred_at <  (u.created_at / 86400000) * 86400000 + 8 * 86400000)
    GROUP BY 2
```

参数（25 个新 + 现有 10 = 35，追加在 `telemetryValues` 之后）：
`[todayStart×5, yesterdayStart/yesterdaySameMoment 交替×10, weekStart×5, weekStart, cohortStart, todayStart, cohortStart, todayStart]`。
`eng_dau_today` 窗口 `[todayStart, ∞)`：查询时刻之后无未来行，无需上界。观察窗起点用 `(created_at/86400000)*86400000` 取注册日 UTC 零点（SQLite 整数除法截断，时间戳恒正）——**窗口边界在 SQL 内算完，前端不做日切计算**（沿用 v1 约定）。

**EXPLAIN QUERY PLAN 预期（依赖索引）**：
| 分支 | 计划 | 索引 |
|---|---|---|
| eng_dau_today / prev_same / wau | 每源 SEARCH range | works→`idx_works_created_at_user`(0022)、posts→`idx_community_posts_published_at_uid`(0023 新)、likes/favorites→`*_created_at`(0022)、logs→`idx_user_activity_logs_created`(0022, actor_uid 过滤在其覆盖列上) |
| eng_tel_uid_rows | SEARCH actor_uid range | `idx_user_activity_logs_actor(actor_uid, occurred_at)`(0023 新) |
| eng_since | O(1) 主键标量子查询 | `system_settings` PK（low_stock_threshold 同款） |
| eng_ret_cohort | SEARCH created_at range | `idx_users_created_at`(0022) |
| eng_ret_num | 外层 SEARCH users range + 每用户 5 次 EXISTS 索引探测 | works→`idx_works_user_created`(既有)、posts→`idx_community_posts_author_published`(0023 新)、likes/favorites→`*_uid_created`(0023 新)、logs→`idx_user_activity_logs_actor`(0023 新) |

**`migrations/0023_engagement_indexes.sql`**（纯加索引 + 1 行设置，可回滚）：

```sql
CREATE INDEX IF NOT EXISTS idx_user_activity_logs_actor        ON user_activity_logs(actor_uid, occurred_at);
CREATE INDEX IF NOT EXISTS idx_community_posts_author_published ON community_posts(author_uid, published_at);
CREATE INDEX IF NOT EXISTS idx_community_posts_published_at_uid ON community_posts(published_at, author_uid);
CREATE INDEX IF NOT EXISTS idx_community_likes_uid_created      ON community_likes(uid, created_at);
CREATE INDEX IF NOT EXISTS idx_community_favorites_uid_created  ON community_favorites(uid, created_at);
-- 埋点上线日：迁移执行日即部署日；OR IGNORE 保证重复 apply 不覆盖首次值
INSERT OR IGNORE INTO system_settings (setting_key, value_json, description, created_at, updated_at)
  VALUES ('telemetry.uid_since', json_quote(date('now')), '真活跃/留存统计起始日（0023 部署日）', strftime('%s','now')*1000, strftime('%s','now')*1000);
```
（0022 的 partial index `idx_community_posts_published_at WHERE withdrawn_at IS NULL` 无法服务不含该谓词的 d_active/eng_dau 分支，0023 的非 partial `published_at_uid` 补上。`users(created_at, id)` 不需要：0022 `users(created_at)` 已覆盖 range 扫描，EXISTS 探测走各自表索引。）

## 4. 前端设计：E 区「活跃与留存」

| 文件 | 内容 |
|---|---|
| `dashboard/DashboardEngagement.tsx`（新） | E 区容器：3 小卡（复用 A 卡样式类 `admin-dash-kpi`）+ `RetentionChart`；props `{ engagement: DashboardEngagement | null }` |
| `dashboard/RetentionChart.tsx`（新） | Recharts `LineChart`：X=cohortDate `MM-DD`，Y=0-100%（`domain=[0,100]`，tick 带单位）；`dataKey="ratePct"`；**observing/`rate:null` 点不入线**（`connectNulls={false}` 自然断点）；observing 的 cohort 在 X 轴刻度下渲染灰字「观察中」（custom tick），Tooltip 对 null 点显示「观察中（注册未满 7 天）」，避让复用 `tooltipPosition.ts` |
| `adminDashboardModel.ts`（改） | `DashboardEngagement`/`RetentionPoint` 类型 + `parseEngagement()`（`parseDashboardAnalytics` 同款防御式解析，失败返 null）+ `formatStickiness()`；`DashboardAnalytics` 增可选 `engagement?` |
| `DashboardView.tsx`（改） | C 区 grid 之后、`DashboardTodoBar` 之前插入 `<DashboardEngagement engagement={analytics?.engagement ?? null} />`；趋势主图活跃线不变（仍代理口径，图注加「真口径见下区，自 {sinceDay} 起统计」） |
| `admin.css`（改） | `.admin-dash-engagement__chart { height: 240px }` 固定高 + 卡片行复用既有固定行高 → **高度数据无关，Δ≤2px 由 CSS 锚定保证** |
| `dashboardBlocks.test.tsx`（改） | E 区渲染 / 观察中 / 空态 / Δ≤2px 用例 |

- **口径标注**：卡标题「活跃用户」副行「含遥测事件 · UTC 当日」；`activeSource==='proxy'` 时加「（代理口径：遥测身份未生效）」；`null` → 「—」。
- **空态**：`DashboardEmptyState`（tone primary, scope `engagement`）；sinceDay 有值 → 「真活跃与留存自 {YYYY-MM-DD}（埋点上线）起统计，此前数据无法回补」；sinceDay 缺失 → 「埋点身份尚未生效（0023 迁移未执行）」。零数据态同样走固定 min-height，无 0 值假曲线。

## 5. 任务分解（4 个，按依赖）

| ID | 任务 | 文件 | 依赖 | 优先级 |
|---|---|---|---|---|
| **T1** | 埋点身份注入（worker） | `src/index.ts`、`src/middleware/access.ts`、`test/telemetry-identity.test.ts`（新） | — | P0 |
| **T2** | engagement 统计与 API + 0023 | `migrations/0023_engagement_indexes.sql`（新）、`src/routes/adminDashboard.ts`（DashboardWindow+2 窗口、S6 追加 7 分支、engagement 组装）、`test/admin-dashboard-engagement.sqlite.test.ts`（新） | —（可与 T1 并行） | P0 |
| **T3** | 前端 E 区 | `adminDashboardModel.ts`、`dashboard/DashboardEngagement.tsx`（新）、`dashboard/RetentionChart.tsx`（新）、`DashboardView.tsx`、`admin.css` | T2 | P1 |
| **T4** | 测试迁移与集成回归 | `dashboardBlocks.test.tsx`（E 区 + Δ≤2px）、browser fixture 补 `engagement` mock（含缺字段回归）、`npm run verify` 全绿 | T3 | P1 |

- T1 验收：`npm test && npm run typecheck`（worker）；伪造 uid 不落库、行数 1:1、两账号 uid 各归其位。
- T2 验收：`npx wrangler d1 migrations apply DB --local`；`npm test`；断言 `meta.requests===6`、`Promise.all` 长 6、旧字段 byte 级保留、固定 now 下 observing 边界正确。
- T3/T4 验收：`npm run verify`；E 区零数据 vs 有数据 boundingRect Δ≤2px；`grep -rn '#[0-9a-fA-F]\{6\}' dashboard/` 无输出。

**部署顺序**：0023 migration → worker（T1+T2，只做加法，旧前端读不到 `engagement` 不崩）→ 前端（T3/T4）。
**回滚**：T1 恢复 bind 字面量 `NULL`（v1 行为，不破坏任何消费方）；T2 `DROP INDEX` ×5 + `DELETE FROM system_settings WHERE setting_key='telemetry.uid_since'`；engagement 段无消费者，worker 可直接退版。

## 6. 测试策略与共享约定

- **后端（sqlite 测试，固定 now 注入 `getDashboardSnapshot`）**：①手写 SQL 对照任 3 日真 DAU；②账号 A/B 同接口 → actor_uid 各归其位；③body/header 塞 `uid: "victim"` → 落库值仍为会话 uid；④未登录 → 401 且行数 0（NULL 语义等价）；⑤同路由 N 次调用 → 行数 N（1:1）；⑥留存：造 D0/D-3/D-9 注册与活动 → observing 边界 `now = cohortStart+8d±1ms` 两态断言、0 注册日不在数组、sinceDay 前 cohort 被剔除；⑦wau=0 → stickiness null。
- **前端**：E 区 3 卡渲染与「—」；retention null 点断线不连线 + 灰字「观察中」；空态文案接 sinceDay；Δ≤2px（dashboardBlocks 同款 boundingRect 断言）。
- **共享约定**：沿用 v1 全部（`xxxProxy`=代理口径、null/0/— 三分法、比率后端算、UTC、works.user_id / community_posts.author_uid / likes.favorites.uid 三列名不混用）；新增 `engagement.*` 一律真口径（不带 Proxy 后缀）。

## 7. UNCLEAR 与最大风险

1. **R-cohort 性能**：`eng_ret_num` 对 30 天内每个注册用户做 5 次索引探测；注册量激增时扫描线性放大。**预案**：cohort 窗口 30→14 天（SQL 形状/参数不变，仅改 `cohortStart` 一个常量），需 PM 同意。
2. **R-sinceDay**：留存剔除依赖 0023 写入的 `telemetry.uid_since`；若迁移漏跑，retention 为空数组且 `warnings` 透出「0023 迁移未执行」（不静默造假数据）。
3. 其余无 UNCLEAR：留存并入段位（S6）、free_trial 登录态（✅）、窗口长度（30，带 14 降级预案）均已按代码证据定案。
