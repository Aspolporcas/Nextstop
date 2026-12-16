// Arnês de demonstração compartilhado: monta o mundo, liga teclas de atalho e expõe window.__world.
// Teclas: 1 hero · 2 map · 3 stage · 4 bars · p/c/m níveis · s próximo assento · t abre/fecha o teto · clique = selecionar · arrastar = olhar (no assento) / mover (no mapa)
export async function mountDemo(createWorld, venue) {
  const canvas = document.getElementById('gl');
  const hud = document.getElementById('hud');
  try {
    const world = await createWorld({ canvas, venue });
    window.__world = world;
    window.__venue = venue;
    const fit = () => world.resize(innerWidth, innerHeight);
    addEventListener('resize', fit); fit();
    world.start();
    let seatIdx = 0, look = { yaw: 0, pitch: 0 }, mode = 'hero', drag = null;
    const go = async (shot, opts) => { mode = shot.split(':')[0]; look = { yaw: 0, pitch: 0 }; await world.flyTo(shot, opts); };
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === '1') go('hero'); if (k === '2') go('map'); if (k === '3') go('stage'); if (k === '4') go('bars');
      if (k === 'p') go('level:pista'); if (k === 'c') go('level:camarote'); if (k === 'm') go('level:mezanino');
      if (k === 's') { go('seat:' + venue.places[seatIdx % venue.places.length].id); seatIdx += 7; }
      if (k === 't' && world.setRoof) world.setRoof(world.roof().target < 0.5);
    });
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) { if (mode === 'map' || mode === 'level') world.setHover(world.pick(e.clientX, e.clientY)); return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
      if (mode === 'seat') { look.yaw -= dx * 0.25; look.pitch = Math.max(-35, Math.min(35, look.pitch + dy * 0.2)); world.setLook(look.yaw, look.pitch); }
      else if (mode === 'map' || mode === 'level') world.mapPan(dx, dy);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (drag && !drag.moved && (mode === 'map' || mode === 'level')) world.setSelected(world.pick(e.clientX, e.clientY));
      drag = null;
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (mode === 'map' || mode === 'level') world.mapZoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY); }, { passive: false });
    world.onFrame(() => { const s = world.stats(); hud.textContent = `${mode}  ${s.fps.toFixed(0)} fps  ${s.drawCalls} draws  ${(s.triangles / 1000).toFixed(0)}k tris`; });
    window.__ready = true;
  } catch (err) {
    hud.textContent = 'ERRO: ' + (err && err.stack || err);
    console.error(err);
    window.__ready = true;
  }
}
