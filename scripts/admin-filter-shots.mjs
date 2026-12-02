/**
 * 管理端视觉重设计 v2 验收截图（离线、无网络请求），1440px 宽：
 * - artifacts/admin-v2-users.png   （AdminUsers 用户查询页）
 * - artifacts/admin-v2-runlogs.png （RunLogsViewer 运行日志页）
 *
 * 做法：esbuild 把真实组件（完整 admin 外壳 + AdminUsers / RunLogsViewer）打成 IIFE，
 * 内联真实 admin.css，playwright-core 驱动本机 Chrome 截图。
 * 参照 AdminUsers.browser.test.ts / scripts/admin-dashboard-shots.mjs 模式。
 *
 * 用法：node scripts/admin-filter-shots.mjs [输出目录]（默认项目 artifacts/）
 */
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { build } = createRequire(require.resolve('vite'))('esbuild');

const outDir = resolve(process.argv[2] ?? join(projectRoot, 'artifacts'));
const browserPath = process.env.ADMIN_FILTER_SHOT_BROWSER ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!browserPath) throw new Error('no Chrome/Edge binary found');

const adminCss = readFileSync(join(projectRoot, 'src/components/admin/admin.css'), 'utf8');
const working = mkdtempSync(join(tmpdir(), 'admin-filter-shots-'));

/** 打包一个页面（users / runLogs）：stdin 注入页码，离线垫片替换 AuthContext / utils/api。 */
async function bundlePage(page) {
  const bundle = await build({
    absWorkingDir: projectRoot,
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    stdin: { contents: `import { runAdminShot } from './scripts/admin-filter-shot-fixture';\nrunAdminShot(${JSON.stringify(page)});`, resolveDir: projectRoot, loader: 'tsx' },
    plugins: [{ name: 'offline-admin-dependencies', setup(builder) {
      builder.onResolve({ filter: /context\/AuthContext$/ }, () => ({ path: 'auth', namespace: 'admin-fixture' }));
      builder.onResolve({ filter: /utils\/api$/ }, () => ({ path: 'api', namespace: 'admin-fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'admin-fixture' }, (args) => ({ contents: args.path === 'auth'
        ? "export const useAuth = () => ({ currentUser: { uid: 'operator-one', displayName: '运营管理员' } });"
        : 'export const getApiToken = () => null; export const getAdminSessionToken = () => null; export const clearAdminSession = () => {}; export const setAdminSessionToken = () => {};' }));
      builder.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'text' }));
    } }],
  });
  return bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

// v2 画布 #f4f5f7 与 admin.css token 保持一致。
function writePage(page, script) {
  const htmlPath = join(working, `${page}.html`);
  writeFileSync(htmlPath, `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:#f4f5f7}
${adminCss}</style>
<body><div id="root"></div><script>${script}</script></body></html>`);
  return htmlPath;
}

// 每页等待到列表真正挂载（筛选栏 + 表格数据行都在 DOM 中）。
const READY_SELECTOR = {
  users: ['.admin-user-filters', '[data-user-row]'],
  runLogs: ['[aria-label="运行日志"]', '.admin-stage-table tbody tr'],
};

const SHOTS = [
  { page: 'users', out: join(outDir, 'admin-v2-users.png') },
  { page: 'runLogs', out: join(outDir, 'admin-v2-runlogs.png') },
];

const browser = await chromium.launch({
  executablePath: browserPath,
  args: ['--force-prefers-reduced-motion', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>'],
});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  for (const shot of SHOTS) {
    const htmlPath = writePage(shot.page, await bundlePage(shot.page));
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    for (const selector of READY_SELECTOR[shot.page]) await page.waitForSelector(selector, { timeout: 20000 });
    // 展开用户页「更多筛选」，让注册起止的 date 字段进入截图。
    await page.evaluate(() => {
      const details = document.querySelector('[data-more-filters]');
      if (details instanceof HTMLDetailsElement) details.open = true;
    });
    await page.waitForTimeout(200);
    if (errors.length) throw new Error(`browser errors on ${shot.page}: ` + errors.join('; '));
    await page.screenshot({ path: shot.out, fullPage: true });
    console.log('shot ->', shot.out, '(1440px,', shot.page + ')');
  }
  await context.close();
} finally {
  await browser.close();
  if (dirname(working) !== resolve(tmpdir()) || !basename(working).startsWith('admin-filter-shots-')) {
    throw new Error('unexpected temp dir ' + working);
  }
  rmSync(working, { recursive: true, force: true });
}
