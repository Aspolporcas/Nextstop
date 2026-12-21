// Gera o pacote para publicar em qualquer site (e funcionar sem internet depois da primeira visita):
//   node build.mjs && node tools/site.mjs [--url https://endereco-do-site/pasta/]
// Saída: dist/site/ (index.html, sw.js, manifest.webmanifest, icones/, previa.jpg, .htaccess, _headers, LEIA-ME.txt),
// que é o que vai para o site de teste, e dist/vila-jk-site.zip, o pacote para a equipe do site: LEIA-ME.txt na raiz e
// os arquivos do site na pasta mapa/.
// --url: endereço final onde a pasta vai ficar; o pacote já sai com a prévia do link (WhatsApp etc.) apontando para lá.
// Sem ele (ou com o endereço do site de teste, como faz o tools/publicar.mjs) a imagem da prévia vem do site de teste e
// o LEIA-ME explica onde trocar o endereço.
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
// endereço do site de teste, publicado pelo tools/publicar.mjs (que passa esse mesmo endereço em --url)
let TESTE = '';
try { TESTE = `https://${JSON.parse(await readFile(path.join(ROOT, 'tools/netlify-site.json'), 'utf8')).nome}.netlify.app/`; }
catch { if (!url) console.warn('aviso: sem --url a prévia do WhatsApp fica sem imagem (publique com node tools/publicar.mjs)'); }
// endereço final da pasta no site da casa: só quando dado em --url (e não é o de teste). Com ele o pacote já sai pronto
// (prévia e og:url apontando para lá); sem ele a prévia usa a imagem do site de teste e o pacote não declara og:url.
const FINAL = url && url !== TESTE ? url : '';
if (!url) url = TESTE;

const NAME = 'Vila JK · Mapa imersivo', SHORT = 'Vila JK', BG = '#05060a';
// noite de exemplo para os links do LEIA-ME: a primeira com show na agenda (sem agenda, os links de noite não entram)
let NOITE = '';
try { const ag = JSON.parse(await readFile(path.join(ROOT, 'src/data/agenda.json'), 'utf8')); NOITE = (ag.noites.find((n) => n.show) || ag.noites[0])?.data || ''; }
catch { /* sem agenda */ }
const DM = NOITE ? `${Number(NOITE.slice(8))}/${Number(NOITE.slice(5, 7))}` : '';

let html = await readFile(path.join(ROOT, 'dist/index.html'), 'utf8');
html = html.replace(/<meta name="claude:search"[^>]*>\n?/, '');
html = html.replace(/<!-- prévia do link[^]*?-->/,
  '<!-- prévia do link: troque o endereço das linhas og:image (e og:url, se houver) abaixo pelo endereço final da pasta (veja o LEIA-ME) -->');
// prévia do link: imagem em endereço completo (o WhatsApp exige) e og:url (o pacote da equipe só leva og:url com FINAL)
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
// Dentro de uma página do site (iframe): a roda do mouse rola a página; Ctrl + roda (ou pinça no touchpad) dá zoom no mapa.
if (window.top !== window) addEventListener('wheel', function (e) { if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); }, { capture: true });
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
  description: 'Veja a agenda e os valores da Vila JK e escolha sua mesa ou lounge no mapa 3D.',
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
// Apache (Hostinger, Locaweb, HostGator, cPanel...): o mesmo que o _headers acima
await writeFile(path.join(OUT, '.htaccess'), `# Vila JK · Mapa imersivo: a página e o service worker sempre conferem a versão nova
AddType application/manifest+json .webmanifest
<IfModule mod_headers.c>
  <FilesMatch "^(index\\.html|sw\\.js|manifest\\.webmanifest)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>
`);

// LEIA-ME da equipe do site. Gravado com BOM e CRLF para abrir certo no Bloco de Notas e em servidores sem charset.
const PAG = FINAL || 'https://SEU-SITE/mapa/';
const pacoteHtml = FINAL ? html : html.replace(/<meta property="og:url"[^>]*>\n?/, '');
const vezes = url ? pacoteHtml.split(url).length - 1 : 0;
const passo2 = FINAL ? `2) PRÉVIA DO LINK (WhatsApp, Instagram, Facebook)
   Já está pronta para ${FINAL}
   Se a pasta for para outro endereço, abra mapa/index.html num editor de texto (Bloco de Notas, VS Code),
   procure  ${FINAL}  (aparece ${vezes} ${vezes === 1 ? 'vez' : 'vezes'}) e troque pelo endereço novo, com a barra no
   fim. Salve e suba de novo.` : `2) PRÉVIA DO LINK (WhatsApp, Instagram, Facebook)
   O WhatsApp só mostra a imagem da prévia se ela tiver o endereço completo.
   Abra mapa/index.html num editor de texto (Bloco de Notas, VS Code), procure
      ${url}
   (aparece ${vezes} ${vezes === 1 ? 'vez' : 'vezes'}) e troque pelo endereço final da pasta, com a barra no fim
   (ex.: https://www.seusite.com.br/mapa/). Salve e suba de novo.
   Sem essa troca o mapa funciona igual, mas a imagem da prévia vem da versão de teste e some se ela
   sair do ar.`;
