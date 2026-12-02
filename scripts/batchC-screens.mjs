/**
 * 批次 C 截图证据脚本（非测试）：构建离线 fixture 页面并用本地 Chrome
 * headless 截图到仓库根目录 `.tmp-batchA-*.png`。无真实网络请求。
 *
 * 用法：node scripts/batchC-screens.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]+$/, '');
const browser = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!browser) throw new Error('未找到本地 Chrome/Edge，无法截图');

const SCREENS = [
  { id: 'metrics', file: '.tmp-batchC-announcement-metrics.png', query: '?screen=metrics' },
  { id: 'review', file: '.tmp-batchC-review-batch.png', query: '?screen=review&preset=review-queue' },
  { id: 'reject-dialog', file: '.tmp-batchC-review-reject-dialog.png', query: '?screen=reject-dialog&preset=review-queue' },
];

const working = mkdtempSync(join(tmpdir(), 'batchC-screens-'));
try {
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('vite'))('esbuild');
  const tailwind = createRequire(require.resolve('@tailwindcss/vite'));
  const { compile } = tailwind('@tailwindcss/node');
  const { Scanner } = tailwind('@tailwindcss/oxide');
  const componentStyles = new Map();
  const bundle = await build({
    absWorkingDir: projectRoot, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    stdin: { contents: `import './scripts/batchC-screens/fixture.tsx';`, resolveDir: projectRoot, loader: 'tsx' },
    plugins: [{
      name: 'offline-batch-c', setup(builder) {
        builder.onResolve({ filter: /context\/AuthContext$/ }, () => ({ path: 'auth', namespace: 'offline-batch-c' }));
        builder.onLoad({ filter: /.*/, namespace: 'offline-batch-c' }, () => ({
          contents: readFileSync(new URL('./batchC-screens/auth-mock.ts', import.meta.url), 'utf8'),
          loader: 'ts',
        }));
        builder.onLoad({ filter: /\.css$/ }, (args) => {
          componentStyles.set(args.path, readFileSync(args.path, 'utf8'));
          return { contents: '', loader: 'text' };
        });
      },
    }],
  });
  const compiler = await compile('@import "tailwindcss";', { base: projectRoot, onDependency: () => {} });
  const scanner = new Scanner({ sources: [{ base: projectRoot, pattern: 'src/components/admin/**/*.{tsx,ts}', negated: false }] });
  const css = compiler.build(scanner.scan()) + '\n' + Array.from(componentStyles.values()).join('\n');
  const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const page = join(working, 'batcha.html');
  writeFileSync(page, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none';">
    <style>body{margin:0}*{box-sizing:border-box}${css}</style><body><div id="root"></div><script>${script}</script></body></html>`);

  for (const screen of SCREENS) {
    const harness = join(working, `harness-${screen.id}.html`);
    writeFileSync(harness, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body style="margin:0;overflow:hidden"><iframe title="后台批次A截图" style="display:block;width:1280px;height:1000px;border:0" src="${pathToFileURL(page).href}${screen.query}"></iframe></body></html>`);
    execFileSync(browser, [
      '--headless=new', '--force-prefers-reduced-motion', '--allow-file-access-from-files', '--disable-gpu',
      '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-extensions',
      '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-breakpad',
      '--disable-features=NetworkPrediction,OptimizationHints,MediaRouter,AutofillServerCommunication',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>',
      `--user-data-dir=${join(working, `profile-${screen.id}`)}`, '--window-size=1280,1000', '--virtual-time-budget=15000',
      `--screenshot=${resolve(projectRoot, screen.file)}`,
      pathToFileURL(harness).href,
    ], { encoding: 'utf8', timeout: 60000, maxBuffer: 5 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    console.log('截图完成：', resolve(projectRoot, screen.file));
  }
} finally {
  if (dirname(resolve(working)) !== resolve(tmpdir()) || !basename(working).startsWith('batchC-screens-')) {
    throw new Error('Unexpected temporary path');
  }
  rmSync(working, { recursive: true, force: true });
}
