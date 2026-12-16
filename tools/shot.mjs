// Captura telas da página no Chromium headless (WebGL por software).
//   node tools/shot.mjs --url dist/index.html --out /tmp/x.png [--w 1280 --h 800] [--mobile]
//                       [--wait 1500] [--eval "código JS"] [--steps passos.json]
// passos.json: [{ "eval": "...", "click": "seletor", "wait": 800, "shot": "arquivo.png" }, ...]
// Sai com código 1 se a página lançar erro de JS.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright'); // instalado globalmente (NODE_PATH)

const arg = (n, f) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : f; };
const has = (n) => process.argv.includes('--' + n);
let url = arg('url', 'dist/index.html');
if (!/^(https?|file):/.test(url)) url = pathToFileURL(path.resolve(url)).href;
const mobile = has('mobile');
const w = Number(arg('w', mobile ? 390 : 1280)), h = Number(arg('h', mobile ? 844 : 800));
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const ctx = await browser.newContext({
  viewport: { width: w, height: h }, deviceScaleFactor: Number(arg('dpr', 1)),
  hasTouch: mobile, isMobile: mobile,
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (has('log')) console.log('[console]', m.text()); });
await page.goto(url);
await page.waitForFunction('window.__ready === true', null, { timeout: Number(arg('timeout', 60000)) }).catch(() => errors.push('window.__ready não ficou true'));
await page.waitForTimeout(Number(arg('wait', 1200)));
if (arg('eval')) console.log('eval →', JSON.stringify(await page.evaluate(arg('eval'))));
if (arg('steps')) {
  for (const s of JSON.parse(await readFile(arg('steps'), 'utf8'))) {
    if (s.eval) { const r = await page.evaluate(s.eval); if (r !== undefined) console.log('eval →', JSON.stringify(r)); }
    if (s.click) await page.click(s.click);
    if (s.hover) await page.hover(s.hover);
    if (s.mouse) { const [x, y] = s.mouse; await page.mouse.move(x, y); }
    if (s.drag) { const [x0, y0, x1, y1] = s.drag; await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 12 }); await page.mouse.up(); }
    await page.waitForTimeout(s.wait ?? 600);
    if (s.shot) { await page.screenshot({ path: s.shot }); console.log('shot', s.shot); }
  }
}
if (arg('out')) { await page.screenshot({ path: arg('out') }); console.log('shot', arg('out')); }
await browser.close();
if (errors.length) { console.error('ERROS:\n' + errors.join('\n')); process.exit(1); }
