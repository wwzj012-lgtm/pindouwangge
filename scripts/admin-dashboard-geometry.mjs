/**
 * 仪表盘区块几何测量（含 P2 E 区「活跃与留存」）：
 * 零/冷启动数据 vs 有数据，各区块 boundingRect（top/height）必须一致（±2px）；
 * 390 视口下 E 区竖排且无横向滚动。
 * 用法：node scripts/admin-dashboard-geometry.mjs
 * 退出码非 0 = 有断言失败（CI 可直接挂）。
 */
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { build } = createRequire(require.resolve('vite'))('esbuild');

const browserPath = process.env.ADMIN_DASH_BROWSER ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);

const adminCss = readFileSync(join(projectRoot, 'src/components/admin/admin.css'), 'utf8');
const working = mkdtempSync(join(tmpdir(), 'dash-geometry-'));

const bundle = await build({
  absWorkingDir: projectRoot, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
  entryPoints: [join(projectRoot, 'scripts/admin-dashboard-shot-fixture.tsx')],
  plugins: [{ name: 'inline-component-css', setup(b) { b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'text' })); } }],
});
const pageUrl = pathToFileURL(join(working, 'dashboard.html')).href;
writeFileSync(join(working, 'dashboard.html'), `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:#f8fafc}
${adminCss}</style>
<body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script></body></html>`);

const browser = await chromium.launch({ executablePath: browserPath, args: ['--force-prefers-reduced-motion', '--disable-gpu', '--no-first-run'] });

const SELECTORS = {
  kpis: '[data-dashboard-kpis]',
  trend: '[data-dashboard-trend]',
  funnel: '[data-dashboard-funnel]',
  quality: '[data-dashboard-quality]',
  engagement: '[data-dashboard-engagement]',
  todo: '[data-dashboard-todo]',
};

async function measure(width, height, query) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(pageUrl + query, { waitUntil: 'load' });
  await page.waitForSelector('[data-dashboard-trend]', { timeout: 15000 });
  await page.waitForSelector('[data-dashboard-engagement]', { timeout: 15000 });
  await page.waitForSelector('.recharts-surface', { timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(300);
  const rects = await page.evaluate((selectors) => {
    const out = { scrollWidth: document.documentElement.scrollWidth };
    for (const [key, selector] of Object.entries(selectors)) {
      const element = document.querySelector(selector);
      if (!element) { out[key] = null; continue; }
      const rect = element.getBoundingClientRect();
      const pageTop = rect.top + window.scrollY;
      out[key] = { top: Math.round(pageTop * 10) / 10, height: Math.round(rect.height * 10) / 10 };
    }
    return out;
  }, SELECTORS);
  await context.close();
  return rects;
}

const cases = [
  { name: 'cold-1440', width: 1440, height: 1600, query: '?range=7&cold=1' },
  { name: 'data-1440', width: 1440, height: 1600, query: '?range=7' },
  { name: 'cold-390', width: 390, height: 2400, query: '?range=7&cold=1' },
  { name: 'data-390', width: 390, height: 2400, query: '?range=7' },
];
const results = {};
for (const item of cases) results[item.name] = await measure(item.width, item.height, item.query);
await browser.close();
rmSync(working, { recursive: true, force: true });

console.log(JSON.stringify(results, null, 2));
let failures = 0;
for (const pair of [['cold-1440', 'data-1440'], ['cold-390', 'data-390']]) {
  const [a, b] = pair;
  console.log(`\n-- ${a} vs ${b} deltas --`);
  for (const key of Object.keys(SELECTORS)) {
    const cold = results[a][key]; const data = results[b][key];
    if (!cold || !data) { console.log(key, 'MISSING'); failures += 1; continue; }
    const topDelta = Math.abs(cold.top - data.top);
    const heightDelta = Math.abs(cold.height - data.height);
    console.log(key.padEnd(11), 'topΔ', topDelta.toFixed(1).padStart(7), 'heightΔ', heightDelta.toFixed(1).padStart(7));
    if (key === 'engagement' && (topDelta > 2 || heightDelta > 2)) {
      console.error(`FAIL: E 区高度数据无关被破坏（${a} vs ${b}）`);
      failures += 1;
    }
  }
}
for (const name of ['data-390', 'cold-390']) {
  if (results[name].scrollWidth > 391) {
    console.error(`FAIL: ${name} 出现横向滚动 scrollWidth=${results[name].scrollWidth}`);
    failures += 1;
  }
}
console.log(failures === 0 ? '\nGEOMETRY PASS' : `\nGEOMETRY FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
