// Interface do mapa imersivo: estado, abas, agenda e valores da noite, pontos numerados, prévia, painel, lista e vista 360°.
// O mundo 3D (ou o 2D de reserva) é recebido pronto e usado só pela API descrita em src/world/index.js.
import { createDescriber, KIND_ORDER, KIND_PLURAL, BAR_COPY } from './describe.js';
import { CONFIG } from './config.js';
import { hashTokens } from './mapas.js';
import { money, longDate, shortDate, dayParts, agendaTitle, kindCapacity, tableRows, placeTag } from './agenda.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// agenda: createAgenda(agenda.json) ou null; night: data da noite pedida no link (já conferida em main.js) ou null;
// row: linha da tabela escolhida antes de uma troca de mapa (o mapa abre filtrado nela)
export function createApp({ world, venue, flat = false, maps = null, agenda = null, night: linkNight = null, row: linkRow = null }) {
  const { describe: describePlace, bookingUrl } = createDescriber(venue);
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
    night: null,          // noite ativa ("2027-01-08"): capacidades e valores da tabela dela no mapa
    only: null,           // filtro por uma linha da tabela da noite: { ids: Set, label: 'Lounges R$ 3.000' }
    sheet: null,          // data da noite aberta no quadro de valores
  };
  // noite ativa (objeto da agenda) e a descrição de um lugar com os valores dela
  const night = () => (state.night && agenda ? agenda.find(state.night) : null);
  const describe = (p) => describePlace(p, night());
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
    uiChanged();   // botões soltos mudam de lugar com a tela (o "Modo dia" vai para o canto de cima no mapa)
    if (view !== 'map') { setHover(null); hidePreview(true); }
  }
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  }
  function showHero() {
    setTab('lugares'); setView('hero'); closeList();
    renderAgenda();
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
  const matches = (p) => (!state.level || p.level === state.level) && (!state.kinds.size || state.kinds.has(p.kind))
    && (!state.only || state.only.ids.has(p.id));
  function applyFilter() {
    const keep = places.filter(matches);
    world.setFilter(keep.length === places.length ? null : new Set(keep.map((p) => p.id)));
    places.forEach((p, i) => { dimmed[i] = matches(p) ? 0 : 1; nodes[i].classList.toggle('dim', !!dimmed[i]); });
    document.querySelectorAll('#levels button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.level || null) === state.level)));
    document.querySelectorAll('#legend button').forEach((b) => b.setAttribute('aria-pressed', String(state.kinds.has(b.dataset.kind))));
  }
  // nível, legenda e filtro por valor (linha da tabela da noite) não se somam: um tira o outro, senão o mapa podia
  // ficar todo apagado (ex.: só os lounges de R$ 3.000 e só as mesas ao mesmo tempo)
  function setLevel(level) {
    state.level = level;
    if (state.only) { state.only = null; renderOnly(); }
    applyFilter();
    fly(mapShot(), { duration: 1.5 });
  }
  function toggleKind(kind) {
    if (state.kinds.has(kind)) state.kinds.delete(kind); else state.kinds.add(kind);
    if (state.only) { state.only = null; renderOnly(); }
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
      if (!matches(p)) { state.level = null; state.kinds.clear(); state.only = null; renderOnly(); applyFilter(); }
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
      const n = night();
      // "o valor" só quando a tabela da noite tem mesas e lounges (sem elas, todos são "consulte a casa")
      const value = n?.table?.lugares?.length ? 'o valor e ' : '';
      panel.dataset.empty = '';
      $('#p-kicker').textContent = n ? `${venue.meta.map} · ${shortDate(n)}` : venue.meta.map;
      $('#p-num').textContent = '';
      $('#p-title').textContent = 'Escolha um lugar';
      $('#p-desc').textContent = `Toque em um número do mapa para ver ${value}${flat ? 'os detalhes' : 'a vista do palco'}.`;
      fillPrice($('#p-price'), null);
      return;
    }
    const d = describe(p);
    delete panel.dataset.empty;
    $('#p-kicker').textContent = d.kicker;
    $('#p-num').textContent = d.number.padStart(2, '0');
    $('#p-title').textContent = d.title;
    $('#p-desc').textContent = d.desc;
    fillPrice($('#p-price'), d.price);
    if (booking) {
      $('#p-book').href = bookingUrl(p, night());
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

  // Linha de valor da noite (painel, vista 360°, prévia): "R$ 3.000 · consome R$ 2.000" ou "consulte a casa".
  function fillPrice(node, price) {
    node.textContent = '';
    node.hidden = !price;
    if (!price) return;
    node.dataset.state = price.state;
    if (price.state === 'ok') node.append(el('b', { textContent: price.value }), ...(price.consume ? [el('span', { textContent: ` · ${price.consume}` })] : []));
    else node.textContent = price.text;
  }

  // ── pontos numerados ──────────────────────────────────────────────────
  const hotspotsEl = $('#hotspots');
  const hs = new Map();
  const N = places.length;
  const nodes = [], tagEls = [];
  const indexOf = new Map(places.map((p, i) => [p.id, i]));
  for (const p of places) {
    const d = describe(p);
    // etiqueta de valor da noite ao lado do número (aria-hidden: o rótulo do número já diz o valor)
    const tag = el('b', { className: 'hs-v' });
    tag.setAttribute('aria-hidden', 'true');
    const node = el('button', { type: 'button', className: 'hs' }, el('i', { textContent: d.number }), tag);
    node.style.setProperty('--c', d.color);
    node.addEventListener('focus', () => { if (state.view === 'map') setHover(p.id); });
    node.addEventListener('blur', () => { if (state.hover === p.id) setHover(null); });
    node.addEventListener('click', () => select(p.id));   // teclado (Enter/Espaço); o ponteiro passa direto para o mapa
    hotspotsEl.append(node);
    hs.set(p.id, node);
    nodes.push(node); tagEls.push(tag);
  }
  // ── etiquetas de valor ("R$ 1,5 mil") ───────────────────────────────────
  // Com uma noite que tem preço para o lugar, o número ganha uma etiqueta colada nele. A cada quadro elas são encaixadas
  // em ordem de prioridade (lugar escolhido, suíte, lounges, mesas; depois o mais perto do centro da tela): à direita do
  // número, à esquerda, embaixo ou em cima. A posição precisa caber na tela, ficar fora da interface (topo, botões,
  // painel), não encostar em outra etiqueta nem cobrir os algarismos de número nenhum (nem dos apagados pelo filtro), e
  // ficar bem mais perto do próprio número do que de qualquer outro número aceso: em volta dela há uma folga (FAR) contra
  // os outros números, maior do lado de fora, senão "41  2 mil" logo embaixo de "4 mil  11" parecia ser do 41. A que não
  // cabe some e volta quando a pessoa aproxima o mapa. Número que virou ponto (mapa inteiro em tela pequena), número
  // coberto pela interface e lugar apagado por filtro ficam sem etiqueta.
  // O lugar escolhido ainda tenta as quinas; depois, sem a folga, as 8 posições entrando um pouco na borda dos vizinhos;
  // por fim, a que menos cobre os vizinhos, sem chegar aos algarismos deles (a etiqueta dele fica acima de todos).
  // Custo por quadro: só contas numa grade de células e, quando o lado muda, data-t / data-on no número (o CSS posiciona).
  // As medidas (raio do número, algarismos, altura e largura de cada texto) saem de uma sonda fora da tela, uma vez por
  // texto; as da interface, só quando ela muda.
  const RANK = { suite: 0, lounge15: 1, lounge10: 1, sofa: 1 };   // o resto (mesas) é 2
  const rank = Uint8Array.from(places, (p) => RANK[p.kind] ?? 2);
  const tagText = new Array(N).fill('');
  const dimmed = new Uint8Array(N);                       // apagado pelo filtro (nível, legenda, linha de preço)
  const vis = new Uint8Array(N), px = new Float32Array(N), py = new Float32Array(N);
  // lado da etiqueta: 0 nenhuma, 1 direita, 2 esquerda, 3 embaixo, 4 em cima; o lugar escolhido ainda tenta as quinas
  // (5 embaixo à direita, 6 em cima à direita, 7 embaixo à esquerda, 8 em cima à esquerda)
  const side = new Uint8Array(N);
  const SIDES = ['', 'r', 'l', 'b', 'a', 'rb', 'ra', 'lb', 'la'];
  const shown = new Uint8Array(N);                        // lado aplicado no DOM, para só escrever quando muda
  const wN = new Float32Array(N).fill(NaN), wS = new Float32Array(N).fill(NaN);   // largura da etiqueta (normal, escolhida)
  const tx0 = new Float32Array(N), ty0 = new Float32Array(N), tx1 = new Float32Array(N), ty1 = new Float32Array(N);
  const key = new Float64Array(N), cand = [];
  const byKey = (a, b) => key[a] - key[b];
  const GAP = 2;          // folga mínima entre etiqueta e número/etiqueta vizinha (px)
  // folga a mais entre a etiqueta e os outros números acesos: 6 px; do lado de fora à esquerda (contra o sentido da
  // leitura) 14, senão "7  R$ 5 mil  8" parecia ser do 7; do lado de fora embaixo e em cima, 10
  const FAR = 6, FAR_L = 14, FAR_V = 10;
  // a etiqueta embaixo ou em cima do número não tem o próprio número na mesma altura: outro número na altura dela, ao
  // lado, pareceria o dono ("17  R$ 1,5 mil" logo abaixo do 52). Nessa faixa ela pede 22 px à esquerda e 16 à direita
  const BAND_L = 22, BAND_R = 16;
  // folga de cada lado (esquerda, direita, em cima, embaixo) por posição. Ao lado do número, o lado que encosta nele
  // fica sem; embaixo ou em cima, não: a etiqueta passaria rente aos vizinhos da mesma fileira
  const FL = [0, 0, FAR_L, FAR, FAR, FAR, FAR, FAR, FAR], FR = [0, FAR, 0, FAR, FAR, FAR, FAR, FAR, FAR];
  const FT = [0, FAR, FAR, FAR, FAR_V, FAR, FAR, FAR, FAR], FB = [0, FAR, FAR, FAR_V, FAR, FAR, FAR, FAR, FAR];
  // o lugar escolhido, cercado de números (mesas coladas), pode ter a etiqueta sobre a borda dos vizinhos: até 4 px para
  // dentro do círculo e, se nem assim couber, onde cobrir menos, longe dos algarismos
  const RIM = 4;
  const DOT = 5.5;        // raio do ponto (mapa inteiro em tela pequena): só a etiqueta do escolhido evita os pontos
  const HALO = 3;         // brilho em volta da etiqueta do escolhido (.hs.sel .hs-v, box-shadow de 3 px)
  const CELL = 48;        // grade de colisão
  let geo = null;         // medidas atuais (refeitas quando a tela muda de tamanho ou a fonte carrega)
  const widths = new Map();
  const probe = el('span', { className: 'hs probe' }, el('i', { textContent: '00' }), el('b', { className: 'hs-v' }));
  const probeTag = probe.lastChild;
  probe.setAttribute('aria-hidden', 'true');
  document.body.append(probe);   // fora de #hotspots: a classe tiny (pontos) não vale para ela
  let needW = true;        // há etiqueta sem largura medida?
  const remeasure = () => { geo = null; widths.clear(); wN.fill(NaN); wS.fill(NaN); needW = true; };
  addEventListener('resize', remeasure);
  document.fonts?.ready.then(remeasure);
  function measure() {
    const one = (sel) => {
      probe.classList.toggle('sel', sel);
      const c = probe.getBoundingClientRect(), t = probeTag.getBoundingClientRect();
      return { r: c.width / 2, dx: t.left - (c.left + c.width / 2), h: t.height };
    };
    const n = one(false), s = one(true);
    // meia caixa dos algarismos de um número ("00"; o do mouse cresce 12%), que nenhuma etiqueta cobre
    probe.classList.remove('sel');
    const range = document.createRange();
    range.selectNodeContents(probe.firstChild);
    const cw = range.getBoundingClientRect().width / 2 * 1.12 + 1, ch = parseFloat(getComputedStyle(probe).fontSize) * 0.37 * 1.12 + 1;
    const W = innerWidth, H = innerHeight, cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1;
    geo = { n, s, cw, ch, W, H, cols, rows, cells: Array.from({ length: cols * rows }, () => []) };
  }
  function tagWidth(text, sel) {
    const k = (sel ? 's' : 'n') + text;
    let w = widths.get(k);
    if (w === undefined) {
      probe.classList.toggle('sel', sel);
      probeTag.textContent = text;
      w = probeTag.getBoundingClientRect().width;
      widths.set(k, w);
    }
    return w;
  }
  // canto de cima à esquerda (rx, ry) da etiqueta de largura w e altura h na posição pos, para o número em x, y; mesma
  // geometria do CSS (.hs[data-t=…] .hs-v): d = do centro do número até a etiqueta; nas quinas ela começa a 2 px da
  // linha do centro
  let rx = 0, ry = 0;
  function rectAt(pos, x, y, w, h, d) {
    rx = pos === 1 ? x + d : pos === 2 ? x - d - w : pos <= 4 ? x - w / 2 : pos <= 6 ? x + 2 : x - 2 - w;
    ry = pos <= 2 ? y - h / 2 : pos === 3 || pos === 5 || pos === 7 ? y + d : y - d - h;
  }
  // células da grade cobertas por um retângulo
  const cellX = (x) => clamp(Math.floor(x / CELL), 0, geo.cols - 1), cellY = (y) => clamp(Math.floor(y / CELL), 0, geo.rows - 1);
  function addToGrid(item, x0, y0, x1, y1) {
    for (let cy = cellY(y0), cy1 = cellY(y1); cy <= cy1; cy++) for (let cx = cellX(x0), cx1 = cellX(x1); cx <= cx1; cx++) geo.cells[cy * geo.cols + cx].push(item);
  }
  // obstáculos de cada número visível: hard = raio do círculo de um número aceso (0: nenhum); dot = raio de um ponto
  // aceso; core = é um número inteiro (aceso ou apagado), cujos algarismos nenhuma etiqueta cobre
  const hard = new Float32Array(N), dot = new Float32Array(N), core = new Uint8Array(N);
  const seen = new Uint32Array(2 * N);   // item já visto nesta consulta (ele pode estar em várias células)
  let stamp = 0;
  // Cabe a etiqueta x0…x1 × y0…y1 do lugar self? Devolve -1 se não cabe, ou quanto ela entra na borda dos vizinhos.
  // e0…e1: o retângulo esticado pelas folgas, só contra os círculos dos outros números. mode 0: nada pode entrar no
  // círculo (com a folga); 1: a etiqueta pode entrar RIM px na borda; 2: pode entrar mais, e a conta diz quanto (nos
  // três, algarismos e outras etiquetas nunca; halo: o brilho em volta da etiqueta do escolhido também não os cobre).
  function cost(self, x0, y0, x1, y1, ex0, ey0, ex1, ey1, mode, halo) {
    const cw = geo.cw + halo, ch = geo.ch + halo;
    let pen = 0;
    if (++stamp === 0xffffffff) { seen.fill(0); stamp = 1; }
    for (let cy = cellY(ey0), cy1 = cellY(ey1); cy <= cy1; cy++) {
      for (let cx = cellX(ex0), cx1 = cellX(ex1); cx <= cx1; cx++) {
        const cell = geo.cells[cy * geo.cols + cx];
        for (let k = 0; k < cell.length; k++) {
          const it = cell[k];
          if (it === self || seen[it] === stamp) continue;
          seen[it] = stamp;
          if (it < N) {
            const x = px[it], y = py[it];
            if (core[it] && x + cw > x0 && x - cw < x1 && y + ch > y0 && y - ch < y1) return -1;
            const r = hard[it] || dot[it];
            if (!r) continue;
            const qx = clamp(x, ex0, ex1) - x, qy = clamp(y, ey0, ey1) - y, d2 = qx * qx + qy * qy;
            const lim = r + GAP - (mode === 1 && hard[it] ? RIM : 0);
            if (d2 >= lim * lim) continue;
            if (mode < 2) return -1;
            pen += lim - Math.sqrt(d2);
          } else {
            const j = it - N;
            if (x0 < tx1[j] + GAP && tx0[j] < x1 + GAP && y0 < ty1[j] + GAP && ty0[j] < y1 + GAP) return -1;
          }
        }
      }
    }
    return pen;
  }
  // Partes fixas da interface por cima do mapa (topo, botões redondos, níveis, painel): etiqueta não entra embaixo delas,
  // nem a de um número escondido sob elas. Medidas só quando mudam de tamanho (ResizeObserver), quando a tela muda ou
  // quando o painel termina de entrar.
  const UI = ['.brand strong', '#map-pick', '#night-chip', '.tabs', '#credit', '#recenter', '#daylight', '#levels', '#panel'].map((q) => $(q)).filter(Boolean);
  const ui = [];   // x0, y0, x1, y1 de cada parte visível
  let uiDirty = true;
  function uiChanged() { uiDirty = true; }
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(uiChanged); UI.forEach((n) => ro.observe(n)); }
  addEventListener('resize', uiChanged);
  UI.forEach((n) => n.addEventListener('transitionend', uiChanged));   // painel e níveis entram deslizando
  function measureUI() {
    ui.length = 0;
    for (const n of UI) {
      if (n.hidden || getComputedStyle(n).visibility === 'hidden') continue;
      const r = n.getBoundingClientRect();
      if (r.width && r.height) ui.push(r.left, r.top, r.right, r.bottom);
    }
    uiDirty = false;
  }
  const underUI = (x0, y0, x1, y1) => {
    for (let k = 0; k < ui.length; k += 4) if (x0 < ui[k + 2] && ui[k] < x1 && y0 < ui[k + 3] && ui[k + 1] < y1) return true;
    return false;
  };
  // Tudo o que pede layout ao navegador vem antes de o quadro escrever as posições dos números (o layout ainda está
  // limpo e a medida sai barata): sonda, interface, largura de textos novos.
  function prepareTags() {
    if (!geo) measure();
    if (uiDirty) measureUI();
    if (needW) { for (let i = 0; i < N; i++) if (tagText[i] && Number.isNaN(wN[i])) wN[i] = tagWidth(tagText[i], false); needW = false; }
    const sel = state.selected ? indexOf.get(state.selected) ?? -1 : -1;
    if (sel >= 0 && tagText[sel] && Number.isNaN(wS[sel])) wS[sel] = tagWidth(tagText[sel], true);
  }
  function layoutTags(tiny) {
    const { W, H, cells } = geo;
    for (let c = 0; c < cells.length; c++) cells[c].length = 0;
    const sel = state.selected ? indexOf.get(state.selected) ?? -1 : -1, hov = state.hover ? indexOf.get(state.hover) ?? -1 : -1;
    const few = hotspotsEl.hasAttribute('data-few');
    const cx = W / 2, cy = H / 2;
    cand.length = 0;
    for (let i = 0; i < N; i++) {
      hard[i] = dot[i] = 0; core[i] = 0;
      if (!vis[i]) continue;
      // número inteiro ou ponto? (as mesmas regras do CSS: #hotspots.tiny …)
      const full = !tiny || i === sel || i === hov || (few && !dimmed[i]);
      let r = geo.n.r;
      if (full) {
        core[i] = 1;
        if (i === sel) r = geo.s.r + 5;      // o escolhido tem um anel de 5 px em volta
        if (!dimmed[i]) hard[i] = r;
      } else if (!dimmed[i]) r = dot[i] = DOT;
      else continue;                         // ponto apagado: não atrapalha ninguém
      addToGrid(i, px[i] - r - GAP, py[i] - r - GAP, px[i] + r + GAP, py[i] + r + GAP);
      if (!tagText[i] || dimmed[i] || (tiny && !few && i !== sel)) continue;
      // número coberto pela interface, mesmo em parte, fica sem etiqueta ("PISTA 0 R$ 2 mil"); o escolhido, só pelo centro
      const u = i === sel ? 0 : geo.n.r;
      if (underUI(px[i] - u, py[i] - u, px[i] + u, py[i] + u)) continue;
      const dx = px[i] - cx, dy = py[i] - cy;
      key[i] = i === sel ? -1 : rank[i] * 1e8 + dx * dx + dy * dy;
      cand.push(i);
    }
    cand.sort(byKey);
    side.fill(0);   // lado novo; o que está no DOM fica em shown
    for (let c = 0; c < cand.length; c++) {
      const i = cand[c], s = i === sel, g = s ? geo.s : geo.n;
      const w = s ? wS[i] : wN[i], h = g.h, x = px[i], y = py[i];
      let pos = 0;
      // 1ª volta com a folga (4 posições; o escolhido, 8); só o escolhido: 2ª sobre a borda, 3ª onde cobrir menos
      for (let round = 0, best = Infinity; round < (s ? 3 : 1) && !pos; round++) {
        for (let p = 1, n = s ? 8 : 4, f = round ? 0 : 1; p <= n; p++) {
          rectAt(p, x, y, w, h, g.dx);
          const x0 = rx, y0 = ry, x1 = rx + w, y1 = ry + h;
          if (x0 < 0 || y0 < 0 || x1 > W || y1 > H || underUI(x0, y0, x1, y1)) continue;
          const pen = cost(i, x0, y0, x1, y1, x0 - FL[p] * f, y0 - FT[p] * f, x1 + FR[p] * f, y1 + FB[p] * f, round, s ? HALO : 0);
          if (pen < 0 || pen >= best) continue;
          if (f && (p === 3 || p === 4) && cost(i, x0, y0, x1, y1, x0 - BAND_L, y0, x1 + BAND_R, y1, 0, 0) < 0) continue;
          best = pen; pos = p;
          if (round < 2) break;
        }
      }
      if (!pos) continue;
      rectAt(pos, x, y, w, h, g.dx);
      tx0[i] = rx; ty0[i] = ry; tx1[i] = rx + w; ty1[i] = ry + h;
      addToGrid(N + i, rx, ry, rx + w, ry + h);
      side[i] = pos;
    }
    for (let i = 0; i < N; i++) {
      if (shown[i] === side[i]) continue;
      shown[i] = side[i];
      // o lado (data-t) fica enquanto a etiqueta apaga; sem ele ela pularia para a direita do número no meio do esmaecer
      if (side[i]) { nodes[i].dataset.t = SIDES[side[i]]; nodes[i].dataset.on = ''; } else delete nodes[i].dataset.on;
    }
  }
  // texto curto no celular (em pé ou deitado): sem o "R$" ("1,5 mil"); com ele cabia metade das etiquetas
  const compactTags = matchMedia('(max-width: 720px), (max-height: 520px)');
  compactTags.addEventListener?.('change', () => labelHotspots());
  // rótulo acessível de cada ponto e etiqueta de valor (mudam com a noite: capacidade e valor)
  function labelHotspots() {
    const n = night(), opts = { symbol: !compactTags.matches };
    places.forEach((p, i) => {
      nodes[i].setAttribute('aria-label', describe(p).aria);
      const t = placeTag(n, p, opts);
      if (t !== tagText[i]) { tagText[i] = t; tagEls[i].textContent = t; wN[i] = wS[i] = NaN; needW = true; }
    });
  }
  const screenPos = new Map();   // id -> {x, y} dos pontos visíveis no último frame
  const scaleRef = (() => {      // dois lugares vizinhos para medir px por metro
    const a = byId.get('M55'), b = byId.get('M56');
    return a && b ? { a: a.id, b: b.id, d: Math.hypot(a.x - b.x, a.z - b.z) } : null;
  })();
  function layoutHotspots() {
    prepareTags();
    screenPos.clear();
    const mapView = state.view === 'map' && !state.viewer;
    let sa = null, sb = null;
    for (let i = 0; i < N; i++) {
      const p = places[i], node = nodes[i];
      const pt = world.project(p.id, mapView ? p.mapOff : undefined);
      if (scaleRef) { if (p.id === scaleRef.a) sa = pt; else if (p.id === scaleRef.b) sb = pt; }
      if (!pt || !pt.visible) { vis[i] = 0; if (node.style.display !== 'none') node.style.display = 'none'; continue; }
      vis[i] = 1; px[i] = pt.x; py[i] = pt.y;
      if (node.style.display) node.style.display = '';
      node.style.transform = `translate3d(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px,0)`;
      screenPos.set(p.id, pt);
    }
    // px por metro medido mesmo com os dois fora da tela (mapa aproximado longe deles: a projeção vale do mesmo jeito)
    if (sa && sb) hotspotsEl.classList.toggle('tiny', Math.hypot(sa.x - sb.x, sa.y - sb.y) / scaleRef.d < 9.5);
    layoutTags(hotspotsEl.classList.contains('tiny'));
  }
  // Lugar sob o ponteiro: primeiro o ponto numerado mais próximo, depois a etiqueta de valor, depois o volume 3D.
  function pickAt(x, y) {
    const reach = hotspotsEl.classList.contains('tiny') ? 11 : 17;
    let best = null, bestD = reach;
    for (const [id, pt] of screenPos) {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestD) { bestD = d; best = id; }
    }
    if (!best) for (let i = 0; i < N; i++) if (side[i] && x >= tx0[i] && x <= tx1[i] && y >= ty0[i] && y <= ty1[i]) return places[i].id;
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
    fillPrice($('#pv-price'), d.price);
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
    // ao lado do número e também da etiqueta de valor dele: por cima dela, o mouse que ia até a etiqueta caía na prévia
    // (o número perdia o destaque e o clique abria a vista 360° em vez de só escolher o lugar)
    const i = indexOf.get(previewId);
    let r = pt.x + 22, l = pt.x - 22;
    if (side[i]) { r = Math.max(r, tx1[i] + 8); l = Math.min(l, tx0[i] - 8); }
    const right = r + w < innerWidth - 12;
    const x = right ? r : l - w;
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
    renderViewerFoot(p);
    fitCanvas();
    flight++;
    world.flyTo(`seat:${id}`, { immediate: true });
    applyLook();
    writeHash();
    if (first) $('#v-close').focus({ preventScroll: true });
  }
  function renderViewerFoot(p) {
    const d = describe(p);
    $('#v-kicker').textContent = `${d.kicker} ${d.number}`;
    $('#v-title').textContent = d.title;
    $('#v-desc').textContent = d.desc;
    fillPrice($('#v-price'), d.price);
    if (booking) $('#v-book').href = bookingUrl(p, night());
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
      listBody.append(el('h3', { textContent: `${KIND_PLURAL[kind]} · ${capacityOf(kind)} pessoas` }));
      for (const p of items) {
        const d = describe(p);
        const row = el('button', { type: 'button', className: 'row' }, el('i'), el('span', { textContent: d.title }), el('em', { textContent: d.level }));
        // com noite: o valor na ponta da linha ("R$ 3.000"; "Consulte" para lugar fora da tabela)
        if (d.price && (d.price.state === 'ok' || (d.price.state === 'ask' && night().table.lugares.length))) {
          row.classList.add('priced');
          row.append(el('b', { textContent: d.price.state === 'ok' ? d.price.value : 'Consulte', className: d.price.state }));
          row.setAttribute('aria-label', d.aria);
        }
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

  // ── agenda e valores da noite ───────────────────────────────────────────
  // capacidade de uma categoria: a da tabela da noite ativa (Mesa 5 em vez de 4) ou a do mapa
  const capacityOf = (kind) => kindCapacity(night(), kind, places, venue.categories[kind].capacity);
  const mapName = (id) => maps?.summary.find((m) => m.id === id)?.name || venue.meta.map;
  // a casa com a distribuição de lugares do mapa da noite (cores e números da tabela)
  const venueOf = (n) => (!maps || n.map === maps.current ? venue : maps.compose(n.map));

  // faixas de números sem quebra no meio: "18 a 20" e "e 18" ficam juntos na mesma linha
  const keepRanges = (s) => s.replace(/(\d+) a (\d+)/g, '$1\u00a0a\u00a0$2').replace(/ e (\d)/g, ' e\u00a0$1');

  // cartões da abertura: as noites que ainda não passaram, em ordem de data
  const datesEl = $('#dates');
  const heroText = $('#hero > p').textContent;   // "Escolha a noite e veja os valores..." (src/index.html)
  function renderAgenda() {
    const list = agenda ? agenda.visible() : [];
    $('#agenda-title').textContent = list.length ? agendaTitle(list) : 'Agenda em breve';
    // sem noites para escolher, o texto da abertura não fala delas
    $('#hero > p').textContent = list.length ? heroText : 'Veja o salão de cima, toque em uma mesa ou lounge e confira a vista do local.';
    $('#agenda').toggleAttribute('data-empty', !list.length);
    // sem noites, "Ver o mapa" vira o botão principal
    $('#cta').className = `btn ${list.length ? 'ghost' : 'solid'}`;
    datesEl.textContent = '';
    for (const n of list) {
      const { dow, day, month } = dayParts(n);
      const card = el('button', { type: 'button', className: 'date' },
        el('span', { className: 'dtop' }, el('span', { textContent: dow }), ...(n.show ? [el('b', { className: 'tag', textContent: 'Show' })] : [])),
        el('span', { className: 'dwhen' }, el('span', { className: 'dd', textContent: day }), el('span', { className: 'mon', textContent: month })),
        el('span', { className: 'ttl', textContent: n.title }));
      card.dataset.date = n.date;
      if (n.show) card.dataset.show = '';
      card.classList.toggle('on', n.date === state.night);
      card.setAttribute('aria-label', `${longDate(n)}: ${n.show ? `show ${n.show}` : `${n.title}, ${n.subtitle.toLowerCase()}`}${n.date === state.night ? ' (noite escolhida)' : ''}`);
      card.addEventListener('click', () => openNight(n.date, { from: card }));
      datesEl.append(card);
    }
    const on = datesEl.querySelector('.date.on');
    if (on) requestAnimationFrame(() => revealCard(on));
  }
  // rola a faixa até o cartão (só ela: a página não rola)
  function revealCard(card) {
    const x = card.offsetLeft - datesEl.offsetLeft, w = datesEl.clientWidth;
    if (x < datesEl.scrollLeft || x + card.offsetWidth > datesEl.scrollLeft + w) datesEl.scrollLeft = x - (w - card.offsetWidth) / 2;
  }
  // roda do mouse rola a faixa de noites para o lado; setas do teclado passam de uma noite para outra
  datesEl.addEventListener('wheel', (e) => {
    if (datesEl.scrollWidth <= datesEl.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    datesEl.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  datesEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const cards = [...datesEl.children], i = cards.indexOf(document.activeElement);
    const next = cards[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, cards.length - 1)];
    if (i > -1 && next) { next.focus({ preventScroll: true }); revealCard(next); e.preventDefault(); }
  });

  // quadro da noite: data, título, abertura e mapa, entrada, mesas/lounges/suíte (cada linha leva ao mapa filtrado)
  const sheet = $('#night');
  const nBody = $('#n-body');
  let sheetReturn = null;   // botão que abriu o quadro (o foco volta para ele)
  // degradê embaixo da lista enquanto há mais para rolar (no iPhone a barra de rolagem só aparece durante o gesto)
  const moreHint = () => nBody.toggleAttribute('data-more', nBody.scrollTop + nBody.clientHeight < nBody.scrollHeight - 4);
  nBody.addEventListener('scroll', moreHint, { passive: true });
  addEventListener('resize', () => { if (state.sheet) moreHint(); });
  function renderSheet(n) {
    $('#n-date').textContent = longDate(n);
    $('#n-tag').hidden = !n.show;
    $('#n-title').textContent = n.title;
    // quadro reaberto pelo chip, no mapa desta mesma noite: o botão só volta ao mapa
    $('#n-go').textContent = state.view === 'map' && state.night === n.date ? 'Voltar ao mapa' : 'Ver mapa desta noite';
    $('#n-meta').textContent = [n.table?.abertura ? `Abertura da casa às ${n.table.abertura}` : n.subtitle, mapName(n.map)].filter(Boolean).join(' · ');
    $('#n-aviso').textContent = n.table ? agenda.aviso : '';
    $('#n-aviso').hidden = !n.table;
    const box = nBody;
    box.textContent = '';
    if (!n.table) {
      box.append(el('div', { className: 'n-soon' }, el('strong', { textContent: 'Valores em breve' }),
        el('p', { textContent: 'Os valores desta noite ainda não foram divulgados.' })));
      return;
    }
    const entry = n.table.entrada;
    if (entry?.itens?.length) {
      const sec = el('section', { className: 'n-sec' }, el('h3', {}, el('span', { textContent: 'Entrada' }), el('em', { textContent: entry.titulo || '' })));
      for (const it of entry.itens) {
        sec.append(el('div', { className: 'n-line' }, el('span', { className: 'n-what', textContent: it.rotulo }),
          el('span', { className: 'n-val n-inline' }, el('b', { textContent: money(it.valor) }), ...(it.consome != null ? [el('small', { textContent: `consome ${money(it.consome)}` })] : []))));
      }
      box.append(sec);
    }
    const rows = tableRows(n, venueOf(n));
    // tabela sem mesas/lounges (a casa só mandou a entrada): nenhum preço inventado
    if (!rows.length) box.append(el('section', { className: 'n-sec' }, el('p', { className: 'n-line n-ask', textContent: 'Mesas, lounges e suíte: consulte a casa' })));
    else {
      const sec = el('section', { className: 'n-sec' }, el('h3', {}, el('span', { textContent: 'Mesas, lounges e suíte' }), el('em', { textContent: 'Toque para ver no mapa' })));
      for (const r of rows) {
        const b = el('button', { type: 'button', className: 'n-line n-row' }, el('i'),
          el('span', { className: 'n-what' }, el('strong', { textContent: r.what }), ...(r.numbers ? [el('small', { textContent: keepRanges(r.numbers) })] : [])),
          el('span', { className: 'n-val' }, el('b', { textContent: r.value }), ...(r.consume ? [el('small', { textContent: r.consume })] : [])));
        b.style.setProperty('--c', r.color);
        b.setAttribute('aria-label', `${r.what}${r.numbers ? `, ${r.numbers.toLowerCase()}` : ''}: ${r.value}${r.consume ? `, ${r.consume}` : ''}. Ver no mapa`);
        b.addEventListener('click', () => enterNight(n.date, r.index));
        sec.append(b);
      }
      box.append(sec);
    }
  }
  function openNight(date, { from = null } = {}) {
    const n = agenda?.find(date);
    if (!n) return false;
    closeMapMenu(); closeList(); hidePreview(true);
    state.sheet = n.date;
    renderSheet(n);
    nBody.scrollTop = 0;
    sheetReturn = from || (document.activeElement !== body ? document.activeElement : null);
    sheet.classList.add('on');
    sheet.setAttribute('aria-hidden', 'false');
    body.dataset.sheet = '';
    moreHint();
    $('#n-close').focus({ preventScroll: true });
    writeHash();
    return true;
  }
  function closeNight({ restore = true } = {}) {
    if (!state.sheet) return;
    const date = state.sheet;
    state.sheet = null;
    sheet.classList.remove('on');
    sheet.setAttribute('aria-hidden', 'true');
    delete body.dataset.sheet;
    // o foco volta ao cartão (ou ao chip) que abriu o quadro; se a agenda foi refeita, ao cartão da mesma noite
    const back = sheetReturn?.isConnected ? sheetReturn : datesEl.querySelector(`[data-date="${date}"]`);
    sheetReturn = null;
    if (restore && back && back.offsetParent !== null) { back.focus({ preventScroll: true }); if (datesEl.contains(back)) revealCard(back); }
    else if (sheet.contains(document.activeElement)) document.activeElement.blur();
    writeHash();
  }
  // foco preso no quadro: Tab e Shift+Tab dão a volta dentro dele
  function trapFocus(e) {
    const items = [...sheet.querySelectorAll('button:not([disabled]), a[href]')].filter((b) => b.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], inside = sheet.contains(document.activeElement);
    if (e.shiftKey && (!inside || document.activeElement === first)) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && (!inside || document.activeElement === last)) { first.focus(); e.preventDefault(); }
  }
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeNight(); });   // toque fora do cartão
  $('#n-close').addEventListener('click', () => closeNight());
  $('#n-go').addEventListener('click', () => { if (state.sheet) enterNight(state.sheet); });
  document.addEventListener('focusin', (e) => { if (state.sheet && !sheet.contains(e.target)) $('#n-close').focus({ preventScroll: true }); });

  // Noite ativa: muda capacidades e valores em todo o mapa. Só vale uma noite do mapa aberto (outra pede a troca de
  // mapa, em enterNight). null tira a noite (volta ao mapa sem preço).
  function setNight(date) {
    const n = date && agenda ? agenda.find(date) : null;
    if (n && maps && n.map !== maps.current) return false;
    const changed = (n ? n.date : null) !== state.night;
    state.night = n ? n.date : null;
    if (changed && state.only) { state.only = null; renderOnly(); }   // o filtro por valor era da outra noite
    renderNightChip(); renderLegend(); applyFilter(); labelHotspots(); renderPanel();
    if (list.classList.contains('on')) renderList($('#list-search').value);
    if (state.viewer) renderViewerFoot(byId.get(state.viewer));
    hidePreview(true);
    datesEl.querySelectorAll('.date').forEach((c) => c.classList.toggle('on', c.dataset.date === state.night));
    writeHash();
    return true;
  }
  // "Ver mapa desta noite" (row: linha da tabela para filtrar). Noite de outro mapa: troca o mapa e volta com ela.
  function enterNight(date, row = null) {
    const n = agenda?.find(date);
    if (!n) return;
    if (maps && n.map !== maps.current) {
      closeNight({ restore: false });
      $('#loader-text').textContent = `Montando o ${mapName(n.map)}…`;
      setView('loading');
      setTimeout(() => maps.switchTo(n.map, { night: n.date, row }), 60);
      return;
    }
    closeNight({ restore: state.view === 'map' });   // já no mapa (quadro aberto pelo chip): o foco volta ao chip
    setNight(n.date);
    const r = row != null ? tableRows(n, venue)[row] : null;
    if (r) setOnly({ ids: new Set(r.ids), label: r.chip });
    if (state.view !== 'map') showMap(); else writeHash();
  }
  // chip da noite no topo, ao lado do seletor de mapa
  function renderNightChip() {
    const n = night();
    $('#night-chip').hidden = !n;
    if (!n) return;
    $('#nc-date').textContent = shortDate(n);
    $('#nc-long').textContent = ` · ${n.title}`;
    $('#nc-short').textContent = n.show ? ' · Show' : '';
    $('#night-open').setAttribute('aria-label', `${longDate(n)}, ${n.title}: ver os valores da noite`);
    $('#night-open').title = `${longDate(n)} · ${n.title}`;
  }
  $('#night-open').addEventListener('click', () => { if (state.night) openNight(state.night, { from: $('#night-open') }); });
  $('#night-clear').addEventListener('click', () => setNight(null));

  // filtro por uma linha da tabela (só os lugares daquele valor acesos), com chip removível no painel
  function setOnly(f) {
    const hadLevel = !!state.level;
    state.only = f;
    if (f) { state.level = null; state.kinds.clear(); }
    renderOnly();
    applyFilter();
    // o nível saiu: a câmera deixa o enquadramento dele (os lugares acesos podem estar em outro nível)
    if (f && hadLevel && state.view === 'map') fly(mapShot(), { duration: 1.5 });
    const p = byId.get(state.selected);
    if (p && !matches(p)) select(null);
  }
  function renderOnly() {
    const chip = $('#only-chip');
    chip.hidden = !state.only;
    hotspotsEl.toggleAttribute('data-few', !!state.only && state.only.ids.size <= 12);
    if (!state.only) return;
    $('span', chip).textContent = state.only.label;
    chip.setAttribute('aria-label', `Mostrando só ${state.only.label}. Mostrar todos os lugares`);
  }
  $('#only-chip').addEventListener('click', () => setOnly(null));

  // ── controles fixos ───────────────────────────────────────────────────
  const levelsEl = $('#levels');
  [{ id: '', label: 'Todos' }, ...[...venue.levels].reverse()].forEach((lv) => {
    const b = el('button', { type: 'button', textContent: lv.label });
    b.dataset.level = lv.id;
    b.addEventListener('click', () => setLevel(lv.id || null));
    levelsEl.append(b);
  });
  const legendEl = $('#legend');
  function renderLegend() {
    legendEl.textContent = '';
    for (const kind of KIND_ORDER) {
      const cat = venue.categories[kind];
      const count = places.filter((p) => p.kind === kind).length;
      if (!cat || !count) continue; // categoria que este mapa não usa (ex.: sofá só no Standard 2 e no Show 3)
      const cap = capacityOf(kind);
      const b = el('button', { type: 'button' }, el('i'), `${cat.label} ${cap}`, el('b', { textContent: `×${count}` }));
      b.style.setProperty('--c', cat.color);
      b.dataset.kind = kind;
      b.setAttribute('aria-label', `${cat.label} para ${cap} pessoas, ${count} no mapa`);
      b.setAttribute('aria-pressed', String(state.kinds.has(kind)));
      b.addEventListener('click', () => toggleKind(kind));
      legendEl.append(b);
    }
  }
  renderLegend();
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
  $('#cta').addEventListener('click', () => { if (state.night) setNight(null); showMap(); });   // mapa sem noite escolhida
  $('#p-view').addEventListener('click', () => { if (state.selected) openViewer(state.selected); });
  $('#p-thumb').addEventListener('click', () => { if (state.selected) openViewer(state.selected); });
  $('#recenter').addEventListener('click', () => { world.mapReset(); fly(mapShot(), { duration: 1.2 }); });

  addEventListener('keydown', (e) => {
    // quadro da noite aberto: Esc fecha, Tab fica dentro dele, os atalhos do mapa (teto, Enter) não valem
    if (state.sheet) {
      if (e.key === 'Escape') { closeNight(); e.preventDefault(); } else if (e.key === 'Tab') trapFocus(e);
      return;
    }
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
  // Noite: #noite=2027-01-08 abre a abertura com o quadro dela; com &entrar, &lugar=, &palco ou &bares, o mapa já com
  // ela. Por isso, no mapa sem lugar escolhido, a noite vai com &entrar.
  function writeHash() {
    if (state.view === 'loading') return;   // início ou troca de mapa: o # do link ainda vale
    const parts = [];
    if (maps && maps.current !== maps.defaultId) parts.push(`mapa=${maps.current}`);
    if (state.view === 'hero') { if (state.sheet) parts.push(`noite=${state.sheet}`); }
    else {
      if (state.night) parts.push(`noite=${state.night}`);
      if (state.view === 'map' && state.selected) parts.push(`lugar=${state.selected}`, ...(state.viewer ? ['vista'] : []));
      else if (state.view === 'scene') parts.push(state.tab);
      else if (state.night) parts.push('entrar');
    }
    const hash = parts.length ? `#${parts.join('&')}` : '';
    if (hash !== location.hash) { try { history.replaceState(null, '', hash || location.pathname + location.search); } catch { /* ambiente sem history */ } }
  }
  function readHash() {
    const t = hashTokens();
    const night = linkNight && agenda?.find(linkNight) ? linkNight : null;   // noite do link (main.js já conferiu)
    const lugar = t.find((x) => /^lugar=[A-Za-z]\d+$/.test(x))?.slice(6).toUpperCase();
    if (lugar && byId.has(lugar)) return { place: lugar, viewer: t.includes('vista'), night };
    const tab = t.find((x) => x === 'palco' || x === 'bares');
    if (tab) return { tab, night };
    return { enter: !!(maps && maps.enter), night };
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
    renderAgenda(); labelHotspots();
    const link = readHash();
    // noite do link: no mapa (lugar, aba ou &entrar) ela já vem ativa; sozinha, abre o quadro dela na abertura
    if (link.night && (link.place || link.tab || link.enter)) {
      setNight(link.night);
      const r = linkRow != null ? tableRows(night(), venue)[linkRow] : null;
      if (r) setOnly({ ids: new Set(r.ids), label: r.chip });
    }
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
      if (link.night) openNight(link.night); else writeHash();   // limpa do # o que não valeu (noite que já passou etc.)
    }
  }

  return {
    start, state, select, openViewer, closeViewer, showMap, showHero, showScene, setLevel, toggleKind, setRoof, setDay, setPeople, openList, closeList,
    openNight, closeNight, setNight, enterNight, setOnly, agenda,
  };
}
