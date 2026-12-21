// Gera dist/index.html: um único arquivo com JS, CSS, dados e fonte embutidos.
//   node build.mjs                 build de produção
//   node build.mjs --serve         build + servidor local com rebuild automático (porta 5173)
//   node build.mjs --entry src/x.js --html src/x.html --out dist/x.html   (páginas avulsas)
import { build, context, transform } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const serve = process.argv.includes('--serve');
const entry = arg('entry', 'src/main.js');
const htmlPath = arg('html', 'src/index.html');
const cssPath = arg('css', 'src/styles.css');
const outPath = arg('out', 'dist/index.html');
const port = Number(arg('port', 5173));

const options = {
  entryPoints: [entry],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !serve,
  write: false,
  legalComments: 'none',
  loader: { '.json': 'json', '.glsl': 'text', '.jpg': 'dataurl' },
  logLevel: 'warning',
};

async function assemble(js) {
  const [html, css, font, logos] = await Promise.all([
    readFile(htmlPath, 'utf8'),
    // CSS minificado no build de produção, como o JS (no --serve fica legível)
    readFile(cssPath, 'utf8').catch(() => '').then(async (c) => (serve || !c ? c : (await transform(c, { loader: 'css', minify: true })).code)),
    readFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
    readFile('src/brand/logo.json', 'utf8').then(JSON.parse).catch(() => ({})),
  ]);
  // <!--LOGO:wordmark--> e <!--LOGO:monogram--> viram <svg> embutido (aparecem antes do JS rodar).
  const logoSvg = (name) => {
    const l = logos[name];
    if (!l) return '';
    return `<svg class="logo logo-${name}" viewBox="0 0 ${l.w} ${l.h}" aria-hidden="true" focusable="false">` +
      `<path fill="currentColor" fill-rule="evenodd" d="${l.d}"/></svg>`;
  };
  const icon = logos.monogram
    ? `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-28 -80 ${logos.monogram.w + 56} 260">` +
      `<rect x="-28" y="-80" width="${logos.monogram.w + 56}" height="260" rx="48" fill="#05060a"/>` +
      `<path fill="#fff" fill-rule="evenodd" d="${logos.monogram.d}"/></svg>`)}">`
    : '';
  const fontFace = `@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:swap;` +
    `src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2");}`;
  const out = html
    .replace('<!--ICON-->', () => icon)
    .replace(/<!--LOGO:(\w+)-->/g, (_, name) => logoSvg(name))
    .replace('<!--STYLE-->', () => `<style>${fontFace}\n${css}</style>`)
    .replace('<!--SCRIPT-->', () => `<script>${js.replace(/<\/script/g, '<\\/script')}</script>`);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, out);
  // build principal: também gera docs/index.html (GitHub Pages / uso externo), sem a etiqueta de busca do artefato
  if (outPath === 'dist/index.html') {
    await mkdir('docs', { recursive: true });
    await writeFile('docs/index.html', out.replace(/<meta name="claude:search"[^>]*>\n?/, ''));
  }
  return out.length;
}

if (!serve) {
  const result = await build(options);
  const size = await assemble(result.outputFiles[0].text);
  console.log(`${outPath}  ${(size / 1024).toFixed(0)} kB`);
} else {
  const ctx = await context({
    ...options,
    plugins: [{
      name: 'assemble',
      setup(b) {
        b.onEnd(async (r) => {
          if (r.errors.length || !r.outputFiles) return;
          const size = await assemble(r.outputFiles[0].text);
          console.log(`[${new Date().toLocaleTimeString()}] ${outPath}  ${(size / 1024).toFixed(0)} kB`);
        });
      },
    }],
  });
  await ctx.watch();
  createServer(async (req, res) => {
    try {
      const body = await readFile(outPath);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    } catch { res.writeHead(503); res.end('build em andamento'); }
  }).listen(port, () => console.log(`http://localhost:${port}`));
}
