import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolvePhotoUrl } from './avatar';

/**
 * 头像 URL 解析回归测试：
 * 后端不再返回绝对 URL（曾因 Pages 网关把请求改写到内部 origin
 * https://stellabean-api.internal，导致落库与响应都带着坏地址），
 * 改为返回稳定相对路径 `/api/user/avatar/public?id=...`，前端经统一
 * apiBase 拼接展示，并对历史脏数据（internal 前缀绝对 URL）自愈。
 */

describe('resolvePhotoUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns null for empty values', () => {
    expect(resolvePhotoUrl(null)).toBeNull();
    expect(resolvePhotoUrl(undefined)).toBeNull();
    expect(resolvePhotoUrl('')).toBeNull();
  });

  it('resolves backend relative avatar paths through the unified api base', () => {
    vi.stubEnv('VITE_WORKER_API_URL', 'https://backend.example.test');
    const url = resolvePhotoUrl('/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
    expect(url).toBe('https://backend.example.test/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
  });

  it('heals legacy dirty rows that embed the broken internal origin', () => {
    vi.stubEnv('VITE_WORKER_API_URL', 'https://backend.example.test');
    const url = resolvePhotoUrl('https://stellabean-api.internal/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
    expect(url).toBe('https://backend.example.test/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
    expect(url).not.toContain('stellabean-api.internal');
  });

  it('keeps data URLs and unrelated absolute URLs untouched', () => {
    const dataUrl = 'data:image/webp;base64,UklGRg==';
    expect(resolvePhotoUrl(dataUrl)).toBe(dataUrl);
    expect(resolvePhotoUrl('https://images.example.com/preset-avatar.png')).toBe('https://images.example.com/preset-avatar.png');
  });

  it('falls back to the default worker origin when no env override is set', () => {
    vi.stubEnv('VITE_WORKER_API_URL', '');
    const url = resolvePhotoUrl('/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
    expect(url).toBe('https://stellabean-api.wwzj012.workers.dev/api/user/avatar/public?id=uav_0c6d9c6e95994eb4ac3309a29a762b01');
  });
});
