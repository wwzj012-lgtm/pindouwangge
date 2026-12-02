import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CsvExportButton, CsvExportEntry, countCsvDataRows, downloadAdminCsv } from './CsvExportButton';
import { exportCsvFilename, exportCsvPath } from './adminUserModel';

describe('csv export path and filename', () => {
  it('builds the export endpoint path with a bounded limit', () => {
    expect(exportCsvPath('users')).toBe('/api/admin/export?type=users&limit=10000');
    expect(exportCsvPath('audit-logs', 500)).toBe('/api/admin/export?type=audit-logs&limit=500');
    expect(exportCsvPath('credit-ledger', 99999)).toBe('/api/admin/export?type=credit-ledger&limit=10000');
    expect(exportCsvPath('redemptions', 0)).toBe('/api/admin/export?type=redemptions&limit=1');
  });
  it('covers all 8 export types (批次 A 4 类)', () => {
    for (const type of ['welfare_grants', 'credit_checkins', 'user_activity_logs', 'announcements'] as const) {
      expect(exportCsvPath(type)).toBe(`/api/admin/export?type=${type}&limit=10000`);
    }
  });
  it('appends whitelisted filter params and skips empty values', () => {
    expect(exportCsvPath('user_activity_logs', 10000, { event_type: 'credits.checked_in', actor: 'u1', from: '2026-01-01', to: '2026-01-02' }))
      .toBe('/api/admin/export?type=user_activity_logs&limit=10000&event_type=credits.checked_in&actor=u1&from=2026-01-01&to=2026-01-02');
    expect(exportCsvPath('announcements', 10000, { status: '' }))
      .toBe('/api/admin/export?type=announcements&limit=10000');
    expect(exportCsvPath('credit_checkins', 10000, { uid: 'u9' }))
      .toBe('/api/admin/export?type=credit_checkins&limit=10000&uid=u9');
  });
  it('names the file by type and UTC date', () => {
    expect(exportCsvFilename('users', new Date('2026-07-12T00:00:00Z'))).toBe('users-20260712.csv');
    expect(exportCsvFilename('audit-logs', new Date('2026-01-02T00:00:00Z'))).toBe('audit-logs-20260102.csv');
    expect(exportCsvFilename('welfare_grants', new Date('2026-07-12T23:00:00Z'))).toBe('welfare_grants-20260712.csv');
  });
});

describe('downloadAdminCsv', () => {
  const csvResponse = () => new Response('\uFEFFuid\nu1\n', {
    status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' },
  });
  it('sends both admin credentials and triggers a download with the type+date filename', async () => {
    const fetcher = vi.fn().mockResolvedValue(csvResponse());
    const triggerDownload = vi.fn();
    const filename = await downloadAdminCsv('users', {
      fetcher: fetcher as unknown as typeof fetch,
      userToken: () => 'user-token',
      sessionToken: () => 'session-token',
      triggerDownload,
      date: new Date('2026-07-12T00:00:00Z'),
    });
    expect(filename).toBe('users-20260712.csv');
    const [path, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe(exportCsvPath('users'));
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer user-token');
    expect(headers['X-Admin-Session']).toBe('session-token');
    expect(init.credentials).toBe('include');
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    const [blob, downloadedName] = triggerDownload.mock.calls[0] as unknown as [Blob, string];
    expect(downloadedName).toBe('users-20260712.csv');
    expect(await blob.text()).toContain('uid');
  });
  it('forwards current module filters into the export query (批次 A 筛选同步)', async () => {
    const fetcher = vi.fn().mockResolvedValue(csvResponse());
    await downloadAdminCsv('user_activity_logs', {
      fetcher: fetcher as unknown as typeof fetch,
      userToken: () => 't', sessionToken: () => 's', triggerDownload: vi.fn(),
      filters: { event_type: 'credits.checked_in', actor: 'u1', from: '', to: '' },
    });
    const [path] = fetcher.mock.calls[0] as unknown as [string];
    expect(path).toBe(exportCsvPath('user_activity_logs', 10000, { event_type: 'credits.checked_in', actor: 'u1' }));
  });
  it('refuses to run without an admin bearer token', async () => {
    await expect(downloadAdminCsv('users', {
      fetcher: vi.fn(), userToken: () => null, sessionToken: () => 's', triggerDownload: vi.fn(),
    })).rejects.toThrow('后台会话凭证不可用');
  });
  it('surfaces server rejection messages instead of saving an error page', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ success: false, message: 'type 必须为 users、credit-ledger、redemptions 或 audit-logs' }, { status: 400 }));
    await expect(downloadAdminCsv('users', {
      fetcher: fetcher as unknown as typeof fetch, userToken: () => 't', sessionToken: () => 's', triggerDownload: vi.fn(),
    })).rejects.toThrow('type 必须为');
  });
  it('refuses non-CSV payloads (e.g. an HTML login page)', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('<html>login</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    await expect(downloadAdminCsv('users', {
      fetcher: fetcher as unknown as typeof fetch, userToken: () => 't', sessionToken: () => 's', triggerDownload: vi.fn(),
    })).rejects.toThrow('未返回 CSV');
  });
});

describe('countCsvDataRows（批次 UI 精修 ⑤：0 数据行导出拦截）', () => {
  it('counts data rows excluding BOM, header and trailing blank lines', () => {
    expect(countCsvDataRows('\uFEFFuid,email\nu1,a@x\nu2,b@x\n')).toBe(2);
    expect(countCsvDataRows('uid,email\n')).toBe(0);
    expect(countCsvDataRows('uid,email\n\n')).toBe(0);
    expect(countCsvDataRows('')).toBe(0);
  });
  it('intercepts a header-only export with an actionable hint instead of downloading', async () => {
    const headerOnly = (status: number) => ({
      ok: status === 200, status,
      headers: { get: (name: string) => name === 'Content-Type' ? 'text/csv; charset=utf-8' : null },
      blob: async () => new Blob(['\uFEFFuid,email\n'], { type: 'text/csv' }),
    });
    const fetcher = vi.fn().mockResolvedValue(headerOnly(200));
    const triggerDownload = vi.fn();
    await expect(downloadAdminCsv('users', {
      fetcher: fetcher as unknown as typeof fetch,
      userToken: () => 't', sessionToken: () => 's', triggerDownload,
    })).rejects.toThrow('没有数据行——调整筛选条件或时间范围后重试');
    expect(triggerDownload).not.toHaveBeenCalled();
  });
});

describe('CsvExportButton rendering', () => {
  it('renders a normal download button with the type marker', () => {
    const html = renderToStaticMarkup(React.createElement(CsvExportButton, { type: 'users', label: '导出用户 CSV' }));
    expect(html).toContain('导出用户 CSV');
    expect(html).toContain('data-csv-export="users"');
    expect(html).toContain('data-csv-export-button');
  });
  it('renders the unified entry shell with per-type buttons (批次 A)', () => {
    const html = renderToStaticMarkup(React.createElement(CsvExportEntry, {
      description: '导出当前筛选结果',
      entries: [
        { type: 'welfare_grants', label: '导出发放明细 CSV' },
        { type: 'credit_checkins', label: '导出签到记录 CSV', filters: { uid: 'u1' } },
      ],
    }));
    expect(html).toContain('data-csv-entry');
    expect(html).toContain('导出当前筛选结果');
    expect(html).toContain('data-csv-export="welfare_grants"');
    expect(html).toContain('data-csv-export="credit_checkins"');
    expect(html).toContain('导出发放明细 CSV');
  });
});
