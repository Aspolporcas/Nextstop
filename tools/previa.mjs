// Gera docs/preview.jpg (1200x630), a foto da prévia do link no WhatsApp: a tela inicial do mapa.
//   node build.mjs && node tools/previa.mjs
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { chromium } = createRequire(path.join(ROOT, 'tools/'))('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto('file://' + path.join(ROOT, 'docs/index.html'));
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
await page.waitForTimeout(12000); // a câmera termina de chegar na tela inicial e as luzes acendem
await page.screenshot({ path: path.join(ROOT, 'docs/preview.jpg'), type: 'jpeg', quality: 86 });
await browser.close();
console.log('docs/preview.jpg pronto');
