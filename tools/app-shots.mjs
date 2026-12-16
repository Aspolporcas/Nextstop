// Percorre os fluxos principais do app e salva uma tela de cada (desktop e celular).
//   node tools/app-shots.mjs --out /caminho/pasta [--page dist/index.html] [--only desk|mob]
// Sai com código 1 se a página lançar erro de JS em qualquer passo.
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const arg = (n, f) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : f; };
const page = arg('page', 'dist/index.html');
const out = path.resolve(arg('out', 'shots'));
const only = arg('only');
mkdirSync(out, { recursive: true });

// Simula um toque/clique no ponto do mapa onde o lugar está.
const tap = (id, type = 'mouse') => `(() => {
  const c = document.getElementById('gl'), p = window.__world.project('${id}');
  const o = { clientX: p.x, clientY: p.y, pointerId: 7, bubbles: true, pointerType: '${type}' };
  c.dispatchEvent(new PointerEvent('pointerdown', o)); c.dispatchEvent(new PointerEvent('pointerup', o));
  return { selected: window.__app.state.selected, at: [Math.round(p.x), Math.round(p.y)], visible: p.visible };
})()`;
const hover = (id) => `(() => {
  const c = document.getElementById('gl'), p = window.__world.project('${id}');
  c.dispatchEvent(new PointerEvent('pointermove', { clientX: p.x, clientY: p.y, pointerId: 7, bubbles: true, pointerType: 'mouse' }));
  return window.__app.state.hover;
})()`;
const dragLook = (dx) => `(() => {
  const c = document.getElementById('gl'), r = c.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (t, px) => c.dispatchEvent(new PointerEvent(t, { clientX: px, clientY: y, pointerId: 9, bubbles: true, pointerType: 'mouse' }));
  ev('pointerdown', x); for (let i = 1; i <= 10; i++) ev('pointermove', x + ${dx} * i / 10); ev('pointerup', x + ${dx});
  return document.getElementById('v-deg').textContent;
})()`;

function steps(tag) {
  const f = (name) => path.join(out, `${tag}-${name}.png`);
  const touch = tag === 'mob' ? 'touch' : 'mouse';
  return [
    { wait: 1500, shot: f('01-abertura') },
    { click: '#cta', wait: 4200, shot: f('02-mapa') },
    ...(tag === 'desk' ? [{ eval: hover('L19'), wait: 1200, shot: f('03-previa') }] : []),
    { eval: tap('L24', touch), wait: 1400, shot: f('04-selecionado') },
    { eval: `document.querySelector('#levels button[data-level=camarote]').click()`, wait: 2800, shot: f('05-nivel-camarote') },
    { eval: `document.querySelector('#levels button[data-level=mezanino]').click()`, wait: 2800, shot: f('06-nivel-mezanino') },
    { eval: `(() => { document.querySelector('#levels button[data-level=""]').click(); window.__app.select(null); document.querySelector('#legend button[data-kind=mesa6]').click(); })()`, wait: 2800, shot: f('07-legenda-mesa6') },
    { eval: `(() => { document.querySelector('#legend button[data-kind=mesa6]').click(); })()`, wait: 300 },
    { click: '#open-list', wait: 900, shot: f('08-lista') },
    { eval: `(() => { const i = document.getElementById('list-search'); i.value = '55'; i.dispatchEvent(new Event('input')); document.querySelector('#list-body .row').click(); document.getElementById('close-list').click(); return window.__app.state.selected; })()`, wait: 1800, shot: f('09-da-lista') },
    { eval: `window.__app.select('L15')`, wait: 600 },
    { click: '#p-view', wait: 2200, shot: f('10-vista-L15') },
    { eval: dragLook(-220), wait: 1500, shot: f('11-vista-girada') },
    { click: '#v-next', wait: 1800, shot: f('12-vista-proximo') },
    { eval: `(() => { window.__app.select('S1'); window.__app.openViewer('S1'); })()`, wait: 1800, shot: f('13-vista-suite') },
    { eval: `(() => { window.__app.select('L34'); window.__app.openViewer('L34'); })()`, wait: 1800, shot: f('14-vista-fundo') },
    { click: '#v-close', wait: 1500, shot: f('15-volta-mapa') },
    { click: '.tabs button[data-tab=palco]', wait: 4200, shot: f('16-palco') },
    { click: '.tabs button[data-tab=bares]', wait: 4200, shot: f('17-bares') },
    { eval: `document.querySelector('#sc-cards .card').click()`, wait: 3600, shot: f('18-bar-proximo') },
    { click: '.tabs button[data-tab=lugares]', wait: 4000, shot: f('19-de-volta') },
    { eval: `JSON.stringify(window.__world.stats())` },
  ];
}

for (const [tag, flags] of [['desk', ['--w', '1280', '--h', '800']], ['mob', ['--mobile']]]) {
  if (only && only !== tag) continue;
  const file = path.join(out, `steps-${tag}.json`);
  writeFileSync(file, JSON.stringify(steps(tag)));
  const r = spawnSync('node', ['tools/shot.mjs', '--url', page, '--steps', file, '--wait', '2500', ...flags], { stdio: 'inherit' });
  if (r.status) process.exitCode = 1;
}
