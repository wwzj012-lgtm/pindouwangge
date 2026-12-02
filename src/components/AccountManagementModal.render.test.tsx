/**
 * AccountManagementModal component tests (资料页改版)。
 * 覆盖：预设头像行已删除、账号信息只读展示、修改密码折叠区校验与提交、
 * 头像上传错误/成功文案透出。useAuth 与头像上传在模块级 mock。
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { AccountManagementModal } from './AccountManagementModal';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  uploadAvatar: vi.fn(),
}));

const updateUserProfile = vi.fn();
const changePassword = vi.fn();
const logoutUser = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    userProfile: (globalThis as Record<string, unknown>).__modalProfileFixture,
    updateUserProfile,
    changePassword,
    logoutUser,
    isVip: false,
    isPro: false,
  }),
}));

vi.mock(import('../utils/avatar'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/avatar')>();
  return {
    ...actual,
    uploadAvatar: mocks.uploadAvatar,
  };
});

const roots: Root[] = [];

interface ProfileFixture {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  authProvider?: 'firebase' | 'password' | 'guest';
  role: 'user' | 'admin';
  isVip: boolean;
  member_type: 0 | 1 | 2;
  member_expire: number | null;
  freeTrialUsed: boolean;
  createdAt: number;
  updatedAt: number;
}

const baseProfile: ProfileFixture = {
  uid: 'usr_206310680',
  email: 'creator@pindou.cn',
  displayName: '拼豆小星',
  photoURL: null,
  authProvider: 'password',
  role: 'user',
  isVip: false,
  member_type: 0,
  member_expire: null,
  freeTrialUsed: false,
  createdAt: 1,
  updatedAt: 1,
};

function setProfileFixture(profile: ProfileFixture): void {
  (globalThis as Record<string, unknown>).__modalProfileFixture = profile;
}

function mountModal(): void {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(<AccountManagementModal isOpen onClose={() => undefined} />);
  });
}

function setInput(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => { setter.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); });
}

function selectFile(file: File): void {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}

async function flush(): Promise<void> {
  await act(async () => { await Promise.resolve(); });
}

function messageText(): string {
  return document.querySelector('[role="alert"], [role="status"]')?.textContent ?? '';
}

function passwordToggle(): HTMLButtonElement {
  const toggle = Array.from(document.querySelectorAll('button'))
    .find((button) => button.textContent?.includes('修改登录密码'));
  if (!toggle) throw new Error('password toggle not found');
  return toggle;
}

/** 展开修改密码折叠区并返回其中的三个密码输入框。 */
async function openPasswordSection(): Promise<HTMLInputElement[]> {
  act(() => { passwordToggle().dispatchEvent(new Event('click', { bubbles: true })); });
  await flush();
  return Array.from(document.querySelectorAll('input[type="password"]')) as HTMLInputElement[];
}

/** 修改密码折叠区内的独立表单（第二个 <form>）。 */
async function submitPasswordForm(): Promise<void> {
  const forms = document.querySelectorAll('form');
  const form = forms[1];
  if (!form) throw new Error('password form not found');
  act(() => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await flush();
}

beforeEach(() => {
  setProfileFixture(baseProfile);
  mocks.uploadAvatar.mockReset();
  updateUserProfile.mockReset();
  changePassword.mockReset();
  logoutUser.mockReset();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => { root.unmount(); });
  document.body.innerHTML = '';
});

