/**
 * 资料页改版视觉验收截图（离线、无网络请求）。
 *
 * 用 esbuild 把真实 AccountManagementModal（mock useAuth / 头像上传）打成
 * IIFE，内联真实 Tailwind 编译样式，用 playwright-core 驱动本机 Chrome，
 * 在 390px 视口下输出四张 .tmp-profile-*.png：
 *   1. 全弹窗（默认态）
 *   2. 修改密码区展开态
 *   3. 头像上传超限错误态（mock 上传抛错）
 *   4. 头像上传成功态（mock 上传返回 URL）
 *
 * 用法：node scripts/profile-modal-shots.mjs [输出目录]（默认项目根目录）
 */
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const outDir = resolve(process.argv[2] ?? projectRoot);
const browserPath = process.env.PROFILE_SHOT_BROWSER ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!browserPath) throw new Error('no Chrome/Edge binary found');

// Compile the real Tailwind stylesheet instead of approximating it.
const cssBuild = await viteBuild({
  configFile: false, logLevel: 'error', plugins: [tailwindcss()],
  build: { write: false, rollupOptions: { input: resolve(projectRoot, 'src/index.css') } },
});
const outputs = Array.isArray(cssBuild) ? cssBuild.flatMap((item) => item.output) : 'output' in cssBuild ? cssBuild.output : [];
const css = outputs.flatMap((item) => item.type === 'asset' && item.fileName.endsWith('.css') ? [item.source] : []).join('\n');

const fixtureSource = `
import { mountProfileModalShots } from './scripts/profile-modal-shot-fixture.tsx';
mountProfileModalShots();
`;

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const bundle = await esbuild.build({
  absWorkingDir: projectRoot,
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
  stdin: { contents: fixtureSource, resolveDir: projectRoot, loader: 'tsx' },
  plugins: [
    { name: 'offline-profile-shots', setup(builder) {
      builder.onResolve({ filter: /context\/AuthContext$/ }, () => ({ path: 'auth', namespace: 'profile-shots' }));
      builder.onResolve({ filter: /utils\/avatar$/ }, () => ({ path: 'avatar', namespace: 'profile-shots' }));
      builder.onLoad({ filter: /.*/, namespace: 'profile-shots' }, (args) => ({ contents: {
        auth: `
          const profile = {
            uid: 'usr_206310680', email: 'creator@pindou.cn', displayName: '拼豆小星',
            photoURL: null, authProvider: 'password', role: 'user', isVip: false,
            member_type: 0, member_expire: null, freeTrialUsed: false, createdAt: 1, updatedAt: 1,
          };
          export const useAuth = () => ({
            userProfile: profile, updateUserProfile: async () => ({ success: true, message: '个人资料修改成功！' }),
            changePassword: async () => ({ success: true, message: '密码修改成功，其他设备已自动退出' }),
            logoutUser: async () => undefined, isVip: false, isPro: false,
          });
        `,
        avatar: `
          export const uploadAvatar = async () => {
            if (globalThis.__profileShotAvatarError) throw new Error('原图 25MB 超过 20MB 限制，请先裁剪或压缩后再上传');
            return { id: 'uav_shot', url: 'https://images.pindou.local/avatar/ok.png', contentType: 'image/webp', byteLength: 2048 };
          };
        `,
      }[args.path] }));
    } },
  ],
});
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const working = mkdtempSync(join(tmpdir(), 'profile-shots-'));
const pagePath = join(working, 'profile.html');
writeFileSync(pagePath, `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:#f8fafc}${css}</style>
<body><div id="root"></div><script>${script}</script></body></html>`);

const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  executablePath: browserPath,
  args: ['--force-prefers-reduced-motion', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>'],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(pagePath).href);
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await page.waitForTimeout(400);

  // 1. 全弹窗默认态
  await page.screenshot({ path: join(outDir, '.tmp-profile-modal-390.png'), fullPage: false });

  // 2. 修改密码区展开态
  await page.getByText('修改登录密码').click();
  await page.waitForSelector('input[type="password"]', { timeout: 5000 });
  await page.screenshot({ path: join(outDir, '.tmp-profile-password-open.png'), fullPage: false });

  // 3. 头像上传超限错误态
  await page.evaluate(() => { globalThis.__profileShotAvatarError = true; });
  await page.setInputFiles('input[type="file"]', {
    name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(1024, 7),
  });
  await page.waitForSelector('[role="alert"]', { timeout: 5000 });
  await page.screenshot({ path: join(outDir, '.tmp-profile-avatar-error.png'), fullPage: false });

  // 4. 头像上传成功态
  await page.evaluate(() => { globalThis.__profileShotAvatarError = false; });
  await page.setInputFiles('input[type="file"]', {
    name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(1024, 7),
  });
  await page.waitForSelector('[role="status"]', { timeout: 5000 });
  await page.waitForTimeout(600); // 等 <img> 预览布局稳定
  await page.screenshot({ path: join(outDir, '.tmp-profile-avatar-success.png'), fullPage: false });

  console.log('profile shots written to', outDir);
} finally {
  await browser.close();
}
