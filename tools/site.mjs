// Gera o pacote para publicar em qualquer site (e funcionar sem internet depois da primeira visita):
//   node build.mjs && node tools/site.mjs [--url https://endereco-do-site/pasta/]
// Saída: dist/site/ (index.html, sw.js, manifest.webmanifest, icones/, previa.jpg, LEIA-ME.txt) e dist/vila-jk-site.zip.
// --url: endereço final onde a pasta vai ficar; com ele a prévia do link (WhatsApp etc.) ganha a imagem em endereço
// completo, que é o que o WhatsApp exige. Sem ele a imagem fica relativa (o resto funciona igual).
import { readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'dist/site'), ZIP = path.join(ROOT, 'dist/vila-jk-site.zip');
const i = process.argv.indexOf('--url');
let url = i > -1 ? process.argv[i + 1] : '';
if (url && !url.endsWith('/')) url += '/';
// sem --url, usa o endereço do site já publicado pelo tools/publicar.mjs (se houver)
if (!url) {
  try { url = `https://${JSON.parse(await readFile(path.join(ROOT, 'tools/netlify-site.json'), 'utf8')).nome}.netlify.app/`; }
  catch { console.warn('aviso: sem --url a prévia do WhatsApp fica sem imagem (publique com node tools/publicar.mjs)'); }
}

const NAME = 'Vila JK · Mapa imersivo', SHORT = 'Vila JK', BG = '#05060a';

let html = await readFile(path.join(ROOT, 'dist/index.html'), 'utf8');
html = html.replace(/<meta name="claude:search"[^>]*>\n?/, '');
// prévia do link: imagem relativa ou, com --url, em endereço completo (+ og:url)
html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${url}previa.jpg">`);
if (url) html = html.replace('<meta property="og:type"', `<meta property="og:url" content="${url}">\n<meta property="og:type"`);
// instalável e offline: manifesto, ícones e o service worker (só no site publicado — o arquivo avulso já roda offline)
html = html.replace('</head>', [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="icones/icone-180.png">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  `<meta name="apple-mobile-web-app-title" content="${SHORT}">`,
  '</head>'].join('\n'));
html = html.replace('</body>', `<script>
// Offline: na primeira visita o navegador guarda a página no aparelho; depois ela abre e funciona sem internet.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.top === window) {
  addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
// O plano grátis do Netlify põe um selo fixo no canto de baixo: os botões de baixo sobem para não ficar sob ele.
(function () {
  var root = document.documentElement;
  function ajusta() {
    if (document.getElementById('nl-badge-frame')) root.style.setProperty('--badge', '60px');
    else root.style.removeProperty('--badge');
  }
  new MutationObserver(ajusta).observe(document.body, { childList: true });
  ajusta();
})();
</script>
</body>`);

await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, 'icones'), { recursive: true });
await writeFile(path.join(OUT, 'index.html'), html);
await copyFile(path.join(ROOT, 'docs/preview.jpg'), path.join(OUT, 'previa.jpg'));

// ícones (monograma VJK branco sobre o fundo escuro), desenhados no navegador sem cabeça
const logo = JSON.parse(await readFile(path.join(ROOT, 'src/brand/logo.json'), 'utf8')).monogram;
const svg = (size, pad) => {
  const w = logo.w, h = logo.h, s = (size * (1 - 2 * pad)) / Math.max(w, h), x = (size - w * s) / 2, y = (size - h * s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}" fill="${BG}"/>` +
    `<path transform="translate(${x} ${y}) scale(${s})" fill="#fff" fill-rule="evenodd" d="${logo.d}"/></svg>`;
};
const icons = [['icone-192.png', 192, 0.2], ['icone-512.png', 512, 0.2], ['icone-maskable-512.png', 512, 0.28], ['icone-180.png', 180, 0.18]];
const { chromium } = createRequire(path.join(ROOT, 'tools/'))('playwright');
const browser = await chromium.launch();
for (const [file, size, pad] of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:${BG}">${svg(size, pad)}</body></html>`);
  await page.screenshot({ path: path.join(OUT, 'icones', file), omitBackground: false });
  await page.close();
}
await browser.close();