describe('AccountManagementModal 资料页改版', () => {
  it('不再渲染“快捷选择精品拼豆风格头像”预设行', () => {
    mountModal();
    expect(document.body.textContent).not.toContain('快捷选择');
    expect(document.body.textContent).not.toContain('像素萌猫');
    expect(document.querySelectorAll('img[src*="unsplash"]').length).toBe(0);
  });

  it('只读展示账号邮箱与拼豆号，并说明账号不可更改', () => {
    mountModal();
    expect(document.body.textContent).toContain('creator@pindou.cn');
    expect(document.body.textContent).toContain('usr_20631');
    expect(document.body.textContent).toContain('账号信息不可更改');
    // 账号信息为只读展示，无邮箱/拼豆号输入框。
    const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
    expect(inputs.some((input) => input.type === 'email')).toBe(false);
    expect(inputs.filter((input) => input.type !== 'file' && input.type !== 'password').length).toBe(1);
  });

  it('修改密码区默认折叠，展开后出现三个密码输入框与独立保存按钮', async () => {
    mountModal();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    const fields = await openPasswordSection();
    expect(fields.length).toBe(3);
    expect(document.body.textContent).toContain('保存新密码');
    expect(document.body.textContent).toContain('8-72 位');
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('访客账号展开改密码区时给出明确不可改提示', async () => {
    setProfileFixture({ ...baseProfile, authProvider: 'guest' });
    mountModal();
    await openPasswordSection();
    expect(document.body.textContent).toContain('访客方式');
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('新密码过短时给出明确校验文案且不提交', async () => {
    mountModal();
    const [current, next, confirm] = await openPasswordSection();
    setInput(current, 'old-password');
    setInput(next, 'short');
    setInput(confirm, 'short');
    await submitPasswordForm();
    expect(messageText()).toContain('新密码长度需为 8 至 72 个字符');
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('两次新密码不一致时不提交并提示', async () => {
    mountModal();
    const [current, next, confirm] = await openPasswordSection();
    setInput(current, 'old-password');
    setInput(next, 'brand-new-password');
    setInput(confirm, 'different-password');
    await submitPasswordForm();
    expect(messageText()).toContain('两次输入的新密码不一致');
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('新密码与当前密码相同时不提交并提示', async () => {
    mountModal();
    const [current, next, confirm] = await openPasswordSection();
    setInput(current, 'same-password-1');
    setInput(next, 'same-password-1');
    setInput(confirm, 'same-password-1');
    await submitPasswordForm();
    expect(messageText()).toContain('新密码不能与当前密码相同');
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('合法输入提交修改密码，成功后清空输入并折叠区块', async () => {
    mountModal();
    changePassword.mockResolvedValue({ success: true, message: '密码修改成功，其他设备已自动退出' });
    const [current, next, confirm] = await openPasswordSection();
    setInput(current, 'old-password');
    setInput(next, 'brand-new-password');
    setInput(confirm, 'brand-new-password');
    await submitPasswordForm();
    expect(changePassword).toHaveBeenCalledWith('old-password', 'brand-new-password');
    expect(messageText()).toContain('密码修改成功');
    expect((document.querySelector('input[type="password"]'))).toBeNull();
  });

  it('头像文件超过限制时透出具体错误文案', async () => {
    mountModal();
    mocks.uploadAvatar.mockRejectedValue(new Error('原图 25MB 超过 20MB 限制，请先裁剪或压缩后再上传'));
    selectFile(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    await flush();
    expect(messageText()).toContain('超过 20MB 限制');
  });

  it('头像上传成功后提示保存资料，并进入保存流程', async () => {
    mountModal();
    mocks.uploadAvatar.mockResolvedValue({ id: 'uav_a'.repeat(4), url: 'https://api.example/api/user/avatar/public?id=uav_abc', contentType: 'image/webp', byteLength: 2048 });
    updateUserProfile.mockResolvedValue({ success: true, message: '个人资料修改成功！' });
    selectFile(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    await flush();
    expect(messageText()).toContain('头像已上传');
    expect(mocks.uploadAvatar).toHaveBeenCalledTimes(1);

    // 上传后头像未保存 → 提交资料表单（第一个 <form>）时携带 photoURL 变更。
    const profileForm = document.querySelector('form');
    act(() => { profileForm!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await flush();
    expect(updateUserProfile).toHaveBeenCalledWith({ photoURL: 'https://api.example/api/user/avatar/public?id=uav_abc' });
  });
});
