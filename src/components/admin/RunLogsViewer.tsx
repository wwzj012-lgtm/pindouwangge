import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRequest } from './adminRequest';
import { AdminBadge, AdminButton, AdminEmptyState, AdminErrorState, AdminLoading, AdminToolbar } from './AdminPrimitives';
import { AdminDataTable, type AdminDataTableColumn } from './shared/AdminDataTable';
import { AdminPagination } from './shared/AdminPagination';
import { FilterBar } from './shared/FilterBar';
import { CsvExportEntry } from './CsvExportButton';
import { useAdminUrlState } from './adminUrlState';
import { dateText } from './adminUserModel';

/**
 * 批次 4：运行日志板块（GET /api/admin/run-logs）。
 * 两源切换：activity = user_activity_logs（用户行为事件），audit = audit_logs
 * （旧版管理审计行）。结构化写操作审计在「操作审计」板块，不在本页。
 *
 * 批次 A：筛选进 URL（rl_et/rl_act/rl_from/rl_to/rl_pg，useAdminUrlState 第一波），
 * 事件类型/操作者/UTC 日期范围 AND 组合下发；activity 源导出 user_activity_logs
 * （筛选同步），audit 源导出 audit-logs。
 */

export type RunLogSource = 'activity' | 'audit';

interface ActivityLogItem {
  id: string; actorUid: string | null; eventType: string; entityType: string | null;
  entityId: string | null; metadata: unknown; occurredAt: number;
}
interface AuditLogItem {
  id: string; operatorUid: string | null; operatorEmail: string | null;
  action: string; details: string | null; timestamp: number;
}

interface RunLogPage {
  type: RunLogSource; items: Array<ActivityLogItem | AuditLogItem>; total: number; limit: number; offset: number;
}

export const runLogSources: Array<{ id: RunLogSource; label: string }> = [
  { id: 'activity', label: '用户活动' },
  { id: 'audit', label: '管理审计' },
];

/** run-logs 筛选的 URL 键规范（统一键 _et/_act/_from/_to/_pg）。 */
export interface RunLogUrlState { et: string; act: string; from: string; to: string; pg: number }
export const runLogUrlDefaults: RunLogUrlState = { et: '', act: '', from: '', to: '', pg: 1 };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 严格序列化查询串：空筛选不进 URL，日期必须为 YYYY-MM-DD。 */
export function runLogQuery(source: RunLogSource, limit: number, offset: number, filters: RunLogUrlState = runLogUrlDefaults): string {
  const params = new URLSearchParams({ type: source, limit: String(limit), offset: String(offset) });
  if (filters.et.trim()) params.set('eventType', filters.et.trim());
  if (filters.act.trim()) params.set('actor', filters.act.trim());
  if (DATE_PATTERN.test(filters.from)) params.set('from', filters.from);
  if (DATE_PATTERN.test(filters.to)) params.set('to', filters.to);
  return `?${params.toString()}`;
}

/** 导出 user_activity_logs 时的筛选透传（后端白名单：event_type/actor/from/to）。 */
export function runLogExportFilters(filters: RunLogUrlState): Record<string, string> {
  const result: Record<string, string> = {};
  if (filters.et.trim()) result.event_type = filters.et.trim();
  if (filters.act.trim()) result.actor = filters.act.trim();
  if (DATE_PATTERN.test(filters.from)) result.from = filters.from;
  if (DATE_PATTERN.test(filters.to)) result.to = filters.to;
  return result;
}

export function isActivityItem(item: ActivityLogItem | AuditLogItem): item is ActivityLogItem {
  return 'eventType' in item && 'occurredAt' in item;
}

const eventTone = (eventType: string): 'neutral' | 'success' | 'warning' | 'danger' => {
  if (/error|fail/.test(eventType)) return 'danger';
  if (/publish|checked_in|completed/.test(eventType)) return 'success';
  return 'neutral';
};

