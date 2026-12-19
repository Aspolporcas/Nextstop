// Interface do mapa imersivo: estado, abas, pontos numerados, prévia, painel, lista e vista 360°.
// O mundo 3D (ou o 2D de reserva) é recebido pronto e usado só pela API descrita em src/world/index.js.
import { createDescriber, KIND_ORDER, KIND_PLURAL, BAR_COPY } from './describe.js';
import { CONFIG } from './config.js';
import { hashTokens } from './mapas.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createApp({ world, venue, flat = false, maps = null }) {
  const { describe, bookingUrl } = createDescriber(venue);
  const places = venue.places;
  const byId = new Map(places.map((p) => [p.id, p]));
  const body = document.body;
  const canvas = $('#gl');
  const stageEl = $('#stage');
  // sem reserva no site (CONFIG.reservar = false): os botões "Reservar" saem da página
  const booking = !!CONFIG.reservar;
  if (!booking) { $('#p-book')?.remove(); $('#v-book')?.remove(); body.dataset.nobook = ''; }

  const state = {
    view: 'loading',      // loading | hero | map | scene
    tab: 'lugares',       // lugares | palco | bares
    entered: false,       // já passou da abertura para o mapa?
    level: null,          // null (todos) | pista | camarote | mezanino
    kinds: new Set(),     // categorias ligadas na legenda (vazio = todas)
    selected: null,
    hover: null,
    viewer: null,         // id do lugar aberto na vista 360°
    bar: null,            // bar em foco na aba Bares
    look: { yaw: 0, pitch: 0, vyaw: 0 },
    roof: false,          // teto retrátil aberto?
    people: true,         // público na pista visível?
    day: false,           // modo dia (claro)?
  };
  let flight = 0;         // contador para ignorar voos de câmera que foram substituídos

  if (flat) body.dataset.flat = '';

  // ── câmera ────────────────────────────────────────────────────────────
  const mapShot = () => (state.level ? `level:${state.level}` : 'map');
  async function fly(shot, { duration = 1.8, hide = false, immediate = false } = {}) {
    const token = ++flight;
    if (hide) body.dataset.flying = '';
    await world.flyTo(shot, { duration, immediate: immediate || reducedMotion() });
    if (token === flight) delete body.dataset.flying;
  }

  // ── telas ─────────────────────────────────────────────────────────────
  function setView(view) {
    state.view = view;
    body.dataset.view = view;
    if (view !== 'map') { setHover(null); hidePreview(true); }
  }
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  }
  function showHero() {
    setTab('lugares'); setView('hero'); closeList();
    fly('hero', { hide: true, duration: 2.2 });
    writeHash();
  }
  function showMap({ instant = false } = {}) {
    const from = state.view;
    state.entered = true;
    setTab('lugares'); setView('map');
    fly(mapShot(), { hide: from !== 'map', duration: from === 'hero' ? 2.6 : 2, immediate: instant });
    writeHash();
  }
  function showScene(tab) {
    setTab(tab); setView('scene'); closeList();
    body.dataset.scene = tab;
    state.bar = null;
    if (tab === 'palco') {
      $('#sc-title').textContent = 'Palco';
      $('#sc-desc').textContent = 'Visto da pista, sob o teto retrátil. Abra qualquer lugar no mapa para ver o palco de lá.';
      fly('stage', { hide: true, duration: 2.4 });
    } else {
      $('#sc-title').textContent = 'Bares';
      $('#sc-desc').textContent = 'Três bares: a ilha central, o do mezanino e o da pista.';
      renderBarCards();
      fly('bars', { hide: true, duration: 2.4 });
    }
    writeHash();
  }
  function goTab(tab) {
    if (tab === 'lugares') return state.entered ? showMap() : showHero();
    if (!flat) showScene(tab);
  }

  // ── filtros ───────────────────────────────────────────────────────────
  const matches = (p) => (!state.level || p.level === state.level) && (!state.kinds.size || state.kinds.has(p.kind));
  function applyFilter() {
    const keep = places.filter(matches);
    world.setFilter(keep.length === places.length ? null : new Set(keep.map((p) => p.id)));
    for (const p of places) hs.get(p.id).classList.toggle('dim', !matches(p));
    document.querySelectorAll('#levels button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.level || null) === state.level)));
    document.querySelectorAll('#legend button').forEach((b) => b.setAttribute('aria-pressed', String(state.kinds.has(b.dataset.kind))));
  }
  function setLevel(level) {
    state.level = level;
    applyFilter();
    fly(mapShot(), { duration: 1.5 });
  }
  function toggleKind(kind) {
    if (state.kinds.has(kind)) state.kinds.delete(kind); else state.kinds.add(kind);
    applyFilter();
  }

  // ── seleção ───────────────────────────────────────────────────────────
  function setHover(id) {
    if (state.hover === id) return;
    if (state.hover) hs.get(state.hover)?.classList.remove('hover');
    state.hover = id;
    if (id) hs.get(id)?.classList.add('hover');
    world.setHover(id);
    if (id) body.dataset.hovering = ''; else delete body.dataset.hovering;
  }
  function select(id, { focus = false } = {}) {
    if (state.selected) hs.get(state.selected)?.classList.remove('sel');
    state.selected = id && byId.has(id) ? id : null;
    const p = byId.get(state.selected);
    if (p) {
      hs.get(p.id).classList.add('sel');
      if (!matches(p)) { state.level = null; state.kinds.clear(); applyFilter(); }
    }
    world.setSelected(state.selected);
    renderPanel();
    renderListSelection();
    writeHash();
    if (p && focus) focusPlace(p.id);
  }
  // Traz um lugar para perto do centro da área livre do mapa (usado pela lista e por links diretos).
  function focusPlace(id) {
    let tries = 0;
    const off = world.onFrame(() => {
      const pt = world.project(id);
      const free = freeArea();
      const target = { x: (free.left + free.right) / 2, y: (free.top + free.bottom) / 2 };
      if (tries === 0 && (hotspotsEl.classList.contains('tiny') || !pt.visible)) world.mapZoom(2.2, pt.visible ? pt.x : target.x, pt.visible ? pt.y : target.y);
      else if (pt.visible || tries > 2) {
        const inside = pt.x > free.left + 30 && pt.x < free.right - 30 && pt.y > free.top + 30 && pt.y < free.bottom - 30;
        if (!inside) world.mapPan(target.x - pt.x, target.y - pt.y);
        off();
      }
      if (++tries > 6) off();
    });
  }
  // Parte da tela que não está coberta pelo painel, pelo topo nem pelos filtros.
  function freeArea() {
    const panel = $('#panel').getBoundingClientRect();
    const pills = $('#levels').getBoundingClientRect();
    return { left: 12, right: Math.max(160, pills.left - 12), top: 110, bottom: Math.max(240, panel.top - 12) };
  }

  // ── painel inferior ───────────────────────────────────────────────────
  function renderPanel() {
    const p = byId.get(state.selected);
    const panel = $('#panel');
    if (!p) {
      panel.dataset.empty = '';
      $('#p-kicker').textContent = venue.meta.map;
      $('#p-num').textContent = '';
      $('#p-title').textContent = 'Escolha um lugar';
      $('#p-desc').textContent = flat ? 'Toque em um número do mapa para ver os detalhes.' : 'Toque em um número do mapa para ver a vista do palco.';
      return;
    }
    const d = describe(p);
    delete panel.dataset.empty;
    $('#p-kicker').textContent = d.kicker;
    $('#p-num').textContent = d.number.padStart(2, '0');
    $('#p-title').textContent = d.title;
    $('#p-desc').textContent = d.desc;
    if (booking) {
      $('#p-book').href = bookingUrl(p);
      $('#p-book').setAttribute('aria-label', `Reservar ${d.title} pelo WhatsApp`);
    }
    // Em telas de toque não há cartão de prévia: a miniatura da vista vai dentro do painel.
    const thumb = $('#p-thumb');
    const tctx = $('canvas', thumb).getContext('2d');
    tctx.clearRect(0, 0, 320, 200);
    if (!flat && thumb.offsetParent !== null) {
      thumbFor(`seat:${p.id}`).then((img) => { if (img && state.selected === p.id) tctx.drawImage(img, 0, 0, 320, 200); });
    }
  }

  // ── pontos numerados ──────────────────────────────────────────────────
  const hotspotsEl = $('#hotspots');
  const hs = new Map();
  for (const p of places) {
    const d = describe(p);
    const node = el('button', { type: 'button', className: 'hs' }, el('i', { textContent: d.number }));
    node.style.setProperty('--c', d.color);
    node.setAttribute('aria-label', d.aria);
    node.addEventListener('focus', () => { if (state.view === 'map') setHover(p.id); });
    node.addEventListener('blur', () => { if (state.hover === p.id) setHover(null); });
    node.addEventListener('click', () => select(p.id));   // teclado (Enter/Espaço); o ponteiro passa direto para o mapa
    hotspotsEl.append(node);
    hs.set(p.id, node);
  }
  const screenPos = new Map();   // id -> {x, y} dos pontos visíveis no último frame
  const scaleRef = (() => {      // dois lugares vizinhos para medir px por metro
    const a = byId.get('M55'), b = byId.get('M56');
    return a && b ? { a: a.id, b: b.id, d: Math.hypot(a.x - b.x, a.z - b.z) } : null;
  })();
  function layoutHotspots() {
    screenPos.clear();
    for (const p of places) {
      const node = hs.get(p.id);
      const pt = world.project(p.id, state.view === 'map' && !state.viewer ? p.mapOff : undefined);
      if (!pt || !pt.visible) { if (node.style.display !== 'none') node.style.display = 'none'; continue; }
      if (node.style.display) node.style.display = '';
      node.style.transform = `translate3d(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px,0)`;
      screenPos.set(p.id, pt);
    }
    if (scaleRef) {
      const a = screenPos.get(scaleRef.a), b = screenPos.get(scaleRef.b);
      if (a && b) hotspotsEl.classList.toggle('tiny', Math.hypot(a.x - b.x, a.y - b.y) / scaleRef.d < 9.5);
    }
  }
  // Lugar sob o ponteiro: primeiro o ponto numerado mais próximo, depois o volume 3D.
  function pickAt(x, y) {
    const reach = hotspotsEl.classList.contains('tiny') ? 11 : 17;
    let best = null, bestD = reach;
    for (const [id, pt] of screenPos) {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best || world.pick(x, y) || null;
  }

  // ── cartão de prévia ──────────────────────────────────────────────────
  const preview = $('#preview');
  const previewCanvas = $('canvas', preview);
  const thumbs = new Map();
  let previewId = null, previewTimer = 0, thumbTimer = 0, overPreview = false;
  async function thumbFor(shot, w = 320, h = 200) {
    const key = `${shot}@${w}x${h}`;
    if (!thumbs.has(key)) thumbs.set(key, Promise.resolve(world.renderThumb(shot, w, h)).catch(() => null));
    return thumbs.get(key);
  }
  function showPreview(id) {
    clearTimeout(previewTimer);
    if (previewId === id) return;
    previewId = id;
    const d = describe(byId.get(id));
    $('strong', preview).textContent = `${d.number.padStart(2, '0')} · ${d.title}`;
    $('span', preview).textContent = d.desc;
    preview.classList.add('on');
    preview.setAttribute('aria-hidden', 'false');
    const ctx = previewCanvas.getContext('2d');
    ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
    clearTimeout(thumbTimer);
    if (!flat) thumbTimer = setTimeout(async () => {
      const img = await thumbFor(`seat:${id}`);
      if (img && previewId === id) ctx.drawImage(img, 0, 0, previewCanvas.width, previewCanvas.height);
    }, 110);
    placePreview();
  }
  function hidePreview(now = false) {
    clearTimeout(previewTimer);
    const run = () => {
      if (overPreview && !now) return;
      previewId = null; preview.classList.remove('on'); preview.setAttribute('aria-hidden', 'true');
    };
    if (now) run(); else previewTimer = setTimeout(run, 240);
  }
  function placePreview() {
    if (!previewId) return;
    const pt = screenPos.get(previewId);
    if (!pt) return;
    const w = preview.offsetWidth, h = preview.offsetHeight;
    const right = pt.x + 22 + w < innerWidth - 12;
    const x = right ? pt.x + 22 : pt.x - 22 - w;
    const y = clamp(pt.y - h * 0.42, 70, innerHeight - h - 12);
    preview.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }
  preview.addEventListener('pointerenter', () => { overPreview = true; clearTimeout(previewTimer); });
  preview.addEventListener('pointerleave', () => { overPreview = false; hidePreview(); });
  preview.addEventListener('click', () => { if (previewId) { const id = previewId; select(id); openViewer(id); } });

  // ── teto retrátil ─────────────────────────────────────────────────────
  const hasRoof = !flat && typeof world.setRoof === 'function';
  const roofButtons = [...document.querySelectorAll('[data-roof]')];
  let roofTouched = false;   // a pessoa já mexeu no teto? (cancela a abertura automática)
  if (!hasRoof) body.dataset.noroof = '';
  function setRoof(open, { immediate = false, duration } = {}) {
    if (!hasRoof) return;
    state.roof = !!open;
    for (const b of roofButtons) {
      b.setAttribute('aria-pressed', String(state.roof));
      $('span', b).textContent = state.roof ? 'Fechar teto' : 'Abrir teto';
    }
    thumbs.clear();   // as miniaturas mostram o teto: refaz na próxima vez
    world.setRoof(state.roof, { immediate: immediate || reducedMotion(), duration });
  }
  roofButtons.forEach((b) => b.addEventListener('click', () => { roofTouched = true; setRoof(!state.roof); }));

  // ── modo dia / noite ──────────────────────────────────────────────────
  const hasDay = !flat && typeof world.setDaylight === 'function';
  const dayBtn = $('#daylight');
  if (!hasDay) body.dataset.noday = '';
  function setDay(on, { immediate = false } = {}) {
    if (!hasDay) return;
    state.day = !!on;
    if (state.day) body.dataset.day = ''; else delete body.dataset.day;
    dayBtn.setAttribute('aria-pressed', String(state.day));
    $('span', dayBtn).textContent = state.day ? 'Modo noite' : 'Modo dia';
    thumbs.clear();
    world.setDaylight(state.day, { immediate: immediate || reducedMotion() });
    try { localStorage.setItem('vilajk-dia', state.day ? '1' : '0'); } catch { /* sem armazenamento */ }
  }
  dayBtn.addEventListener('click', () => setDay(!state.day));

  // ── público na pista (pessoas em pé, bartenders) ───────────────────────
  const hasPeople = !flat && typeof world.setCrowd === 'function';
  const peopleButtons = [...document.querySelectorAll('[data-people]')];
  if (!hasPeople) body.dataset.nopeople = '';
  function setPeople(on) {
    if (!hasPeople) return;
    state.people = !!on;
    for (const b of peopleButtons) { b.setAttribute('aria-pressed', String(state.people)); b.title = state.people ? 'Esconder as pessoas' : 'Mostrar as pessoas'; }
    thumbs.clear();
    world.setCrowd(state.people);
    try { localStorage.setItem('vilajk-pessoas', state.people ? '1' : '0'); } catch { /* sem armazenamento */ }
  }
  peopleButtons.forEach((b) => b.addEventListener('click', () => setPeople(!state.people)));

  // ── ponteiro no mapa (arrastar, zoom, toque) e na vista 360° ───────────
  const pointers = new Map();
  let gesture = null;   // { moved, pinch }
  canvas.addEventListener('pointerdown', (e) => {
    if (state.view !== 'map' && !state.viewer) return;
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* ponteiro sintético ou já solto */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) gesture = { moved: 0, pinch: false, x0: e.clientX, y0: e.clientY };
    if (pointers.size === 2) gesture.pinch = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {   // sem botão apertado: só passar o mouse
      if (state.view === 'map' && !state.viewer && e.pointerType !== 'touch') {
        const id = pickAt(e.clientX, e.clientY);
        setHover(id);
        if (id) showPreview(id); else hidePreview();
      }
      return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (state.viewer) {
      state.look.yaw -= dx * lookSpeed();
      state.look.pitch = clamp(state.look.pitch + dy * lookSpeed() * 0.8, -35, 35);
      state.look.vyaw = -dx * lookSpeed();
      gesture.moved += Math.abs(dx) + Math.abs(dy);
      applyLook();
      $('#viewer-frame').dataset.dragging = '';
      if (gesture.moved > 12) $('#v-hint').classList.add('off');
    } else if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([k]) => k !== e.pointerId)[1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 0) world.mapZoom(after / before, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
      world.mapPan(dx / 2, dy / 2);
      gesture.moved += 10;
    } else {
      gesture.moved += Math.abs(dx) + Math.abs(dy);
      if (gesture.moved > 6) {
        world.mapPan(dx, dy);
        body.dataset.dragging = '';
        setHover(null); hidePreview(true);
      }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    delete body.dataset.dragging;
    delete $('#viewer-frame').dataset.dragging;
    if (pointers.size) return;
    const g = gesture; gesture = null;
    if (e.type === 'pointerup' && g && !g.pinch && g.moved <= 6 && state.view === 'map' && !state.viewer) {
      const id = pickAt(e.clientX, e.clientY);
      select(id);
      if (id && e.pointerType !== 'touch') showPreview(id);
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', () => { if (!pointers.size) { setHover(null); hidePreview(); } });
  canvas.addEventListener('wheel', (e) => {
    if (state.view !== 'map' || state.viewer) return;
    e.preventDefault();
    world.mapZoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0022), e.clientX, e.clientY);
  }, { passive: false });
  canvas.addEventListener('dblclick', (e) => { if (state.view === 'map' && !state.viewer) world.mapZoom(1.8, e.clientX, e.clientY); });

  // ── vista 360° ────────────────────────────────────────────────────────
  const viewer = $('#viewer');
  const frame = $('#viewer-frame');
  const lookSpeed = () => 150 / Math.max(320, frame.clientWidth || 800);   // graus por px
  function applyLook() {
    world.setLook(state.look.yaw, state.look.pitch);
    const deg = ((Math.round(state.look.yaw) % 360) + 360) % 360;
    $('#v-deg').textContent = `${deg}°`;
    $('#compass-wedge').setAttribute('transform', `rotate(${state.look.yaw.toFixed(1)} 24 24)`);
  }
  function fitCanvas() {
    if (state.viewer) world.resize(frame.clientWidth, frame.clientHeight);
    else world.resize(innerWidth, innerHeight);
  }
  function viewerOrder() {
    const pool = places.filter(matches);
    return pool.length ? pool : places;
  }
  function openViewer(id) {
    const p = byId.get(id);
    if (!p || flat) return;
    const first = !state.viewer;
    if (first) {
      try { $('#backdrop').style.backgroundImage = `url(${world.snapshot()})`; } catch { /* fundo fica escuro */ }
      body.dataset.viewer = '';
      viewer.classList.add('on');
      viewer.setAttribute('aria-hidden', 'false');
      frame.prepend(canvas);
      $('#v-hint').classList.remove('off');
    }
    state.viewer = id;
    state.look = { yaw: 0, pitch: 0, vyaw: 0 };
    hidePreview(true); setHover(null);
    const d = describe(p);
    $('#v-kicker').textContent = `${d.kicker} ${d.number}`;
    $('#v-title').textContent = d.title;
    $('#v-desc').textContent = d.desc;
    if (booking) $('#v-book').href = bookingUrl(p);
    fitCanvas();
    flight++;
    world.flyTo(`seat:${id}`, { immediate: true });
    applyLook();
    writeHash();
    if (first) $('#v-close').focus({ preventScroll: true });
  }
  function closeViewer() {
    if (!state.viewer) return;
    state.viewer = null;
    stageEl.append(canvas);
    delete body.dataset.viewer;
    viewer.classList.remove('on');
    viewer.setAttribute('aria-hidden', 'true');
    fitCanvas();
    flight++;
    world.flyTo(mapShot(), { immediate: true });
    writeHash();
  }
  function stepViewer(dir) {
    const order = viewerOrder();
    const i = order.findIndex((p) => p.id === state.viewer);
    const next = order[(i + dir + order.length) % order.length];
    select(next.id);
    openViewer(next.id);
  }
  $('#v-close').addEventListener('click', closeViewer);
  $('#v-prev').addEventListener('click', () => stepViewer(-1));
  $('#v-next').addEventListener('click', () => stepViewer(1));
  viewer.addEventListener('pointerdown', (e) => { if (e.target === viewer) closeViewer(); });

  // ── aba Bares ─────────────────────────────────────────────────────────
  const markersEl = $('#markers');
  const markers = new Map();
  venue.bars.forEach((bar, i) => {
    const node = el('button', { type: 'button', className: 'mk', textContent: String(i + 1) });
    node.setAttribute('aria-label', BAR_COPY[bar.id]?.title || bar.label);
    node.addEventListener('click', () => focusBar(bar.id));
    markersEl.append(node);
    markers.set(bar.id, node);
  });
  function renderBarCards() {
    const wrap = $('#sc-cards');
    if (wrap.childElementCount) return;
    venue.bars.forEach((bar) => {
      const copy = BAR_COPY[bar.id] || { title: bar.label, desc: '' };
      const cv = el('canvas', { width: 124, height: 88 });
      const card = el('button', { type: 'button', className: 'card' }, cv,
        el('div', {}, el('strong', { textContent: copy.title }), el('span', { textContent: copy.desc })));
      card.dataset.bar = bar.id;
      card.addEventListener('click', () => focusBar(bar.id));
      wrap.append(card);
      thumbFor(`bar:${bar.id}`, 248, 176).then((img) => { if (img) cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); });
    });
  }
  function focusBar(id) {
    state.bar = state.bar === id ? null : id;
    document.querySelectorAll('#sc-cards .card').forEach((c) => c.classList.toggle('on', c.dataset.bar === state.bar));
    markers.forEach((m, key) => m.classList.toggle('on', key === state.bar));
    fly(state.bar ? `bar:${state.bar}` : 'bars', { duration: 2 });
  }
  function layoutMarkers() {
    for (const [id, node] of markers) {
      const pt = world.project(id);
      const show = pt && pt.visible && state.tab === 'bares';
      node.style.display = show ? '' : 'none';
      if (show) node.style.transform = `translate3d(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px,0)`;
    }
  }

  // ── lista de lugares ──────────────────────────────────────────────────
  const list = $('#list');
  const listBody = $('#list-body');
  const rows = new Map();
  function renderList(query = '') {
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    listBody.textContent = '';
    rows.clear();
    let total = 0;
    for (const kind of KIND_ORDER) {
      const items = places.filter((p) => p.kind === kind && (!q || p.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q) || String(p.number) === q));
      if (!items.length) continue;
      total += items.length;
      listBody.append(el('h3', { textContent: `${KIND_PLURAL[kind]} · ${venue.categories[kind].capacity} pessoas` }));
      for (const p of items) {
        const d = describe(p);
        const row = el('button', { type: 'button', className: 'row' }, el('i'), el('span', { textContent: d.title }), el('em', { textContent: d.level }));
        row.style.setProperty('--c', d.color);
        row.addEventListener('click', () => { select(p.id, { focus: true }); if (innerWidth < 900) closeList(); });
        listBody.append(row);
        rows.set(p.id, row);
      }
    }
    if (!total) listBody.append(el('div', { className: 'list-empty', textContent: 'Nenhum lugar com esse nome ou número.' }));
    renderListSelection();
  }
  function renderListSelection() { rows.forEach((row, id) => row.classList.toggle('on', id === state.selected)); }
  function openList() {
    list.classList.add('on'); list.setAttribute('aria-hidden', 'false');
    renderList($('#list-search').value);
    rows.get(state.selected)?.scrollIntoView({ block: 'center' });
    if (matchMedia('(hover: hover)').matches) $('#list-search').focus({ preventScroll: true });
  }
  function closeList() { list.classList.remove('on'); list.setAttribute('aria-hidden', 'true'); }
  $('#open-list').addEventListener('click', openList);
  $('#close-list').addEventListener('click', closeList);
  $('#list-search').addEventListener('input', (e) => renderList(e.target.value));

  // ── controles fixos ───────────────────────────────────────────────────
  const levelsEl = $('#levels');
  [{ id: '', label: 'Todos' }, ...[...venue.levels].reverse()].forEach((lv) => {
    const b = el('button', { type: 'button', textContent: lv.label });
    b.dataset.level = lv.id;
    b.addEventListener('click', () => setLevel(lv.id || null));
    levelsEl.append(b);
  });
  const legendEl = $('#legend');
  for (const kind of KIND_ORDER) {
    const cat = venue.categories[kind];
    const count = places.filter((p) => p.kind === kind).length;
    if (!cat || !count) continue; // categoria que este mapa não usa (ex.: sofá só no Standard 2 e no Show 3)
    const b = el('button', { type: 'button' }, el('i'), `${cat.label} ${cat.capacity}`, el('b', { textContent: `×${count}` }));
    b.style.setProperty('--c', cat.color);
    b.dataset.kind = kind;
    b.setAttribute('aria-label', `${cat.label} para ${cat.capacity} pessoas, ${count} no mapa`);
    b.addEventListener('click', () => toggleKind(kind));
    legendEl.append(b);
  }
  const count = (pred) => places.filter(pred).length;
  const statsEl = $('#stats');
  [[count((p) => p.kind === 'suite'), 'Suíte'], [count((p) => p.kind.startsWith('lounge')), 'Lounges'], [count((p) => p.kind === 'sofa'), 'Sofás'],
    [count((p) => p.kind.startsWith('mesa')), 'Mesas']]
    .filter(([n, label]) => n || label !== 'Sofás')
    .forEach(([n, label]) => statsEl.append(el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: String(n) }))));
  $('#credit').textContent = `${places.length} lugares`;

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => goTab(b.dataset.tab)));
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showMap()));
  $('.brand strong').addEventListener('click', showHero);
  let closeMapMenu = () => false;
  setupMapPicker();
  $('#cta').addEventListener('click', () => showMap());
  $('#p-view').addEventListener('click', () => { if (state.selected) openViewer(state.selected); });
  $('#p-thumb').addEventListener('click', () => { if (state.selected) openViewer(state.selected); });
  $('#recenter').addEventListener('click', () => { world.mapReset(); fly(mapShot(), { duration: 1.2 }); });

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) { if (e.key === 'Escape') closeList(); return; }
    if (e.key === 'Escape' && closeMapMenu()) return; // o menu de mapas aberto fecha antes de qualquer outra coisa
    if (state.viewer) {
      if (e.key === 'Escape') closeViewer();
      else if (e.key === 'ArrowLeft') { state.look.yaw -= 15; applyLook(); }
      else if (e.key === 'ArrowRight') { state.look.yaw += 15; applyLook(); }
      else if (e.key === 'ArrowUp') { state.look.pitch = clamp(state.look.pitch - 6, -35, 35); applyLook(); }
      else if (e.key === 'ArrowDown') { state.look.pitch = clamp(state.look.pitch + 6, -35, 35); applyLook(); }
      else if ((e.key === 't' || e.key === 'T') && hasRoof) { roofTouched = true; setRoof(!state.roof); }
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (list.classList.contains('on')) closeList();
      else if (state.selected) select(null);
    } else if ((e.key === 't' || e.key === 'T') && hasRoof && state.view !== 'map') {
      roofTouched = true; setRoof(!state.roof);
    } else if (e.key === 'Enter' && state.view === 'map' && state.selected && document.activeElement === body) openViewer(state.selected);
  });
  addEventListener('resize', fitCanvas);
  // link colado na mesma aba (só o # muda, por exemplo de outro mapa): recarrega para montar o mapa e o lugar pedidos.
  // writeHash() e a troca de mapa usam history.replaceState, que não dispara hashchange.
  addEventListener('hashchange', () => location.reload());

  // ── link direto: #lugar=L24 (e #lugar=L24&vista para abrir a vista) ────
  // (#mapa=show-3 na frente quando o mapa aberto não é o padrão: o link copiado abre o mesmo mapa)
  function writeHash() {
    const parts = [];
    if (maps && maps.current !== maps.defaultId) parts.push(`mapa=${maps.current}`);
    if (state.view === 'map' && state.selected) parts.push(`lugar=${state.selected}`, ...(state.viewer ? ['vista'] : []));
    else if (state.view === 'scene') parts.push(state.tab);
    const hash = parts.length ? `#${parts.join('&')}` : '';
    if (hash !== location.hash) { try { history.replaceState(null, '', hash || location.pathname + location.search); } catch { /* ambiente sem history */ } }
  }
  function readHash() {
    const t = hashTokens();
    const lugar = t.find((x) => /^lugar=[A-Za-z]\d+$/.test(x))?.slice(6).toUpperCase();
    if (lugar && byId.has(lugar)) return { place: lugar, viewer: t.includes('vista') };
    const tab = t.find((x) => x === 'palco' || x === 'bares');
    if (tab) return { tab };
    return { enter: !!(maps && maps.enter) };
  }

  // ── seletor de mapa (Standard 1, 2, 3, Show 3) ─────────────────────────
  function setupMapPicker() {
    const btn = $('#map-pick'), menu = $('#map-menu');
    $('#map-name').textContent = venue.meta.map;
    if (!maps || maps.summary.length < 2) { btn.disabled = true; return; }
    // aberto, o #top sobe acima dos botões soltos (recentralizar, modo dia, teto, níveis): senão eles ficam com o clique
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); delete document.body.dataset.mapmenu; };
    const open = () => { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.body.dataset.mapmenu = ''; menu.querySelector('[aria-checked="true"]')?.focus(); };
    closeMapMenu = () => { if (!menu.hidden) { close(); return true; } return false; };
    for (const m of maps.summary) {
      const item = el('button', { type: 'button', role: 'menuitemradio', tabIndex: -1 }, el('span', { textContent: m.name }), el('em', { textContent: `${m.count} lugares` })); // fora do Tab: setas dentro, Tab sai
      item.setAttribute('aria-checked', String(m.id === maps.current));
      item.addEventListener('click', () => {
        close();
        if (m.id === maps.current) return;
        // a casa é montada de novo com a outra distribuição: mostra a tela de carregamento já com o nome do mapa
        $('#loader-text').textContent = `Montando o ${m.name}…`;
        setView('loading');
        setTimeout(() => maps.switchTo(m.id), 60);
      });
      menu.append(item);
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (menu.hidden) open(); else close(); });
    addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close(); }, true);
    // teclado: setas (com volta), Home/End, Esc fecha e devolve o foco; nenhuma tecla do menu chega aos atalhos globais
    // (setas da vista 360°, 't' do teto, Esc que desmarca o lugar). Tab sai do menu e o fecha.
    menu.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement), go = (k) => { items[(k + items.length) % items.length].focus(); e.preventDefault(); };
      if (e.key === 'Escape') { close(); btn.focus(); e.preventDefault(); }
      else if (e.key === 'ArrowDown') go(i + 1);
      else if (e.key === 'ArrowUp') go(i - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(items.length - 1);
    });
    menu.addEventListener('focusout', (e) => { const to = e.relatedTarget; if (to && !menu.contains(to) && to !== btn) close(); });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) { close(); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'ArrowDown' && menu.hidden) { open(); e.preventDefault(); e.stopPropagation(); }
    });
  }

  // ── laço por frame ────────────────────────────────────────────────────
  world.onFrame((dt) => {
    if (state.viewer) {
      if (!pointers.size && Math.abs(state.look.vyaw) > 0.02) {   // inércia ao soltar
        state.look.yaw += state.look.vyaw;
        state.look.vyaw *= Math.pow(0.0025, Math.min(dt || 0.016, 0.05));
        applyLook();
      }
      return;
    }
    if (state.view === 'map') { layoutHotspots(); placePreview(); }
    else if (state.view === 'scene') layoutMarkers();
  });

  // ── início ────────────────────────────────────────────────────────────
  function start() {
    renderPanel(); applyFilter(); fitCanvas();
    world.start();
    try { if (localStorage.getItem('vilajk-dia') === '1') setDay(true, { immediate: true }); } catch { /* sem armazenamento */ }
    { let on = true; try { on = localStorage.getItem('vilajk-pessoas') !== '0'; } catch { /* sem armazenamento */ } setPeople(on); }
    const link = readHash();
    if (link.place) {
      setRoof(true, { immediate: true });
      showMap({ instant: true });
      select(link.place, { focus: true });
      if (link.viewer) openViewer(link.place);
    } else if (link.tab && !flat) {
      setRoof(true, { immediate: true });
      state.entered = true;
      showScene(link.tab);
    } else if (link.enter) {
      // veio da troca de mapa: abre direto na vista de cima do salão, com a nova distribuição
      setRoof(true, { immediate: true });
      showMap({ instant: true });
    } else {
      setView('hero');
      world.flyTo('hero', { immediate: true });
      // Abertura: o salão aparece fechado e o teto abre sozinho, devagar, revelando o céu.
      setTimeout(() => { if (!roofTouched) setRoof(true, { duration: 9000 }); }, 1500);
    }
  }

  return { start, state, select, openViewer, closeViewer, showMap, showHero, showScene, setLevel, toggleKind, setRoof, setDay, setPeople, openList, closeList };
}
