/**
 * 批次 C ⑫：公告效果展示纯函数（触达/点击率，冷启动空态不显示假 0%）。
 *
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { announcementCtrText, announcementReachText } from './AdminAnnouncementsConfig';

describe('announcement metrics text（批次 C ⑫）', () => {
  it('shows — for null/missing ctr (no fake 0%) and 无埋点数据 for cold-start reach', () => {
    expect(announcementCtrText(null)).toBe('—');
    expect(announcementCtrText({ reach: null, clicks: null, ctr: null })).toBe('—');
    expect(announcementCtrText({ reach: 2, clicks: 1, ctr: 0.5 })).toBe('50.0%');
    expect(announcementCtrText({ reach: 0, clicks: 0, ctr: null })).toBe('—');
    expect(announcementReachText(null)).toBe('无埋点数据');
    expect(announcementReachText({ reach: null, clicks: null, ctr: null })).toBe('无埋点数据');
    expect(announcementReachText({ reach: 0, clicks: 0, ctr: null })).toBe('0');
  });
});