const LEIA = `VILA JK · MAPA IMERSIVO — pacote para o site

O que é: o mapa 3D da casa (agenda do mês com os valores de cada noite, lugares dos 4 mapas, vista 360°
de cada local, teto, modo dia/noite).
É um site estático: não precisa de banco de dados, PHP, WordPress nem instalação. O mapa inteiro está
no index.html (~1 MB); os outros arquivos servem para ele abrir sem internet e virar "app" no celular.
${TESTE ? `Versão de teste no ar: ${TESTE}\n` : ''}
1) PUBLICAR
   Suba a pasta "mapa" deste pacote, do jeito que está, para a raiz do site (por FTP ou pelo gerenciador
   de arquivos da hospedagem). O endereço fica assim: ${PAG}
   - Use https (cadeado): sem ele o mapa abre, mas não funciona sem internet nem vira app.
   - Junto vão dois arquivos de configuração:
     .htaccess  para hospedagens Apache (Hostinger, Locaweb, HostGator, cPanel). Ele fica oculto no Mac
                (Cmd+Shift+. mostra) e em alguns programas de FTP: ative "mostrar arquivos ocultos" e
                confira que ele subiu.
     _headers   só vale se a pasta for publicada sozinha, como site próprio, no Netlify ou Cloudflare
                Pages. Dentro de outro site ele é ignorado e pode ficar.
   - Pode trocar o nome da pasta "mapa" (ex.: "lugares"); o endereço muda junto.
   - Site no Wix, Squarespace ou WordPress.com sem SFTP: esses não deixam subir uma pasta. Publique-a em
     outro endereço (peça a quem enviou este pacote) e use esse endereço nos passos 3 e 4.

${passo2}

3) DENTRO DE UMA PÁGINA DO SITE (opcional)
   Para mostrar o mapa dentro de uma página que já existe (WordPress, Elementor...), cole num bloco de
   HTML o trecho abaixo. No computador aparece o mapa na página; no celular (tela até 767 px) aparece
   o botão "Ver mapa 3D", que abre o mapa em tela cheia (dentro da página o dedo mexeria o mapa em vez
   de rolar a página).

<style>.vjk-mapa-botao{display:none}
@media (max-width:767px){.vjk-mapa-iframe{display:none}.vjk-mapa-botao{display:inline-block}}</style>
<iframe class="vjk-mapa-iframe" src="${PAG}" title="Mapa da Vila JK"
  style="width:100%;height:85vh;border:0" loading="lazy"></iframe>
<a class="vjk-mapa-botao" href="${PAG}" style="padding:14px 26px;border-radius:999px;
  background:#05060a;color:#fff;font-weight:600;text-decoration:none">Ver mapa 3D</a>

   No computador, dentro da página, a roda do mouse rola a página; para aproximar o mapa use
   Ctrl + roda ou duplo clique.

4) LINKS DIRETOS
   O jeito mais fácil: abra o mapa, escolha a noite, o mapa e o lugar e copie o endereço da barra do
   navegador.
   ${PAG}#mapa=standard-2   abre no Mapa Standard 2 (também standard-3 e show-3)
   ${PAG}#lugar=L24         abre com o Lounge 24 escolhido (M55 = Mesa 55, S1 = Suíte,
                                         F32 = Sofá 32)
   ${PAG}#lugar=L24&vista   abre direto a vista 360° do Lounge 24
   ${PAG}#mapa=show-3&lugar=M101   os dois juntos
${NOITE ? `   ${PAG}#noite=${NOITE}   abre a agenda com os valores de ${DM} (para o WhatsApp)
   ${PAG}#noite=${NOITE}&entrar   abre o mapa dessa noite, com o valor de cada lugar
   ${PAG}#noite=${NOITE}&lugar=L24   o mapa da noite com o Lounge 24 escolhido e o valor dele
` : ''}   Os lugares mudam de um mapa para outro (a Mesa 101 só existe no Show 3; sofás só no Standard 2 e
   no Show 3). Sem #mapa= vale o Standard 1; um lugar que não existe no mapa abre a tela inicial.${NOITE ? `
   Com #noite= vale o mapa daquela noite. Uma noite que já passou (ou que não está na agenda) é
   ignorada, e o link abre sem ela.` : ''}

5) ATUALIZAÇÕES
   Quando chegar uma versão nova, substitua os arquivos da pasta${FINAL ? '' : ' e refaça o passo 2'}. Quem já abriu
   recebe a versão nova na próxima visita com internet.

6) SEM INTERNET
   Depois de abrir o link uma vez com internet, a página fica guardada no aparelho e abre sem internet.
   Para ficar com um ícone na tela do celular:
   - iPhone (Safari): Compartilhar → "Adicionar à Tela de Início".
   - Android (Chrome): menu ⋮ → "Instalar app" ou "Adicionar à tela inicial".
   Abrir o index.html direto no computador (dois cliques) também funciona.
`;
await writeFile(path.join(OUT, 'LEIA-ME.txt'), '\uFEFF' + LEIA.replace(/\n/g, '\r\n'));

// pacote: LEIA-ME.txt na raiz e o site (com os ocultos .htaccess e _headers) na pasta mapa/
const PKG = path.join(ROOT, 'dist/pacote');
await rm(PKG, { recursive: true, force: true });
await mkdir(PKG, { recursive: true });
execFileSync('cp', ['-a', OUT, path.join(PKG, 'mapa')]);
await rm(path.join(PKG, 'mapa', 'LEIA-ME.txt'));
await writeFile(path.join(PKG, 'mapa', 'index.html'), pacoteHtml);
await copyFile(path.join(OUT, 'LEIA-ME.txt'), path.join(PKG, 'LEIA-ME.txt'));
await rm(ZIP, { force: true });
execFileSync('zip', ['-r', '-q', '-X', ZIP, 'LEIA-ME.txt', 'mapa'], { cwd: PKG });
await rm(PKG, { recursive: true, force: true });
console.log(`dist/site/ e dist/vila-jk-site.zip prontos (cache ${ver}${url ? ', url ' + url : ''}${FINAL ? ', pacote para ' + FINAL : ', pacote genérico'})`);