export function RunLogsViewer({ request, pageSize = 30, initialItems, initialSource = 'activity' }: { request: AdminRequest; pageSize?: number; initialItems?: Array<ActivityLogItem | AuditLogItem>; initialSource?: RunLogSource }) {
  const [source, setSource] = useState<RunLogSource>(initialSource);
  // 筛选 + 页码进 URL（rl_ 前缀）；非法值在 hook 内回默认。
  const [filters, setFilters] = useAdminUrlState<RunLogUrlState>('rl', runLogUrlDefaults);
  const [limit, setLimit] = useState(pageSize);
  const page = Math.max(1, Math.floor(filters.pg));
  const offset = (page - 1) * limit;
  const [pageData, setPageData] = useState<RunLogPage | null>(() => initialItems
    ? { type: initialSource, items: initialItems, total: initialItems.length, limit: pageSize, offset: 0 }
    : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const epoch = useRef(0);
  const load = useCallback(async (target: RunLogSource, targetLimit: number, targetOffset: number, targetFilters: RunLogUrlState) => {
    const version = ++epoch.current;
    setLoading(true); setError('');
    try {
      const result = await request<RunLogPage>('/api/admin/run-logs' + runLogQuery(target, targetLimit, targetOffset, targetFilters));
      if (version !== epoch.current) return;
      if (result.ok && result.data && Array.isArray(result.data.items) && result.data.type === target) {
        setPageData(result.data); setError('');
      } else setError((result.status === 403 ? '读取日志被服务端拒绝（403）：' : '运行日志读取失败：') + (result.error ?? '请重试'));
    } catch { if (version === epoch.current) setError('读取失败，请检查网络后重试。'); }
    finally { if (version === epoch.current) setLoading(false); }
  }, [request]);
  useEffect(() => { void load(source, limit, offset, filters); return () => { epoch.current++; }; }, [load, source, limit, offset, filters]);
  const total = pageData?.total ?? 0;
  // 批次 5：共享表格列定义。两种数据源形状不同，列集合保持一致，单元格内按行分支。
  const columns: Array<AdminDataTableColumn<ActivityLogItem | AuditLogItem>> = [
    {
      key: 'time',
      label: '时间',
      render: item => dateText(isActivityItem(item) ? item.occurredAt : item.timestamp),
    },
    {
      key: 'actor',
      label: '来源主体',
      render: item => <span className="admin-mono">{isActivityItem(item) ? item.actorUid ?? '系统' : (item.operatorUid ?? '—') + (item.operatorEmail ? ` (${item.operatorEmail})` : '')}</span>,
    },
    {
      key: 'action',
      label: '事件 / 动作',
      render: item => isActivityItem(item)
        ? <AdminBadge tone={eventTone(item.eventType)}>{item.eventType}</AdminBadge>
        : <AdminBadge>{item.action}</AdminBadge>,
    },
    {
      key: 'detail',
      label: '明细',
      render: item => isActivityItem(item)
        ? <small>{item.entityType ?? '—'}{item.entityId ? ` · ${item.entityId}` : ''}</small>
        : <small className="admin-final-excerpt">{item.details ?? '—'}</small>,
    },
  ];
  return <section aria-label="运行日志" aria-busy={loading}>
    <AdminToolbar actions={<AdminButton busy={loading} onClick={() => void load(source, limit, offset, filters)}>刷新日志</AdminButton>}>
      <h2>运行日志</h2>
      <p>原「系统日志」按数据源分流：用户活动与管理审计分开检索。</p>
    </AdminToolbar>
    <div className="admin-module-tabs" role="group" aria-label="日志来源">
      {runLogSources.map(item => <AdminButton key={item.id} aria-pressed={source === item.id}
        variant={source === item.id ? 'primary' : 'secondary'}
        onClick={() => { setSource(item.id); setFilters({ pg: 1 }); }}>{item.label}</AdminButton>)}
    </div>
    <FilterBar label="运行日志筛选" className="admin-stage-panel admin-log-filters"
      filters={<>
        <label>{source === 'activity' ? '事件类型' : '动作'}<input data-runlogs-event value={filters.et} maxLength={80}
          placeholder={source === 'activity' ? '如 credits.checked_in' : '如 ADMIN_UPSERT_SYSTEM_SETTING'}
          onChange={event => setFilters({ et: event.target.value, pg: 1 })} /></label>
        <label>操作者 UID<input data-runlogs-actor value={filters.act} maxLength={128} placeholder="留空为全部"
          onChange={event => setFilters({ act: event.target.value, pg: 1 })} /></label>
        <label>起始日期<input data-runlogs-from type="date" value={filters.from}
          onChange={event => setFilters({ from: event.target.value, pg: 1 })} /></label>
        <label>结束日期<input data-runlogs-to type="date" value={filters.to}
          onChange={event => setFilters({ to: event.target.value, pg: 1 })} /></label>
      </>}
      actions={<>
        <AdminButton variant="primary" busy={loading} onClick={() => void load(source, limit, offset, filters)}>查询</AdminButton>
        <AdminButton disabled={loading} onClick={() => setFilters(runLogUrlDefaults)}>重置</AdminButton>
      </>} />
    <CsvExportEntry description="导出当前筛选结果（最多 10000 行，文件名含 UTC 日期）"
      entries={source === 'activity'
        ? [{ type: 'user_activity_logs', label: '导出活动日志 CSV', filters: runLogExportFilters(filters) }]
        : [{ type: 'audit-logs', label: '导出审计日志 CSV' }]} />
    {error && <AdminErrorState message={error} retry={() => void load(source, limit, offset, filters)} busy={loading} />}
    <div className="admin-stage-panel" aria-busy={loading}>
      {!pageData ? loading ? <AdminLoading /> : <AdminEmptyState title="尚无成功读取结果" /> : pageData.items.length === 0
        ? <AdminEmptyState title="没有匹配的日志" description="调整筛选条件后重试。" />
        : <AdminDataTable columns={columns} rows={pageData.items} rowKey={item => item.id} ariaLabel="运行日志列表" minWidth={620}
          rowAttrs={item => ({ 'data-runlog-row': isActivityItem(item) ? 'activity' : 'audit' })} />}
      {pageData && <AdminPagination label="运行日志分页" total={total} limit={pageData.limit} offset={pageData.offset} busy={loading}
        onPageChange={nextOffset => setFilters({ pg: Math.floor(nextOffset / limit) + 1 })}
        pageSizeOptions={[10, 20, 30, 50, 100]}
        onLimitChange={nextLimit => { setLimit(nextLimit); setFilters({ pg: 1 }); }} />}
    </div>
  </section>;
}
