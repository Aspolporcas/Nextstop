// Mapa 2D de reserva (Canvas 2D), usado quando o navegador não abre WebGL.
// Implementa a mesma API do mundo 3D (src/world/index.js) no que faz sentido em 2D.
const TAU = Math.PI * 2;

export function createFlatWorld({ canvas, venue }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  const byId = new Map(venue.places.map((p) => [p.id, p]));
  const anchors = new Map(venue.places.map((p) => [p.id, [p.x, p.z]]));
  venue.bars.forEach((b) => anchors.set(b.id, [b.x, b.z]));
  anchors.set('stage', venue.stage.focus);

  const xs = venue.outline.map((p) => p[0]), zs = venue.outline.map((p) => p[1]);
  const bounds = { x0: Math.min(...xs) - 3, x1: Math.max(...xs) + 1, z0: Math.min(...zs) - 1, z1: Math.max(...zs) + 3 };
  const levelBounds = {};
  for (const lv of venue.levels) {
    const ps = venue.places.filter((p) => p.level === lv.id);
    levelBounds[lv.id] = {
      x0: Math.min(...ps.map((p) => p.x)) - 4, x1: Math.max(...ps.map((p) => p.x)) + 4,
      z0: Math.min(...ps.map((p) => p.z)) - 4, z1: Math.max(...ps.map((p) => p.z)) + 4,
    };
  }

  let W = 300, H = 150, dpr = 1;
  let shot = 'map', running = false, raf = 0, last = 0;
  let hover = null, selected = null, filter = null;
  const view = { cx: 0, cz: 0, s: 8 };         // centro (m) e px por metro
  let base = { ...view }, anim = null;
  const frameFns = new Set();
  let fps = 60;

  function fitTo(b) {
    const top = 104, bottom = H > 520 ? H * 0.31 : H * 0.22, side = 14;
    const s = Math.min((W - side * 2) / (b.x1 - b.x0), (H - top - bottom) / (b.z1 - b.z0));
    return { s, cx: (b.x0 + b.x1) / 2 - ((0) / s), cz: (b.z0 + b.z1) / 2 + ((bottom - top) / 2) / s };
  }
  const targetFor = (name) => {
    const [kind, arg] = String(name).split(':');
    if (kind === 'level' && levelBounds[arg]) return fitTo(levelBounds[arg]);
    return fitTo(bounds);
  };
  const toScreen = (x, z) => [W / 2 + (x - view.cx) * view.s, H / 2 + (z - view.cz) * view.s];
  const toWorld = (px, py) => [view.cx + (px - W / 2) / view.s, view.cz + (py - H / 2) / view.s];
  function clampView() {
    const min = base.s * 0.9, max = base.s * 5;
    view.s = Math.min(max, Math.max(min, view.s));
    view.cx = Math.min(bounds.x1, Math.max(bounds.x0, view.cx));
    view.cz = Math.min(bounds.z1 + 8, Math.max(bounds.z0, view.cz));
  }

  function path(c, pts) {
    c.beginPath();
    pts.forEach(([x, z], i) => { const [sx, sy] = toScreen(x, z); if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy); });
    c.closePath();
  }
  function rectPath(c, r) {
    const [x, y] = toScreen(r.x - r.w / 2, r.z - r.d / 2);
    c.beginPath(); c.rect(x, y, r.w * view.s, r.d * view.s);
  }
  function placePath(c, p) {
    if (p.shape === 'circle') { const [x, y] = toScreen(p.x, p.z); c.beginPath(); c.arc(x, y, p.r * view.s, 0, TAU); } else path(c, p.poly);
  }
  function label(c, text, x, z, size = 10) {
    const [sx, sy] = toScreen(x, z);
    c.font = `600 ${size}px Inter, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(255,255,255,.55)'; c.fillText(text.toUpperCase(), sx, sy);
  }
  function draw(c = ctx) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0d16'); g.addColorStop(1, '#05060a');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    path(c, venue.outline); c.fillStyle = '#0e121d'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 1.5; c.stroke();
    for (const pf of venue.platforms) { path(c, pf.poly); c.fillStyle = pf.level === 'mezanino' ? '#151b2b' : '#121727'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 1; c.stroke(); }
    const [rx, ry] = toScreen(venue.ring.x, venue.ring.z);
    c.save(); path(c, venue.outline); c.clip();
    c.beginPath(); c.arc(rx, ry, ((venue.ring.rIn + venue.ring.rOut) / 2) * view.s, 0, TAU);
    c.strokeStyle = 'rgba(120,170,255,.28)'; c.lineWidth = Math.max(1.5, (venue.ring.rOut - venue.ring.rIn) * view.s * 0.5); c.stroke();
    c.restore();
    path(c, venue.stage.poly); c.fillStyle = '#000'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.4)'; c.stroke();
    const sx = venue.stage.poly.reduce((a, p) => a + p[0], 0) / venue.stage.poly.length, sz = venue.stage.poly.reduce((a, p) => a + p[1], 0) / venue.stage.poly.length;
    label(c, 'Palco', sx, sz, 12);
    for (const s of venue.stairs) { rectPath(c, s); c.fillStyle = '#2a2e3a'; c.fill(); label(c, 'Escada', s.x, s.z, 8); }
    for (const b of venue.blocks) { rectPath(c, b); c.fillStyle = '#1c2029'; c.fill(); }
    for (const b of venue.bars) { rectPath(c, b); c.fillStyle = '#000'; c.fill(); c.strokeStyle = 'rgba(255,190,110,.65)'; c.lineWidth = 1.2; c.stroke(); label(c, 'Bar', b.x, b.z, 10); }
    for (const e of venue.exits) { rectPath(c, e); c.fillStyle = 'rgba(216,18,20,.75)'; c.fill(); label(c, 'Saída', e.x, e.z, 8); }
    for (const p of venue.places) {
      const col = venue.categories[p.kind].color;
      const dim = filter && !filter.has(p.id);
      const on = p.id === selected, hot = p.id === hover;
      placePath(c, p);
      c.globalAlpha = dim ? 0.22 : 1;
      c.fillStyle = col; c.shadowColor = col; c.shadowBlur = on ? 26 : hot ? 16 : 0; c.fill(); c.shadowBlur = 0;
      if (on || hot) { c.strokeStyle = '#fff'; c.lineWidth = on ? 2.5 : 1.5; c.stroke(); }
      c.globalAlpha = 1;
    }
  }

  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now;
    fps += (1 / dt - fps) * 0.1;
    if (anim) {
      anim.t = Math.min(1, anim.t + dt / anim.dur);
      const k = anim.t * anim.t * (3 - 2 * anim.t);
      view.cx = anim.from.cx + (anim.to.cx - anim.from.cx) * k;
      view.cz = anim.from.cz + (anim.to.cz - anim.from.cz) * k;
      view.s = anim.from.s * Math.pow(anim.to.s / anim.from.s, k);
      if (anim.t >= 1) { const done = anim.resolve; anim = null; done(); }
    }
    draw();
    for (const fn of frameFns) fn(dt, now / 1000);
  }

  const world = {
    flat: true,
    resize(w, h) {
      W = Math.max(1, w); H = Math.max(1, h); dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      base = targetFor(shot);
      if (!anim) Object.assign(view, base);
      draw();
    },
    start() { if (!running) { running = true; last = performance.now(); raf = requestAnimationFrame(tick); } },
    stop() { running = false; cancelAnimationFrame(raf); },
    dispose() { world.stop(); frameFns.clear(); },
    onFrame(fn) { frameFns.add(fn); return () => frameFns.delete(fn); },
    flyTo(name, { duration = 1.2, immediate = false } = {}) {
      shot = String(name);
      base = targetFor(shot);
      if (anim) { anim.resolve(); anim = null; }
      if (immediate || duration <= 0) { Object.assign(view, base); draw(); return Promise.resolve(); }
      return new Promise((resolve) => { anim = { from: { ...view }, to: { ...base }, t: 0, dur: Math.min(duration, 1.2), resolve }; });
    },
    currentShot: () => shot,
    mapPan(dx, dy) { view.cx -= dx / view.s; view.cz -= dy / view.s; clampView(); },
    mapZoom(factor, clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      const px = clientX - r.left, py = clientY - r.top;
      const [wx, wz] = toWorld(px, py);
      view.s *= factor; clampView();
      view.cx = wx - (px - W / 2) / view.s; view.cz = wz - (py - H / 2) / view.s; clampView();
    },
    mapReset() { Object.assign(view, base); },
    setLook() {},
    pick(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      const [wx, wz] = toWorld(clientX - r.left, clientY - r.top);
      let best = null, bestD = Infinity;
      for (const p of venue.places) {
        const reach = p.shape === 'circle' ? p.r + 0.4 : Math.max(p.w || 3, p.d || 3) / 2 + 0.3;
        const d = Math.hypot(p.x - wx, p.z - wz);
        if (d < reach && d < bestD) { bestD = d; best = p.id; }
      }
      return best;
    },
    project(id) {
      const a = anchors.get(id);
      if (!a) return { x: 0, y: 0, visible: false };
      const [x, y] = toScreen(a[0], a[1]);
      return { x, y, visible: x > -20 && y > -20 && x < W + 20 && y < H + 20 };
    },
    setHover(id) { hover = byId.has(id) ? id : null; },
    setSelected(id) { selected = byId.has(id) ? id : null; },
    setFilter(ids) { filter = ids || null; },
    renderThumb(_shot, w, h) { return Object.assign(document.createElement('canvas'), { width: w, height: h }); },
    snapshot() { return canvas.toDataURL('image/jpeg', 0.7); },
    stats: () => ({ fps, drawCalls: 0, triangles: 0 }),
  };
  return world;
}
