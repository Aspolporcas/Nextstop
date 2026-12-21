// Ponto de entrada: monta o mundo 3D (ou o mapa 2D de reserva) e liga a interface.
import house from './data/venue.json';
import mapasData from './data/mapas.json';
import agendaData from './data/agenda.json';
import { createWorld } from './world/index.js';
import { createFlatWorld } from './world-flat.js';
import { createApp } from './app/app.js';
import { createMaps } from './app/mapas.js';
import { createAgenda } from './app/agenda.js';

function toast(text, ms = 6000) {
  const node = document.getElementById('toast');
  node.textContent = text;
  node.classList.add('on');
  setTimeout(() => node.classList.remove('on'), ms);
}

async function boot() {
  // mapa pedido no link (#mapa=show-3) ou na troca pelo seletor; a casa é a mesma, muda a distribuição dos lugares
  const maps = createMaps(house, mapasData);
  const agenda = createAgenda(agendaData, { maps: maps.summary.map((m) => m.id), defaultMap: maps.defaultId });
  const pick = maps.requested();
  // noite do link (#noite=2027-01-08): vale o mapa dela, mesmo com outro #mapa=; noite que não existe ou já passou é ignorada
  const night = pick.night ? agenda.current(pick.night) : null;
  const venue = maps.compose(night ? night.map : pick.id);
  if (pick.enter) document.getElementById('loader-text').textContent = `Montando o ${venue.meta.map}…`;
  const canvas = document.getElementById('gl');
  const force2d = new URLSearchParams(location.search).has('2d');
  let world, flat = false;
  try {
    if (force2d) throw new Error('2D pedido pela URL');
    world = await createWorld({ canvas, venue });
  } catch (err) {
    console.warn('3D indisponível, usando o mapa 2D:', err);
    // Um canvas que já tentou WebGL não aceita contexto 2D: troca por um novo.
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    world = createFlatWorld({ canvas: fresh, venue });
    flat = true;
  }
  const app = createApp({
    world, venue, flat, agenda, night: night ? night.date : null, row: night ? pick.row : null,
    maps: { ...maps, current: venue.meta.mapId, enter: pick.enter },
  });
  app.start();
  window.__world = world;
  window.__app = app;
  window.__ready = true;
  if (flat && !force2d) toast('Seu navegador não abriu o 3D. Mostrando o mapa em 2D.');
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('loader-text').textContent = 'Não foi possível abrir o mapa neste navegador.';
  window.__ready = true;
});
