import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRequest } from './adminRequest';
import { AdminBadge, AdminButton, AdminEmptyState, AdminErrorState, AdminLoading, AdminToolbar } from './AdminPrimitives';
import { AdminDataTable, type AdminDataTableColumn } from './shared/AdminDataTable';
import { AdminPagination } from './shared/AdminPagination';
import { FilterBar } from './shared/FilterBar';
import { useAdminUrlState } from './adminUrlState';

/**
 * 批次 4：定时任务执行记录板块（GET /api/admin/cron-runs）。
 * 数据来自 cron_task_runs：每天每任务一行，失败也会记录（success/partial/failed）。
 *
 * 批次 A：补分页控件（后端默认 20/页）与 from/to（UTC 日历日，含首尾）筛选；
 * 筛选与页码进 URL（rl_cron_from/rl_cron_to/rl_cron_pg）。
 */

export interface CronRunItem {
  id: string;
  taskName: string;
  runDate: string;
  status: 'success' | 'partial' | 'failed' | string;
  durationMs: number | null;
  details: Record<string, unknown>;
  createdAt: number;
}

interface CronRunPage { items: CronRunItem[]; total: number; limit: number; offset: number }

export const cronTaskLabels: Record<string, string> = {
  work_cleanup: '已删除作品清理',
  specs_backfill: '社区帖子 specs 回填',
  tag_dictionary_recalibration: '标签字典使用计数校准',
};

export function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'success') return 'success';
  if (status === 'partial') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

export function durationText(durationMs: number | null): string {
  return typeof durationMs === 'number' && Number.isFinite(durationMs) ? `${Math.round(durationMs)} ms` : '—';
}

export function cronDetailsText(details: Record<string, unknown>): string {
  const entries = Object.entries(details ?? {}).filter(([, value]) => value !== undefined && value !== null);
  if (entries.length === 0) return '—';
  return entries.map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join('；');
}

/** cron-runs 筛选 URL 键（挂 runLogs 模块前缀 rl_，键加 cron_ 防与日志筛选冲突）。 */
export interface CronRunUrlState { cronFrom: string; cronTo: string; cronPg: number }
export const cronRunUrlDefaults: CronRunUrlState = { cronFrom: '', cronTo: '', cronPg: 1 };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 严格序列化：日期非法不进 URL；limit/offset 恒在。 */
export function cronRunsQuery(limit: number, offset: number, filters: CronRunUrlState = cronRunUrlDefaults): string {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (DATE_PATTERN.test(filters.cronFrom)) params.set('from', filters.cronFrom);
  if (DATE_PATTERN.test(filters.cronTo)) params.set('to', filters.cronTo);
  return `?${params.toString()}`;
}

export function CronRunsPanel({ request, pageSize = 20, initialRuns }: { request: AdminRequest; pageSize?: number; initialRuns?: CronRunItem[] }) {
  const [filters, setFilters] = useAdminUrlState<CronRunUrlState>('rl', cronRunUrlDefaults);
  const [limit, setLimit] = useState(pageSize);
  const page = Math.max(1, Math.floor(filters.cronPg));
  const offset = (page - 1) * limit;
  const [pageData, setPageData] = useState<CronRunPage | null>(() => initialRuns
    ? { items: initialRuns, total: initialRuns.length, limit: pageSize, offset: 0 }
    : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const epoch = useRef(0);
  const load = useCallback(async (targetLimit: number, targetOffset: number, targetFilters: CronRunUrlState) => {
    const version = ++epoch.current;
    setLoading(true); setError('');
    try {
      const result = await request<CronRunPage>('/api/admin/cron-runs' + cronRunsQuery(targetLimit, targetOffset, targetFilters));
      if (version !== epoch.current) return;
      if (result.ok && result.data && Array.isArray(result.data.items)) { setPageData(result.data); setError(''); }
      else setError((result.status === 403 ? '读取执行记录被服务端拒绝（403）：' : '定时任务执行记录读取失败：') + (result.error ?? '请重试'));
    } catch { if (version === epoch.current) setError('读取失败，请检查网络后重试。'); }
    finally { if (version === epoch.current) setLoading(false); }
  }, [request]);
  useEffect(() => { void load(limit, offset, filters); return () => { epoch.current++; }; }, [load, limit, offset, filters]);
  // 批次 5：共享表格列定义（机械替换，行为不变）。
  const columns: Array<AdminDataTableColumn<CronRunItem>> = [
    {
      key: 'taskName',
      label: '任务',
      render: item => <><strong>{cronTaskLabels[item.taskName] ?? item.taskName}</strong><small className="admin-mono">{item.taskName}</small></>,
    },
    { key: 'runDate', label: '运行日期' },
    { key: 'status', label: '状态', render: item => <AdminBadge tone={statusTone(item.status)}>{item.status}</AdminBadge> },
    { key: 'durationMs', label: '耗时', numeric: true, render: item => durationText(item.durationMs) },
    { key: 'details', label: '详情', render: item => <small>{cronDetailsText(item.details)}</small> },
  ];
  return <section aria-label="定时任务执行记录" aria-busy={loading}>
    <AdminToolbar actions={<AdminButton busy={loading} onClick={() => void load(limit, offset, filters)}>刷新记录</AdminButton>}>
      <h2>定时任务执行记录</h2>
      <p>每天（UTC）每任务一行，重跑当日任务会覆盖为最新结果；失败同样留痕。</p>
    </AdminToolbar>
    <FilterBar label="执行记录筛选" className="admin-stage-panel admin-log-filters"
      filters={<>
        <label>开始日期<input data-cron-from type="date" value={filters.cronFrom}
          onChange={event => setFilters({ cronFrom: event.target.value, cronPg: 1 })} /></label>
        <label>结束日期<input data-cron-to type="date" value={filters.cronTo}
          onChange={event => setFilters({ cronTo: event.target.value, cronPg: 1 })} /></label>
      </>}
      actions={<>
        <AdminButton variant="primary" busy={loading} onClick={() => void load(limit, offset, filters)}>查询</AdminButton>
        <AdminButton disabled={loading} onClick={() => setFilters(cronRunUrlDefaults)}>重置</AdminButton>
      </>} />
    {error && <AdminErrorState message={error} retry={() => void load(limit, offset, filters)} busy={loading} />}
    <div className="admin-stage-panel" aria-busy={loading}>
      {!pageData ? loading ? <AdminLoading /> : <AdminEmptyState title="尚无成功读取结果" /> : pageData.items.length === 0
        ? <AdminEmptyState title="没有匹配的执行记录" description="调整日期范围或重置后重试；记录在 Worker scheduled cron 首次运行后出现。" />
        : <>
          <AdminDataTable columns={columns} rows={pageData.items} rowKey={item => item.id} ariaLabel="定时任务执行记录" minWidth={640}
            rowAttrs={item => ({ 'data-cron-row': item.taskName })} />
          <AdminPagination label="定时任务执行记录分页" total={pageData.total} limit={pageData.limit} offset={pageData.offset} busy={loading}
            onPageChange={nextOffset => setFilters({ cronPg: Math.floor(nextOffset / limit) + 1 })}
            pageSizeOptions={[10, 20, 30, 50, 100]}
            onLimitChange={nextLimit => { setLimit(nextLimit); setFilters({ cronPg: 1 }); }} />
        </>}
    </div>
  </section>;
}
