// Arquitetura estática: piso, paredes, plataformas, guarda-corpos, escadas, palco, anel, bares, saídas, teto.
// Tudo é juntado por material (poucas draw calls). Coordenadas: (x, altura, z) em metros.
import * as THREE from 'three';
import { Geo, ccw, inset, pointInPoly, rectPoly, rgb, chamferBox, rng, dedupe } from './util.js';
import { lmUV } from './textures.js';
import { buildFixedRoof, buildLeaves, ROOF } from './roof.js';

export const CEIL = 9.2;      // pé-direito do salão (suposição — o mapa é 2D)
export const CUT = 3.7;       // altura do corte tipo maquete na vista de cima
export const REFLECT_LAYER = 1;

const WARM = rgb(0xffb070), WARM_W = rgb(0xffd9b0), TEAL = rgb(0x39c6e0), AMBER = rgb(0xff9a3c);
const RINGC = [1.0, 0.74, 0.46]; // anel de luz: branco-quente (não compete com as cores de categoria)
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const MQ_V = 0.625, MQ_SIGN_ASPECT = 352 / 2048; // atlas do bar ao lado do palco: estante embaixo (v < MQ_V), letreiro em cima
const SV0 = 0.625; // atlas das placas: SAÍDA na faixa de cima (v ≥ SV0), pictogramas dos banheiros embaixo
const C_RAIL = rgb(0x24262b); // guarda-corpo preto (modelo do cliente)
// Camarote em arquibancada (modelo do cliente): a plataforma indicada é fatiada em patamares, um por lounge, que
// descem em direção ao palco. O patamar onde chega a escada fica na altura nominal do nível; cada patamar mais longe
// do palco sobe `up`, cada um mais perto desce `down`. Só alturas mudam: x,z dos lugares ficam como em venue.json.
export const CAM_TIERS = { platform: 'camarote-arco', up: 0.25, down: 0.15, railMin: 0.5 };
// recorta um polígono pela faixa x0 ≤ x ≤ x1 (Sutherland–Hodgman, um semiplano de cada vez)
function clipX(poly, x, keepGreater) {
  const out = [], ins = (q) => (keepGreater ? q[0] >= x : q[0] <= x);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = ins(a), ib = ins(b);
    if (ia) out.push(a);
    if (ia !== ib) { const t = (x - a[0]) / (b[0] - a[0]); out.push([x, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
const C_DARK = rgb(0x0d0e10), C_DARK2 = rgb(0x17181c), C_METAL = rgb(0x8a8f98), C_BLACKM = rgb(0x26282c), C_BRASS = rgb(0xb08a4a);

function beamBetween(geo, a, b, t, col) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize());
  geo.add(BOX, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(len, t, t)), col);
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CBOX = chamferBox(0.07);
const DISC = new THREE.CircleGeometry(1, 10).rotateX(Math.PI / 2); // olhando para baixo
const BALL = new THREE.SphereGeometry(1, 8, 6);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const mat4 = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

export function buildArch(venue, M) {
  const LH = Object.fromEntries(venue.levels.map((l) => [l.id, l.h]));
  const outline = dedupe(ccw(venue.outline));
  const plats = [];
  for (const p of venue.platforms) {
    const base = { ...p, h: LH[p.level], poly: dedupe(ccw(p.poly)) };
    const ls = p.id !== CAM_TIERS.platform ? [] : venue.places.filter((q) => q.level === p.level && q.poly && pointInPoly(q.x, q.z, base.poly))
      .map((q) => ({ x0: Math.min(...q.poly.map((v) => v[0])), x1: Math.max(...q.poly.map((v) => v[0])) })).sort((a, b) => a.x0 - b.x0);
    if (ls.length < 2) { plats.push(base); continue; }
    // divisórias no meio do vão entre lounges vizinhos; patamar de referência = onde chega a escada do nível
    const div = ls.slice(0, -1).map((l, i) => (l.x1 + ls[i + 1].x0) / 2);
    const st = venue.stairs.find((s) => s.to === p.level || s.ref === p.level), sx = st ? st.x + st.up[0] * (st.w / 2 + 0.4) : ls[0].x0;
    let ref = div.findIndex((d) => sx < d); if (ref < 0) ref = ls.length - 1;
    const hMax = Math.max(...venue.levels.map((l) => l.h)) - 0.15;
    ls.forEach((l, i) => {
      let poly = base.poly;
      if (i > 0) poly = clipX(poly, div[i - 1], true);
      if (i < ls.length - 1) poly = clipX(poly, div[i], false);
      poly = dedupe(poly); if (poly.length < 3) return;
      const h = Math.min(hMax, base.h + (i > ref ? (i - ref) * CAM_TIERS.up : (i - ref) * CAM_TIERS.down));
      plats.push({ ...p, id: `${p.id}:${i}`, tier: true, h, poly });
    });
  }
  const stage = { ...venue.stage, poly: dedupe(ccw(venue.stage.poly)) };
  const platAt = (x, z) => { let h = 0; for (const p of plats) if (p.h > h && pointInPoly(x, z, p.poly)) h = p.h; return h; };
  const floorAt = (x, z) => Math.max(platAt(x, z), pointInPoly(x, z, stage.poly) ? stage.h : 0);
  const inside = (x, z) => pointInPoly(x, z, outline);
  const stairRects = venue.stairs.map((s) => ({ ...s, x0: s.x - s.w / 2, x1: s.x + s.w / 2, z0: s.z - s.d / 2, z1: s.z + s.d / 2 }));
  // boca de escada: borda atravessada por quem sobe/desce (perpendicular ao sentido do lance); as laterais levam guarda-corpo
  const stairMouth = (x, z, ux, uz, m = 0.08) => stairRects.some((s) => !s.down && x > s.x0 - m && x < s.x1 + m && z > s.z0 - m && z < s.z1 + m && Math.abs(ux * s.up[0] + uz * s.up[1]) < 0.5);

  const G = { floor: new Geo(), plat: new Geo(), wall: new Geo(), dark: new Geo(), metal: new Geo(), gloss: new Geo(), emis: new Geo(), glass: new Geo(),
    shelf: new Geo(), onyx: new Geo(), sign: new Geo(), ceil: new Geo(), rigMetal: new Geo(), rigEmis: new Geo(), cap: new Geo(), marquee: new Geo() };
  const beams = [];      // feixes de luz (definição; a malha instanciada fica em fx.js)
  const barStools = [];  // banquetas de bar (instanciadas em places.js)
  const anchors = {};    // âncoras de rótulo: bares e palco
  const uvLM = (x, z) => lmUV(x, z);

  // ------------------------------------------------------------------ piso + nichos fora da parede
  G.floor.flat(outline, 0, true, [1, 1, 1], uvLM);
  const niches = [];
  const nicheOf = (r, kind, h) => {
    // lado do salão = aresta do retângulo mais próxima do contorno
    let best = null;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const t = ((r.x - a[0]) * dx + (r.z - a[1]) * dz) / (L * L); if (t < 0 || t > 1) continue;
      const px = a[0] + dx * t, pz = a[1] + dz * t, dist = Math.hypot(r.x - px, r.z - pz);
      if (!best || dist < best.dist) best = { dist, i, n: [(r.x - px) / dist, (r.z - pz) / dist] };
    }
    const n = Math.abs(best.n[0]) > Math.abs(best.n[1]) ? [Math.sign(best.n[0]), 0] : [0, Math.sign(best.n[1])];
    niches.push({ kind, ref: r, seg: best.i, n, h, x0: r.x - r.w / 2, x1: r.x + r.w / 2, z0: r.z - r.d / 2, z1: r.z + r.d / 2 });
  };
  for (const b of venue.bars) if (!inside(b.x, b.z)) nicheOf(b, 'bar', 3.0);
  for (const e of venue.exits) if (!inside(e.x, e.z)) nicheOf(e, 'exit', 2.9);

  // ------------------------------------------------------------------ paredes (faces só para dentro)
  let perim = 0;
  const TILE = 4.8;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const nx = -uz, nz = ux; // para dentro
    const cuts = niches.filter((n) => n.seg === i).map((n) => {
      const ts = [[n.x0, n.z0], [n.x1, n.z0], [n.x1, n.z1], [n.x0, n.z1]].map(([x, z]) => (x - a[0]) * ux + (z - a[1]) * uz);
      return { t0: Math.max(0.15, Math.min(...ts) + 0.2), t1: Math.min(L - 0.15, Math.max(...ts) - 0.2), h: n.h, niche: n };
    }).sort((p, q) => p.t0 - q.t0);
    for (const c of cuts) { c.niche.a = [a[0] + ux * c.t0, a[1] + uz * c.t0]; c.niche.b = [a[0] + ux * c.t1, a[1] + uz * c.t1]; }
    const steps = Math.max(1, Math.ceil(L / 1.2));
    for (let k = 0; k < steps; k++) {
      const t0 = (k / steps) * L, t1 = ((k + 1) / steps) * L, tm = (t0 + t1) / 2;
      const p0 = [a[0] + ux * t0, a[1] + uz * t0], p1 = [a[0] + ux * t1, a[1] + uz * t1];
      const base = floorAt(a[0] + ux * tm + nx * 0.3, a[1] + uz * tm + nz * 0.3);
      const cut = cuts.find((c) => tm > c.t0 && tm < c.t1);
      const y0 = cut ? cut.h : base;
      const u0 = (perim + t0) / TILE, u1 = (perim + t1) / TILE;
      G.wall.wall(p0, p1, y0, CEIL, true, [1, 1, 1], u0, u1, (y0 - base) / CEIL, (CEIL - base) / CEIL);
    }
    perim += L;
    // filete claro no topo do corte (aparece só na vista de cima; desenha o contorno como no mapa impresso)
    // (avança 8 cm para dentro e fica 1 cm abaixo do corte: cobre a borda serrilhada que o descarte por plano deixa na parede)
    { const yc = CUT - 0.012; G.cap.quad([a[0] + nx * 0.08, yc, a[1] + nz * 0.08], [b[0] + nx * 0.08, yc, b[1] + nz * 0.08], [b[0] - nx * 0.28, yc, b[1] - nz * 0.28], [a[0] - nx * 0.28, yc, a[1] - nz * 0.28]); }
  }

  // ------------------------------------------------------------------ plataformas, LED de borda e guarda-corpo de vidro
  const platTint = { [LH.camarote]: [1, 1, 1], [LH.mezanino]: [0.8, 0.86, 1.02] };
  const railRuns = [];
  for (const p of plats) {
    G.plat.flat(p.poly, p.h, true, platTint[p.h] || [1, 1, 1], uvLM);
    const n = p.poly.length;
    for (let i = 0; i < n; i++) {
      const a = p.poly[i], b = p.poly[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.02) continue;
      const ux = dx / L, uz = dz / L, ox = uz, oz = -ux; // normal para fora (direita de a→b num polígono ccw)
      const steps = Math.max(1, Math.ceil(L / 0.6));
      for (let k = 0; k < steps; k++) {
        const t0 = (k / steps) * L, t1 = ((k + 1) / steps) * L, tm = (t0 + t1) / 2;
        const qx = a[0] + ux * tm + ox * 0.35, qz = a[1] + uz * tm + oz * 0.35;
        if (!inside(qx, qz)) continue;
        const low = platAt(qx, qz); if (low >= p.h - 0.01) continue;
        const p0 = [a[0] + ux * t0, a[1] + uz * t0], p1 = [a[0] + ux * t1, a[1] + uz * t1];
        G.dark.wall(p0, p1, low, p.h, false, C_DARK2);
        // filete de LED logo abaixo da borda
        const e0 = [p0[0] + ox * 0.012, p0[1] + oz * 0.012], e1 = [p1[0] + ox * 0.012, p1[1] + oz * 0.012];
        G.emis.wall(e0, e1, p.h - 0.11, p.h - 0.04, false, mul(WARM, 3.4));
        if (stairMouth(qx, qz, ux, uz)) continue; // boca de escada: sem guarda-corpo
        if (p.tier && p.h - low < CAM_TIERS.railMin) continue; // degrau entre patamares da arquibancada: sem guarda-corpo
        // guarda-corpo preto (montantes + corrimão + barra intermediária), como no modelo do cliente
        const g0 = [p0[0] - ox * 0.06, p0[1] - oz * 0.06], g1 = [p1[0] - ox * 0.06, p1[1] - oz * 0.06];
        beamBetween(G.dark, [g0[0], p.h + 1.05, g0[1]], [g1[0], p.h + 1.05, g1[1]], 0.065, C_RAIL);
        beamBetween(G.dark, [g0[0], p.h + 0.56, g0[1]], [g1[0], p.h + 0.56, g1[1]], 0.03, C_RAIL);
        beamBetween(G.dark, [g0[0], p.h + 0.1, g0[1]], [g1[0], p.h + 0.1, g1[1]], 0.03, C_RAIL);
        if (k % 2 === 0) beamBetween(G.dark, [g0[0], p.h, g0[1]], [g0[0], p.h + 1.05, g0[1]], 0.05, C_RAIL);
        if (k === steps - 1) beamBetween(G.dark, [g1[0], p.h, g1[1]], [g1[0], p.h + 1.05, g1[1]], 0.05, C_RAIL);
        railRuns.push([g0, g1, p.h]);
      }
    }
  }

  // ------------------------------------------------------------------ escadas (degraus maciços com LED no espelho)
  for (const s of stairRects) {
    if (s.down) { // escada que DESCE para o subsolo (banheiro): poço escuro no piso, degraus sumindo, guarda-corpo em volta
      const h = LH[s.from], aX = Math.abs(s.up[0]) > 0.5, run = aX ? s.w : s.d, width = aX ? s.d : s.w, RED = rgb(0xc0271c);
      G.emis.flat(rectPoly(s.x, s.z, s.w - 0.1, s.d - 0.1), h + 0.012, true, [0.004, 0.004, 0.005]);
      const n = 9;
      for (let i = 0; i < n; i++) { // filetes de LED dos degraus, cada vez mais fracos e estreitos conforme descem
        const t = i / (n - 1), off = run / 2 - 0.25 - t * (run - 0.6), k = 1 - t * 0.85, wv = (width - 0.3) * (1 - t * 0.35);
        const cx = s.x - (aX ? s.up[0] * off : 0), cz = s.z - (aX ? 0 : s.up[1] * off);
        G.emis.flat(rectPoly(cx, cz, aX ? 0.05 : wv, aX ? wv : 0.05), h + 0.016, true, mul(WARM, 2.2 * k * k));
      }
      // guarda-corpo vermelho nos dois lados e no fundo; a boca (lado oposto a up) fica livre
      const ex = aX ? s.up[0] : 0, ez = aX ? 0 : s.up[1], sxn = aX ? 0 : 1, szn = aX ? 1 : 0;
      const far = [s.x + ex * run / 2, s.z + ez * run / 2], near = [s.x - ex * run / 2, s.z - ez * run / 2], hw = width / 2;
      const runs = [[[near[0] + sxn * hw, near[1] + szn * hw], [far[0] + sxn * hw, far[1] + szn * hw]], [[near[0] - sxn * hw, near[1] - szn * hw], [far[0] - sxn * hw, far[1] - szn * hw]],
        [[far[0] + sxn * hw, far[1] + szn * hw], [far[0] - sxn * hw, far[1] - szn * hw]]];
      for (const [p, q] of runs) {
        for (const hh of [1.0, 0.55]) beamBetween(G.gloss, [p[0], h + hh, p[1]], [q[0], h + hh, q[1]], 0.05, RED);
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]), nP = Math.max(1, Math.round(L / 1.3));
        for (let k = 0; k <= nP; k++) { const t = k / nP, px = p[0] + (q[0] - p[0]) * t, pz = p[1] + (q[1] - p[1]) * t; beamBetween(G.gloss, [px, h, pz], [px, h + 1.0, pz], 0.045, RED); }
      }
      G.emis.flat(rectPoly(near[0] - ex * 0.32, near[1] - ez * 0.32, aX ? 0.4 : width - 0.2, aX ? width - 0.2 : 0.4), h + 0.014, true, mul(rgb(0xffc400), 0.42));
      if (aX) { // pictogramas dos banheiros no fundo do poço (lidos na vista de cima)
        const y = h + 0.02, px = far[0] - ex * 0.85;
        [-0.5, 0.5].forEach((dz, k) => G.sign.quad([px - 0.4, y, s.z + dz + 0.5], [px + 0.4, y, s.z + dz + 0.5], [px + 0.4, y, s.z + dz - 0.5], [px - 0.4, y, s.z + dz - 0.5], [0.7, 0.7, 0.7],
          [[k * 0.5, 0], [k * 0.5 + 0.5, 0], [k * 0.5 + 0.5, SV0 - 0.01], [k * 0.5, SV0 - 0.01]]));
      }
      continue;
    }
    const h0 = LH[s.from], h1 = LH[s.to], dh = h1 - h0, nSteps = Math.round(dh / 0.171);
    const alongX = Math.abs(s.up[0]) > 0.5, run = alongX ? s.w : s.d, width = alongX ? s.d : s.w, tread = run / nSteps;
    for (let i = 0; i < nSteps; i++) {
      const top = h0 + ((i + 1) * dh) / nSteps;
      // o degrau i começa no lado "baixo" (oposto a up)
      const off = -run / 2 + tread * (i + 0.5);
      const cx = s.x + (alongX ? s.up[0] * off : 0), cz = s.z + (alongX ? 0 : s.up[1] * off);
      G.dark.box(cx, (h0 + top) / 2, cz, alongX ? tread : width, top - h0, alongX ? width : tread, C_DARK2);
      const lx = cx - (alongX ? s.up[0] * (tread / 2 + 0.006) : 0), lz = cz - (alongX ? 0 : s.up[1] * (tread / 2 + 0.006));
      G.emis.box(lx, top - 0.025, lz, alongX ? 0.012 : width - 0.1, 0.022, alongX ? width - 0.1 : 0.012, mul(WARM, 2.6));
    }
    // corrimãos tubulares vermelhos dos dois lados (como no modelo do cliente), acompanhando a inclinação
    const RED = rgb(0xc0271c);
    for (const side of [-1, 1]) {
      const off = side * (width / 2 - 0.06);
      const lo = alongX ? [s.x - s.up[0] * run / 2, s.z + off] : [s.x + off, s.z - s.up[1] * run / 2];
      const hi = alongX ? [s.x + s.up[0] * run / 2, s.z + off] : [s.x + off, s.z + s.up[1] * run / 2];
      for (const hh of [0.95, 0.55]) beamBetween(G.gloss, [lo[0], h0 + hh + 0.12, lo[1]], [hi[0], h1 + hh, hi[1]], 0.05, RED);
      const nP = Math.max(2, Math.round(run / 1.3));
      for (let k = 0; k <= nP; k++) { const t = k / nP, px = lo[0] + (hi[0] - lo[0]) * t, pz = lo[1] + (hi[1] - lo[1]) * t, py = h0 + dh * t; beamBetween(G.gloss, [px, py + (k ? 0 : 0.1), pz], [px, py + 0.95 + 0.12 * (1 - t), pz], 0.045, RED); }
    }
    // faixas táteis amarelas no início e no fim do lance
    const YEL = mul(rgb(0xffc400), 0.42);
    for (const [sg, hh] of [[-1, h0], [1, h1]]) {
      const c = run / 2 + 0.32, cx = s.x + (alongX ? s.up[0] * sg * c : 0), cz = s.z + (alongX ? 0 : s.up[1] * sg * c);
      G.emis.flat(rectPoly(cx, cz, alongX ? 0.4 : width - 0.2, alongX ? width - 0.2 : 0.4), hh + 0.014, true, YEL);
    }
  }

  // ------------------------------------------------------------------ palco
  {
    const sp = stage.poly, h = stage.h, zs = sp.map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs), xs = sp.map((p) => p[0]), xBack = Math.min(...xs), xFront = Math.max(...xs);
    G.gloss.flat(sp, h, true, rgb(0x08090b));
    for (let i = 0; i < sp.length; i++) {
      const a = sp[i], b = sp[(i + 1) % sp.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const ox = dz / L, oz = -dx / L;
      if (!inside(mx + ox * 0.4, mz + oz * 0.4) || platAt(mx + ox * 0.4, mz + oz * 0.4) >= h - 0.4) continue;
      G.dark.wall(a, b, 0, h, false, C_DARK);
      const e0 = [a[0] + ox * 0.012, a[1] + oz * 0.012], e1 = [b[0] + ox * 0.012, b[1] + oz * 0.012];
      G.emis.wall(e0, e1, h - 0.1, h - 0.035, false, mul(TEAL, 4.2));
      G.emis.wall(e0, e1, 0.03, 0.07, false, mul(TEAL, 1.6));
    }
    const zc = (z0 + z1) / 2, zw = z1 - z0;
    // moldura do telão e coxias
    const sy0 = h + 0.75, sy1 = 7.55, szA = z0 + 0.9, szB = z1 - 0.9, sx = xBack + 0.22;
    G.dark.box(sx - 0.08, (sy0 + sy1) / 2, zc, 0.12, sy1 - sy0 + 0.3, szB - szA + 0.3, C_DARK);
    const wingTop = 8.05; // as coxias ficam sob o furo do teto: param abaixo dele
    G.dark.box(xBack + 1.3, (h + wingTop) / 2, z0 + 0.1, 2.6, wingTop - h, 0.2, rgb(0x08080a));
    G.dark.box(xBack + 1.3, (h + wingTop) / 2, z1 - 0.1, 2.6, wingTop - h, 0.2, rgb(0x08080a));
    for (const zz of [z0 + 0.1, z1 - 0.1]) G.dark.flat(rectPoly(xBack + 1.3, zz, 2.58, 0.18), CUT - 0.02, true, rgb(0x15171b)); // tampas que o corte de maquete revela
    anchors.screen = { x: sx, y0: sy0, y1: sy1, z0: szA, z1: szB };
    anchors.stage = new THREE.Vector3(stage.focus[0] - 2.2, h + 2.9, stage.focus[1]);
    // cabine do DJ
    const bx = xBack + 4.4;
    G.dark.add(CBOX, mat4(bx, h + 0.2, zc, 2.4, 0.4, 5.4), C_DARK2);
    G.dark.add(CBOX, mat4(bx + 0.55, h + 0.95, zc, 0.9, 1.1, 3.6), C_DARK);
    G.gloss.box(bx + 0.55, h + 1.52, zc, 1.0, 0.05, 3.7, rgb(0x0a0a0c));
    for (let k = 0; k < 5; k++) G.emis.box(bx + 1.012, h + 0.62 + k * 0.17, zc, 0.012, 0.035, 3.3 - k * 0.1, mul(k % 2 ? TEAL : rgb(0xff4fb8), 3.2));
    for (const dz of [-0.9, 0, 0.9]) G.dark.add(CBOX, mat4(bx + 0.5, h + 1.6, zc + dz, 0.5, 0.1, 0.55), rgb(0x1a1b1f));
    // pórtico de luz do palco (apoiado no chão: o teto acima do palco é a abertura retrátil, não há onde pendurar)
    const tx = xFront - 1.3, ty = 7.55;
    truss(G.rigMetal, [tx, ty, z0 - 0.6], [tx, ty, z1 + 0.6], 0.5, rgb(0x3a3d43));
    for (const zz of [z0 - 0.55, z1 + 0.55]) { const fy = floorAt(tx, zz); for (const ox of [-0.16, 0.16]) beamBetween(G.rigMetal, [tx + ox, fy, zz], [tx + ox, ty + 0.5, zz], 0.07, C_BLACKM); for (let yy = fy + 0.6; yy < ty; yy += 1.2) beamBetween(G.rigMetal, [tx - 0.16, yy, zz], [tx + 0.16, yy + 0.6, zz], 0.035, C_BLACKM); }
    // poucas cabeças móveis, coloridas e suaves (magenta / ciano / âmbar): nada de branco
    const HEADS = [[1.0, 0.25, 0.72], [0.2, 0.78, 1.0], [1.0, 0.6, 0.22], [1.0, 0.6, 0.22], [0.2, 0.78, 1.0], [1.0, 0.25, 0.72]], nH = HEADS.length;
    for (let k = 0; k < nH; k++) {
      const z = z0 + 1.2 + ((zw - 2.4) * k) / (nH - 1), hc = HEADS[k];
      G.rigMetal.add(CBOX, mat4(tx, ty - 0.48, z, 0.34, 0.42, 0.34), C_DARK2);
      G.rigEmis.add(DISC, mat4(tx + 0.02, ty - 0.7, z, 0.12, 1, 0.12), mul(hc, 5.5));
      const f = (k - (nH - 1) / 2) / ((nH - 1) / 2);
      beams.push({ origin: [tx, ty - 0.7, z], dir: [0.82, -0.4, f * 0.46], len: 22, radius: 1.35, color: hc, k: 0.2,
        sway: { ax: 0.1, ay: 0.14, az: 0.26, sp: 0.09 + 0.011 * k, ph: k * 1.7 } });
    }
    // contraluz atrás da cabine: dois feixes magenta subindo (com o teto aberto, somem no céu)
    for (const k of [1, 3]) {
      const z = z0 + 2 + ((zw - 4) * k) / 4, f = (k - 2) / 2;
      G.dark.add(CBOX, mat4(xBack + 1.0, h + 0.25, z, 0.4, 0.5, 0.4), C_DARK2);
      G.emis.add(DISC, mat4(xBack + 1.0, h + 0.52, z, 0.13, -1, 0.13), mul(rgb(0xff4fb8), 5));
      beams.push({ origin: [xBack + 1.0, h + 0.5, z], dir: [0.5, 0.82, f * 0.34], len: 12, radius: 0.8, color: [1.0, 0.3, 0.72], k: 0.2, sway: { ax: 0.12, ay: 0, az: 0.24, sp: 0.07 + 0.01 * k, ph: 2 + k * 1.3 } });
    }
    // line arrays (presos ao pórtico)
    for (const zz of [z0 + 0.3, z1 - 0.3]) {
      for (let k = 0; k < 7; k++) {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(xFront - 0.5 - k * 0.035, 7.1 - k * 0.37, zz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.04 - k * 0.045), new THREE.Vector3(0.62, 0.34, 1.0));
        G.rigMetal.add(CBOX, m, rgb(0x0b0b0d));
      }
      beamBetween(G.rigMetal, [xFront - 0.5, 7.3, zz], [tx, ty + 0.25, zz], 0.05, C_BLACKM);
    }
  }

  // ------------------------------------------------------------------ blocos (apoio, bastidor)
  for (const b of venue.blocks) {
    const h0 = LH[b.level], top = b.level === 'pista' ? 5.2 : h0 + 2.7;
    G.dark.add(CBOX, mat4(b.x, (h0 + top) / 2, b.z, b.w, top - h0, b.d), rgb(0x101114));
    { // filete quente em volta (só o perímetro: uma caixa cheia aparecia como laje clara quando o corte de maquete abria o bloco)
      const r = rectPoly(b.x, b.z, b.w + 0.03, b.d + 0.03);
      for (let i = 0; i < 4; i++) beamBetween(G.emis, [r[i][0], top - 0.25, r[i][1]], [r[(i + 1) % 4][0], top - 0.25, r[(i + 1) % 4][1]], 0.03, mul(WARM, 1.6));
    }
    if (top > CUT) G.dark.flat(rectPoly(b.x, b.z, b.w - 0.02, b.d - 0.02), CUT - 0.02, true, rgb(0x15171b)); // tampa que o corte revela
  }

  // ------------------------------------------------------------------ círculo: traço fino no piso (como no mapa impresso)
  // O círculo é a projeção da abertura do teto retrátil; no piso fica só o traço, discreto e quente.
  const R = venue.ring;
  {
    const N = 240, da = (Math.PI * 2) / N, rm = (R.rIn + R.rOut) / 2;
    const outIn = inset(outline, 0.5);
    for (let i = 0; i < N; i++) {
      const a0 = i * da, a1 = a0 + da, am = a0 + da / 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const mx = R.x + Math.cos(am) * rm, mz = R.z + Math.sin(am) * rm;
      if (!(pointInPoly(mx, mz, outIn) && platAt(mx, mz) === 0 && !pointInPoly(mx, mz, stage.poly))) continue;
      const ring = (r0, r1, col, y) => G.emis.quad([R.x + c0 * r0, y, R.z + s0 * r0], [R.x + c0 * r1, y, R.z + s0 * r1], [R.x + c1 * r1, y, R.z + s1 * r1], [R.x + c1 * r0, y, R.z + s1 * r0], col);
      ring(R.rOut, R.rIn, mul(RINGC, 0.035), 0.006);
      ring(R.rIn + 0.05, R.rIn, mul(RINGC, 1.5), 0.009);
      ring(R.rOut, R.rOut - 0.05, mul(RINGC, 1.5), 0.009);
    }
  }

  // ------------------------------------------------------------------ teto: fixo com furo + aro, treliças e poucos embutidos quentes
  {
    const bb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const [x, z] of outline) { bb.x0 = Math.min(bb.x0, x); bb.x1 = Math.max(bb.x1, x); bb.z0 = Math.min(bb.z0, z); bb.z1 = Math.max(bb.z1, z); }
    buildFixedRoof(G, R, bb, CEIL);
    const span = (x) => { let a = null, b = null; for (let z = -24; z <= 24; z += 0.25) if (inside(x, z)) { if (a === null) a = z; b = z; } return a === null ? null : [a + 0.3, b - 0.3]; };
    const keep = R.rOut + 0.7; // as treliças param antes do aro
    for (const x of [-27, -17, -7, 3, 13, 22.5, 29]) {
      const s = span(x); if (!s) continue;
      const dx = Math.abs(x - R.x), c = dx < keep ? Math.sqrt(keep * keep - dx * dx) : -1;
      const segs = c < 0 ? [s] : [[s[0], Math.min(s[1], R.z - c)], [Math.max(s[0], R.z + c), s[1]]];
      for (const [a, b] of segs) if (b - a > 1.5) truss(G.rigMetal, [x, CEIL - 0.75, a], [x, CEIL - 0.75, b], 0.55, C_BLACKM);
    }
    const rnd = rng(4), outPin = inset(outline, 1.2);
    for (let x = -30; x < 32; x += 6.4) for (let z = -20; z < 22; z += 6.4) {
      const px = x + (rnd() - 0.5) * 0.8, pz = z + (rnd() - 0.5) * 0.8;
      if (!pointInPoly(px, pz, outPin) || Math.hypot(px - R.x, pz - R.z) < R.rOut + 1.2) continue;
      G.rigEmis.add(DISC, mat4(px, CEIL - 0.03, pz, 0.07, 1, 0.07), mul(WARM, 2.2 + rnd() * 1.2));
    }
  }

  // ------------------------------------------------------------------ bares
  const pendant = (x, y, z, top) => {
    G.emis.add(BALL, mat4(x, y, z, 0.085, 0.11, 0.085), mul(rgb(0xffc27a), 6.5));
    G.metal.add(CYL, mat4(x, y + 0.13, z, 0.11, 0.07, 0.11), C_BRASS);
    beamBetween(G.metal, [x, y + 0.16, z], [x, top, z], 0.012, C_BLACKM);
  };
  // Balcão reto: c = centro, t = direção do comprimento, f = direção para o público; len/dep/h0
  // estilo: 'onyx' (escuro com frente de ônix), 'light' (ilha central: balcão claro, como no modelo do cliente) ou
  // 'white' (bar ao lado do palco, foto do cliente: branco liso banhado de ciano frio, sem banquetas, com pilhas de copos)
  const CYAN = rgb(0x35d6ee);
  const counter = (cx, cz, tx, tz, fx, fz, len, h0, stools = true, style = 'onyx') => {
    const ry = Math.atan2(-tz, tx);
    const a = [cx - tx * (len / 2 - 0.05) + fx * 0.318, cz - tz * (len / 2 - 0.05) + fz * 0.318], b = [cx + tx * (len / 2 - 0.05) + fx * 0.318, cz + tz * (len / 2 - 0.05) + fz * 0.318];
    const left = (-tz * fx + tx * fz) > 0; // wall(left=true) olha para a esquerda de a→b = (−tz, tx)
    if (style === 'white') {
      const H = 1.16;
      G.dark.add(CBOX, mat4(cx, h0 + H / 2, cz, len, H, 0.62, ry), rgb(0x8d9a9e));
      G.gloss.add(CBOX, mat4(cx + fx * 0.04, h0 + H + 0.035, cz + fz * 0.04, len + 0.08, 0.07, 0.8, ry), rgb(0xc9d2d4));
      // frente branca lisa acesa de ciano (mais clara em cima) + rodapé recuado escuro com fita ciano
      G.emis.wall(a, b, h0 + 0.14, h0 + H - 0.02, left, [0.13, 0.42, 0.48]);
      G.emis.wall([a[0] + fx * 0.006, a[1] + fz * 0.006], [b[0] + fx * 0.006, b[1] + fz * 0.006], h0 + H - 0.05, h0 + H - 0.02, left, mul(CYAN, 1.5));
      G.dark.wall(a, b, h0, h0 + 0.14, left, rgb(0x050607));
      G.emis.wall([a[0] + fx * 0.004, a[1] + fz * 0.004], [b[0] + fx * 0.004, b[1] + fz * 0.004], h0 + 0.1, h0 + 0.14, left, mul(CYAN, 2.2));
      // pilhas de copos transparentes e azuis em cima do balcão
      const rnd = rng(77), yT = h0 + H + 0.07;
      for (const [t0, n, blue] of [[-0.44, 9, false], [-0.31, 6, true], [-0.12, 5, false], [0.06, 7, false], [0.2, 5, true], [0.4, 4, false]]) {
        for (let k = 0; k < n; k++) {
          const t = t0 * len + (k % 5) * 0.095, d = -0.14 + Math.floor(k / 5) * 0.11 + (rnd() - 0.5) * 0.02, hh = 0.12 + rnd() * 0.2;
          G.gloss.add(CYL, mat4(cx + tx * t + fx * d, yT + hh / 2, cz + tz * t + fz * d, 0.036, hh, 0.036), blue ? [0.03, 0.2, 0.75] : [0.62, 0.7, 0.74]);
        }
      }
      return;
    }
    const light = style === 'light';
    G.dark.add(CBOX, mat4(cx, h0 + 0.53, cz, len, 1.06, 0.62, ry), light ? rgb(0x8a857d) : C_DARK);
    (light ? G.dark : G.gloss).add(CBOX, mat4(cx + fx * 0.06, h0 + 1.1, cz + fz * 0.06, len + 0.1, 0.07, 0.86, ry), light ? rgb(0xd2cbbd) : rgb(0x0a0a0c)); // ilha: tampo claro fosco (lê claro sob a luz do bar)
    // frente de ônix: a face olha para f
    G.onyx.wall(a, b, h0 + 0.1, h0 + 1.0, left, [1, 1, 1], 0, len / 3.2, 0, 1);
    const e0 = [a[0] + fx * 0.11, a[1] + fz * 0.11], e1 = [b[0] + fx * 0.11, b[1] + fz * 0.11];
    G.emis.wall(e0, e1, h0 + 1.03, h0 + 1.06, left, mul(AMBER, 3.5));
    G.emis.wall([a[0] + fx * 0.004, a[1] + fz * 0.004], [b[0] + fx * 0.004, b[1] + fz * 0.004], h0 + 0.02, h0 + 0.07, left, mul(AMBER, 2.4));
    beamBetween(G.metal, [a[0] + fx * 0.25, h0 + 0.24, a[1] + fz * 0.25], [b[0] + fx * 0.25, h0 + 0.24, b[1] + fz * 0.25], 0.035, C_BRASS); // apoio de pé
    if (light) { // lado de dentro (de quem atende): prateleira baixa de garrafas retroiluminada, vista através do vão
      const i0 = [a[0] - fx * 0.64, a[1] - fz * 0.64], i1 = [b[0] - fx * 0.64, b[1] - fz * 0.64];
      G.shelf.wall(i0, i1, h0 + 0.12, h0 + 0.98, !left, [1, 1, 1], 0, Math.max(1, Math.round(len / 4.5)), 0.34, 1);
    }
    if (false && stools) { /* pedido do cliente: nenhum bar tem banqueta */ const n = Math.floor((len - 0.6) / 1.05); for (let k = 0; k < n; k++) { const t = (k - (n - 1) / 2) * 1.05; barStools.push({ x: cx + tx * t + fx * 0.78, z: cz + tz * t + fz * 0.78, h: h0, lx: cx + tx * t + fx * 0.3, lz: cz + tz * t + fz * 0.3 }); } }
  };
  const shelfWall = (a, b, y0, y1, left) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); G.shelf.wall(a, b, y0, y1, left, [1, 1, 1], 0, Math.max(1, Math.round(L / 4.5)), 0, 1); };
  for (const b of venue.bars) {
    const h0 = LH[b.level];
    if (b.island) {
      // ilha (modelo do cliente): anel de balcão claro com vão livre no meio + pórtico de luz
      const hw = b.w / 2, hd = b.d / 2, inw = 0.45;
      counter(b.x - hw + inw, b.z, 0, 1, -1, 0, b.d - 0.1, h0, true, 'light');
      counter(b.x + hw - inw, b.z, 0, 1, 1, 0, b.d - 0.1, h0, true, 'light');
      counter(b.x, b.z - hd + inw, 1, 0, 0, -1, b.w - 1.5, h0, true, 'light');
      counter(b.x, b.z + hd - inw, 1, 0, 0, 1, b.w - 1.5, h0, true, 'light');
      const yc = h0 + 3.55, fr = rectPoly(b.x, b.z, b.w - 0.9, b.d - 0.9), fi = rectPoly(b.x, b.z, b.w - 1.3, b.d - 1.3);
      for (let i = 0; i < 4; i++) {
        const p = fr[i], q = fr[(i + 1) % 4], pi = fi[i], qi = fi[(i + 1) % 4];
        beamBetween(G.metal, [p[0], yc, p[1]], [q[0], yc, q[1]], 0.16, C_BLACKM);
        beamBetween(G.emis, [pi[0], yc - 0.1, pi[1]], [qi[0], yc - 0.1, qi[1]], 0.05, mul(rgb(0xffb060), 4.2));
        beamBetween(G.metal, [p[0], yc, p[1]], [p[0], CEIL, p[1]], 0.03, C_BLACKM);
      }
      for (const sx of [-1, 1]) for (let z = b.z - hd + 1.3; z <= b.z + hd - 1.2; z += 1.55) pendant(b.x + sx * (hw - 0.5), h0 + 2.5 + 0.12 * Math.sin(z * 2.1), z, yc);
      anchors[b.id] = new THREE.Vector3(b.x, h0 + 3.0, b.z);
      anchors[b.id + ':info'] = { island: true, x: b.x, z: b.z, w: b.w, d: b.d, h: h0 };
      continue;
    }
    // bar de parede: descobre de que lado está o fundo (fora do contorno)
    const alongX = b.w >= b.d, len = alongX ? b.w : b.d, dep = alongX ? b.d : b.w;
    const tx = alongX ? 1 : 0, tz = alongX ? 0 : 1;
    let bn = [-tz, tx]; // candidato a normal do fundo
    const niche = niches.find((n) => n.ref === b);
    if (niche) bn = niche.n; else if (inside(b.x + bn[0] * (dep / 2 + 0.6), b.z + bn[1] * (dep / 2 + 0.6))) bn = [-bn[0], -bn[1]];
    const fx = -bn[0], fz = -bn[1];
    const bcx = b.x + bn[0] * (dep / 2 - 0.07), bcz = b.z + bn[1] * (dep / 2 - 0.07);
    const a = [bcx - tx * (len / 2 - 0.2), bcz - tz * (len / 2 - 0.2)], c = [bcx + tx * (len / 2 - 0.2), bcz + tz * (len / 2 - 0.2)];
    const left = (-tz * fx + tx * fz) > 0;
    if (niche) { // bar ao lado do palco: estante escura de nichos com fundo âmbar (metade de baixo do atlas)
      G.marquee.wall(a, c, h0 + 0.95, h0 + niche.h - 0.08, left, [1, 1, 1], 0, 1, 0, MQ_V);
    } else shelfWall(a, c, h0 + 1.0, h0 + 2.7, left);
    G.dark.add(CBOX, mat4(b.x + bn[0] * (dep / 2 - 0.32), h0 + 0.48, b.z + bn[1] * (dep / 2 - 0.32), alongX ? len - 0.3 : 0.5, 0.96, alongX ? 0.5 : len - 0.3), C_DARK);
    const fcx = b.x + fx * (dep / 2 - 0.42), fcz = b.z + fz * (dep / 2 - 0.42);
    counter(fcx, fcz, tx, tz, fx, fz, len - 0.5, h0, !niche, niche ? 'white' : 'onyx');
    const top = niche ? niche.h : h0 + 3.3;
    if (!niche) for (let t = -len / 2 + 1; t <= len / 2 - 0.9; t += 1.5) pendant(fcx + tx * t + fx * 0.05, h0 + 2.15, fcz + tz * t + fz * 0.05, top);
    else {
      // letreiro "#BRILHA JK" (letras-caixa vermelhas com lâmpadas) pendurado sobre o balcão, de frente para o salão
      const sl = Math.min(len - 0.6, 7.0), sh = sl * MQ_SIGN_ASPECT, sy = niche.h + 0.12, px = fcx + fx * 0.75, pz = fcz + fz * 0.75;
      G.marquee.wall([px - tx * sl / 2, pz - tz * sl / 2], [px + tx * sl / 2, pz + tz * sl / 2], sy, sy + sh, left, [1, 1, 1], 0, 1, MQ_V + 0.01, 1);
      for (const t of [-0.42, -0.14, 0.14, 0.42]) beamBetween(G.metal, [px + tx * sl * t - fx * 0.03, sy + sh * 0.5, pz + tz * sl * t - fz * 0.03], [px + tx * sl * t - fx * 0.03, CEIL, pz + tz * sl * t - fz * 0.03], 0.02, C_BLACKM);
      // forro escuro do nicho com embutidos quentes
      for (let t = -len / 2 + 0.9; t <= len / 2 - 0.8; t += 1.5) G.emis.add(DISC, mat4(b.x + tx * t, niche.h - 0.012, b.z + tz * t, 0.07, 1, 0.07), mul(WARM, 2.6));
    }
    if (!niche) { // sanca de luz acima das prateleiras
      G.emis.wall([a[0] + fx * 0.02, a[1] + fz * 0.02], [c[0] + fx * 0.02, c[1] + fz * 0.02], h0 + 2.78, h0 + 2.84, left, mul(AMBER, 3.2));
    }
    anchors[b.id] = new THREE.Vector3(b.x + fx * 0.3, h0 + 2.75, b.z + fz * 0.3);
    anchors[b.id + ':info'] = { island: false, x: b.x, z: b.z, w: b.w, d: b.d, h: h0, f: [fx, fz], t: [tx, tz], len, sign: !!niche };
  }

  // ------------------------------------------------------------------ nichos (bar do fundo, saída oeste): caixa para fora da parede
  for (const n of niches) {
    const r = [[n.x0, n.z0], [n.x1, n.z0], [n.x1, n.z1], [n.x0, n.z1]]; // ccw? conferido por ccw()
    const poly = ccw(r);
    G.floor.flat(poly, 0.001, true, [1, 1, 1], uvLM);
    G.dark.flat(poly, n.h, false, rgb(0x060606));
    const green = n.kind === 'exit';
    for (let i = 0; i < 4; i++) {
      const a = poly[i], b = poly[(i + 1) % 4], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const ox = (b[1] - a[1]), oz = -(b[0] - a[0]), ol = Math.hypot(ox, oz);
      const facesHall = (ox / ol) * n.n[0] + (oz / ol) * n.n[1] < -0.5;
      if (facesHall) continue;
      G.dark.wall(a, b, 0, n.h, true, green ? rgb(0x0c1712) : rgb(0x0b0b0c));
      const isBack = (ox / ol) * n.n[0] + (oz / ol) * n.n[1] > 0.5;
      if (green && isBack) {
        // duas portas com placa "SAÍDA"
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, ix = -n.n[0], iz = -n.n[1];
        for (const t of [0.22, 0.78]) {
          const cx = a[0] + ux * L * t + ix * 0.03, cz = a[1] + uz * L * t + iz * 0.03;
          const d0 = [cx - ux * 0.85, cz - uz * 0.85], d1 = [cx + ux * 0.85, cz + uz * 0.85];
          G.dark.wall(d0, d1, 0, 2.2, true, rgb(0x1b2420));
          G.emis.wall([d0[0] + ix * 0.01, d0[1] + iz * 0.01], [d1[0] + ix * 0.01, d1[1] + iz * 0.01], 2.2, 2.24, true, mul(rgb(0x2bff9a), 2.2));
          const s0 = [cx - ux * 0.42 + ix * 0.04, cz - uz * 0.42 + iz * 0.04], s1 = [cx + ux * 0.42 + ix * 0.04, cz + uz * 0.42 + iz * 0.04];
          G.sign.wall(s0, s1, 2.34, 2.34 + 0.315, true, [1, 1, 1], 0, 1, SV0, 1);
        }
      }
    }
    if (green) {
      // placa também no lintel, do lado do salão
      const mx = (n.a[0] + n.b[0]) / 2, mz = (n.a[1] + n.b[1]) / 2, ux = n.b[0] - n.a[0], uz = n.b[1] - n.a[1], L = Math.hypot(ux, uz), ix = -n.n[0], iz = -n.n[1];
      const s0 = [mx - (ux / L) * 0.5 + ix * 0.03, mz - (uz / L) * 0.5 + iz * 0.03], s1 = [mx + (ux / L) * 0.5 + ix * 0.03, mz + (uz / L) * 0.5 + iz * 0.03];
      G.sign.wall(s0, s1, n.h + 0.18, n.h + 0.18 + 0.375, true, [1, 1, 1], 0, 1, SV0, 1);
      G.emis.wall([n.a[0] + ix * 0.02, n.a[1] + iz * 0.02], [n.b[0] + ix * 0.02, n.b[1] + iz * 0.02], n.h - 0.06, n.h, true, mul(rgb(0x2bff9a), 1.5));
    }
  }
  // Faixa da saída norte (mezanino, parede do fundo, no alto da escada), conforme o modelo do cliente: bloco dos
  // banheiros com duas portas marrons e pictogramas grandes em contorno laranja; entre o bar e os banheiros, dois vãos
  // e a porta de saída com moldura preta e faixa amarela no piso.
  const restrooms = (e) => {
    const st = stairRects.find((q) => q.to === e.level) || { x0: e.x, x1: e.x + e.w / 2 };
    const h0 = LH[e.level], xa = e.x - e.w / 2, zw = e.z - e.d / 2 - 0.14; // zw = parede do fundo
    let xb = e.x + e.w / 2 + 0.1; while (inside(xb + 0.05, zw + 0.5) && xb < e.x + e.w) xb += 0.05; // encosta na parede lateral
    const bx0 = xb - 3.6, zf = st.z0 !== undefined ? st.z0 - 1.6 : zw + 2.5, top = h0 + 4.5; // volume alto, de frente para o alto da escada
    const zq = zw + 0.5, topW = h0 + 3.0; // volume mais baixo da parede dos vãos
    const C_BOX = rgb(0x26272c), C_WALL = rgb(0x1d1e22), FRAME = rgb(0x030304);
    // --- volume dos banheiros
    G.dark.box((bx0 + xb) / 2, (h0 + top) / 2, (zw + zf) / 2, xb - bx0, top - h0, zf - zw, C_BOX);
    G.dark.flat(rectPoly((bx0 + xb) / 2, (zw + zf) / 2, xb - bx0 - 0.02, zf - zw - 0.02), CUT - 0.02, true, rgb(0x15171b)); // tampa que o corte revela
    G.emis.wall([bx0, zf + 0.012], [xb, zf + 0.012], top - 0.1, top - 0.06, true, mul(WARM, 1.3));
    G.emis.wall([bx0 - 0.012, zf], [bx0 - 0.012, zq], top - 0.1, top - 0.06, false, mul(WARM, 1.3));
    const dw = 0.92, dh = 2.1, bw = xb - bx0, cxs = [bx0 + bw * 0.27, bx0 + bw * 0.7];
    cxs.forEach((cx, k) => {
      // pictograma grande em contorno âmbar (a cabeça passa por cima da porta), discreto
      G.sign.wall([cx - 0.9, zf + 0.012], [cx + 0.9, zf + 0.012], h0 + 0.04, h0 + 0.04 + 2.4, true, [0.42, 0.42, 0.42], k * 0.5, k * 0.5 + 0.5, 0, SV0 - 0.01);
      // porta marrom (cor própria, para ler como marrom na penumbra), com almofadas e puxador
      G.dark.box(cx, h0 + dh / 2, zf + 0.03, dw + 0.1, dh + 0.05, 0.04, rgb(0x1c0d08));
      G.emis.wall([cx - dw / 2, zf + 0.055], [cx + dw / 2, zf + 0.055], h0 + 0.02, h0 + dh, true, [0.105, 0.042, 0.024]);
      for (const [y0, y1] of [[0.18, 0.95], [1.08, 1.92]]) G.emis.wall([cx - dw / 2 + 0.12, zf + 0.058], [cx + dw / 2 - 0.12, zf + 0.058], h0 + y0, h0 + y1, true, [0.135, 0.056, 0.032]);
      G.metal.box(cx + dw / 2 - 0.09, h0 + 1.02, zf + 0.075, 0.03, 0.18, 0.03, C_BRASS);
    });
    // marca na tampa (só aparece na vista de cima): os dois pictogramas
    { const y = CUT - 0.012, zc = (zw + zf) / 2;
      cxs.forEach((cx, k) => G.sign.quad([cx - 0.55, y, zc + 0.95], [cx + 0.55, y, zc + 0.95], [cx + 0.55, y, zc - 0.95], [cx - 0.55, y, zc - 0.95], [0.6, 0.6, 0.6],
        [[k * 0.5, 0], [k * 0.5 + 0.5, 0], [k * 0.5 + 0.5, SV0 - 0.01], [k * 0.5, SV0 - 0.01]])); }
    // --- parede entre o bar e os banheiros (volume mais baixo): porta de moldura preta junto ao bar + dois vãos
    G.dark.box((xa + bx0) / 2, (h0 + topW) / 2, (zw + zq) / 2, bx0 - xa, topW - h0, zq - zw, C_WALL);
    G.dark.flat(rectPoly((xa + bx0) / 2, (zw + zq) / 2, bx0 - xa - 0.02, zq - zw - 0.02), CUT - 0.02, true, rgb(0x15171b));
    G.emis.wall([xa, zq + 0.012], [bx0, zq + 0.012], topW - 0.1, topW - 0.06, true, mul(WARM, 1.1));
    const span = bx0 - xa, zs = zq + 0.012;
    const frame = (cx, w, y0, y1, t) => { for (const [x0, x1, a, b] of [[-w / 2 - t, -w / 2, y0, y1 + t], [w / 2, w / 2 + t, y0, y1 + t], [-w / 2 - t, w / 2 + t, y1, y1 + t], [-w / 2 - t, w / 2 + t, y0 - (y0 > 0.01 ? t : 0), y0]]) if (b > a) G.dark.box(cx + (x0 + x1) / 2, h0 + (a + b) / 2, zs + 0.02, x1 - x0, b - a, 0.06, FRAME); };
    const dx = xa + span * 0.17, ww = Math.min(1.45, span * 0.3); // fumódromo: porta de entrada + duas janelas largas
    G.emis.wall([dx - 0.47, zs], [dx + 0.47, zs], h0, h0 + 2.15, true, [0.012, 0.016, 0.02]); // porta de saída (fumódromo)
    frame(dx, 0.94, 0, 2.15, 0.09);
    G.sign.wall([dx - 0.42, zs + 0.03], [dx + 0.42, zs + 0.03], h0 + 2.36, h0 + 2.36 + 0.315, true, [1, 1, 1], 0, 1, SV0, 1);
    G.emis.flat(rectPoly(dx, zs + 0.45, 1.3, 0.3), h0 + 0.012, true, mul(rgb(0xffc400), 0.5)); // faixa amarela no piso
    for (const t of [0.52, 0.83]) {
      const cx = xa + span * t;
      G.emis.wall([cx - ww / 2, zs], [cx + ww / 2, zs], h0 + 0.95, h0 + 2.2, true, [0.035, 0.08, 0.125]); // vão envidraçado: brilho frio de fora
      frame(cx, ww, 0.95, 2.2, 0.06);
    }
  };

  // saídas dentro do contorno: portas na parede mais próxima
  for (const e of venue.exits) {
    if (!inside(e.x, e.z)) continue;
    if (e.dir[0] === 0 && e.dir[1] === -1 && e.w > 7) { restrooms(e); continue; }
    const h0 = LH[e.level], alongX = e.w >= e.d, len = alongX ? e.w : e.d, dep = alongX ? e.d : e.w;
    const wx = e.x + e.dir[0] * (dep / 2 + 0.02), wz = e.z + e.dir[1] * (dep / 2 + 0.02); // junto à parede
    const tx = alongX ? 1 : 0, tz = alongX ? 0 : 1, ix = -e.dir[0], iz = -e.dir[1];
    const left = (-tz * ix + tx * iz) > 0;
    for (const t of [-0.36, 0.36]) {
      const cx = wx + tx * len * t + ix * 0.05, cz = wz + tz * len * t + iz * 0.05;
      const d0 = [cx - tx * 0.85, cz - tz * 0.85], d1 = [cx + tx * 0.85, cz + tz * 0.85];
      G.dark.wall(d0, d1, h0, h0 + 2.2, left, rgb(0x1b2420));
      G.emis.wall([d0[0] + ix * 0.01, d0[1] + iz * 0.01], [d1[0] + ix * 0.01, d1[1] + iz * 0.01], h0 + 2.2, h0 + 2.24, left, mul(rgb(0x2bff9a), 2.2));
      const s0 = [cx - tx * 0.42 + ix * 0.02, cz - tz * 0.42 + iz * 0.02], s1 = [cx + tx * 0.42 + ix * 0.02, cz + tz * 0.42 + iz * 0.02];
      G.sign.wall(left ? s0 : s1, left ? s1 : s0, h0 + 2.34, h0 + 2.34 + 0.315, true, [1, 1, 1], 0, 1, SV0, 1);
    }
  }

  // ------------------------------------------------------------------ malhas (finalize() é chamado depois de places.js)
  const group = new THREE.Group(), rig = new THREE.Group(), ceilG = new THREE.Group();
  const out = { G, group, rig, ceilG, ring: R, beams, barStools, anchors, platAt, floorAt, inside, outline, plats, stage, LH, railRuns, niches, meshes: null };
  out.finalize = () => {
  const mesh = (geo, material, parent, reflect = false, order = 0) => {
    if (!geo.count) return null;
    const m = new THREE.Mesh(geo.build(), material); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order;
    if (reflect) m.layers.enable(REFLECT_LAYER);
    parent.add(m); return m;
  };
  const meshes = {
    floor: mesh(G.floor, M.floor, group), plat: mesh(G.plat, M.plat, group, true), wall: mesh(G.wall, M.wall, group, true),
    dark: mesh(G.dark, M.dark, group, true), metal: mesh(G.metal, M.metal, group), gloss: mesh(G.gloss, M.gloss, group, true),
    emis: mesh(G.emis, M.emis, group, true), shelf: mesh(G.shelf, M.shelf, group, true), onyx: mesh(G.onyx, M.onyx, group, true),
    sign: mesh(G.sign, M.sign, group, true), marquee: mesh(G.marquee, M.marquee, group, true), glass: mesh(G.glass, M.glass, group, false, 5), cap: mesh(G.cap, M.cap, group, false, 6),
    ceil: mesh(G.ceil, M.ceil, ceilG, true), rigMetal: mesh(G.rigMetal, M.metal, rig), rigEmis: mesh(G.rigEmis, M.emis, rig, true),
  };
  // folhas do teto retrátil: uma malha só, deslocada no shader (uRoofShift)
  const leaves = new THREE.Mesh(buildLeaves(R, CEIL), M.roof); leaves.frustumCulled = false; leaves.matrixAutoUpdate = false; leaves.layers.enable(REFLECT_LAYER); rig.add(leaves);
  meshes.leaves = leaves;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), M.ground);
  { // uv do chão externo no mesmo espaço do mapa de luz (fora da faixa fica preto: borda preta + clamp)
    const p = ground.geometry.attributes.position, uv = ground.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) { const [u, v] = lmUV(p.getX(i), p.getZ(i)); uv.setXY(i, u, v); }
  }
  ground.position.y = -0.04; ground.frustumCulled = false; group.add(ground);
  group.add(ceilG, rig);
  out.meshes = meshes;
  };
  return out;
}

// Treliça plana (duas cordas + ziguezague) entre dois pontos.
function truss(geo, a, b, h, col) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), n = Math.max(2, Math.round(L / 1.1));
  const at = (t, dy) => { const p = A.clone().lerp(B, t); return [p.x, p.y + dy, p.z]; };
  beamBetween(geo, at(0, 0), at(1, 0), 0.07, col); beamBetween(geo, at(0, h), at(1, h), 0.07, col);
  for (let i = 0; i < n; i++) { beamBetween(geo, at(i / n, 0), at((i + 0.5) / n, h), 0.04, col); beamBetween(geo, at((i + 0.5) / n, h), at((i + 1) / n, 0), 0.04, col); }
}
