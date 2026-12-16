// Tira o conjunto padrão de telas de uma página de demo do mundo 3D.
//   node tools/world-shots.mjs --page dist/world-a.html --out /caminho/pasta
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const arg = (n, f) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : f; };
const page = arg('page'), out = path.resolve(arg('out'));
mkdirSync(out, { recursive: true });
const fly = (shot) => `window.__world.flyTo('${shot}', { immediate: true }).then(() => undefined)`;
// Teto retrátil: só existe em mundos que implementam setRoof (as telas saem iguais nos que não têm).
const roof = (open) => `(window.__world.setRoof ? window.__world.setRoof(${open}, { immediate: true }) : Promise.resolve())`;
const views = [
  ['hero-roof-closed', `${roof(0)}.then(() => ${fly('hero')})`], ['hero-roof-half', `${roof(0.5)}.then(() => undefined)`],
  // daqui em diante, tudo com o teto aberto (estado que o site usa depois da abertura)
  ['hero', `${roof(1)}.then(() => ${fly('hero')})`], ['map', fly('map')],
  ['map-hover', `(()=>{window.__world.setHover('L24');window.__world.setSelected('M55')})()`],
  ['map-filter', `(()=>{window.__world.setHover(null);window.__world.setSelected(null);window.__world.setFilter(new Set(window.__venue.places.filter(p=>p.level==='pista'&&p.kind==='mesa4').map(p=>p.id)))})()`],
  ['level-mezanino', `(()=>{window.__world.setFilter(null);return ${fly('level:mezanino')}})()`],
  ['level-camarote', fly('level:camarote')], ['stage', fly('stage')], ['bars', fly('bars')],
  ['bar-central', fly('bar:bar-central')], ['bar-topo', fly('bar:bar-topo')], ['bar-fundo', fly('bar:bar-fundo')],
  ['seat-L15', fly('seat:L15')], ['seat-L19', fly('seat:L19')], ['seat-M55', fly('seat:M55')], ['seat-L6', fly('seat:L6')],
  ['seat-S1', fly('seat:S1')], ['seat-L12', fly('seat:L12')], ['seat-L34', fly('seat:L34')], ['seat-M83', fly('seat:M83')],
  ['seat-L34-look', `window.__world.setLook(110, 5)`], ['seat-L34-back', `window.__world.setLook(180, -5)`],
  ['seat-M55-up', `${fly('seat:M55')}.then(() => window.__world.setLook(0, 35))`],
  ['stage-roof-closed', `${roof(0)}.then(() => ${fly('stage')})`],
];
for (const [tag, flags] of [['desk', ['--w', '1280', '--h', '800']], ['mob', ['--mobile']]]) {
  const steps = (tag === 'desk' ? views : views.filter(([n]) => ['hero-roof-closed', 'hero', 'map', 'level-camarote', 'stage', 'seat-L19', 'seat-M83'].includes(n)))
    .map(([name, ev]) => ({ eval: ev, wait: 1400, shot: path.join(out, `${tag}-${name}.png`) }));
  steps.push({ eval: `JSON.stringify(window.__world.stats())` });
  const f = path.join(out, `steps-${tag}.json`); writeFileSync(f, JSON.stringify(steps));
  const r = spawnSync('node', ['tools/shot.mjs', '--url', page, '--steps', f, '--wait', '2500', ...flags], { stdio: 'inherit' });
  if (r.status) process.exitCode = 1;
}