await writeFile(path.join(OUT, 'manifest.webmanifest'), JSON.stringify({
  name: NAME, short_name: SHORT, lang: 'pt-BR',
  description: 'Escolha sua mesa ou lounge e veja a vista do palco de cada lugar, em 3D.',
  start_url: './', scope: './', display: 'standalone', orientation: 'any',
  background_color: BG, theme_color: BG,
  icons: [
    { src: 'icones/icone-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icones/icone-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icones/icone-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2));

// service worker: guarda tudo na instalação; a página vem da rede quando há internet (pega a versão nova) e do
// aparelho quando não há (ou quando a rede demora mais de 4 s). A versão do cache muda junto com a página.
const FILES = ['./', './manifest.webmanifest', './previa.jpg', ...icons.map(([f]) => './icones/' + f)];
const SW_REV = 2; // suba quando mudar a lógica do service worker abaixo (troca o cache de quem já abriu)
const ver = createHash('sha1').update(html).update(String(SW_REV)).digest('hex').slice(0, 10);
await writeFile(path.join(OUT, 'sw.js'), `// Vila JK · Mapa imersivo — funcionamento offline (gerado por tools/site.mjs)
const CACHE = 'vilajk-${ver}';
const FILES = ${JSON.stringify(FILES)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('vilajk-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    const rede = fetch(r).then((res) => {
      if (res.ok && !res.redirected) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put('./', copia)); }
      return res;
    });
    const espera = new Promise((_, falha) => setTimeout(() => falha(new Error('lento')), 4000));
    e.respondWith(Promise.race([rede, espera])
      .catch(() => caches.match('./').then((m) => m || rede)));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then((m) => m || fetch(r)));
});
`);

// Netlify / Cloudflare Pages leem este arquivo: a página e o service worker sempre conferem a versão nova.
await writeFile(path.join(OUT, '_headers'), `/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/sw.js
  Cache-Control: no-cache
/manifest.webmanifest
  Content-Type: application/manifest+json
`);

await writeFile(path.join(OUT, 'LEIA-ME.txt'), `VILA JK · MAPA IMERSIVO — como publicar

1) Suba TODOS os arquivos desta pasta para uma pasta do site (do jeito que estão: index.html, sw.js,
   manifest.webmanifest, previa.jpg e a pasta icones). Qualquer hospedagem de site serve (Hostinger, Locaweb,
   HostGator, Netlify, Vercel, Cloudflare Pages...). O site precisa estar em https (cadeado).
   Exemplo: se a pasta ficar em https://seusite.com.br/mapa/ , esse é o link para compartilhar.

2) Compartilhe o link (WhatsApp, Instagram, e-mail). Quem abrir vê o mapa 3D no celular ou no computador.

3) Sem internet: depois de abrir o link uma vez com internet, a página fica guardada no aparelho e abre e funciona
   sem internet (mapa, vistas 360°, teto, modo dia/noite).
   Para ficar com um ícone na tela do celular:
   - iPhone (Safari): botão Compartilhar → "Adicionar à Tela de Início".
   - Android (Chrome): menu ⋮ → "Instalar app" ou "Adicionar à tela inicial".

4) Prévia com imagem no WhatsApp: o WhatsApp só mostra a imagem se ela tiver o endereço completo. Este pacote
   já sai com o endereço ${url || '(nenhum — gere de novo com --url https://endereco-do-site/)'}; se for publicar em
   outro endereço, gere de novo com: node tools/site.mjs --url https://endereco-do-site/

Observação: abrir o index.html direto do computador (dois cliques) também funciona sem internet.
`);

await rm(ZIP, { force: true });
execFileSync('zip', ['-r', '-q', '-X', ZIP, '.'], { cwd: OUT });
console.log(`dist/site/ e dist/vila-jk-site.zip prontos (cache ${ver}${url ? ', url ' + url : ''})`);
