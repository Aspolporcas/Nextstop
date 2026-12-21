// Arquitetura estática: piso, paredes, plataformas, guarda-corpos, escadas, palco, anel, bares, saídas, teto.
// Tudo é juntado por material (poucas draw calls). Coordenadas: (x, altura, z) em metros.
import * as THREE from 'three';
import { Geo, ccw, inset, pointInPoly, rectPoly, rgb, chamferBox, rng, dedupe } from './util.js';
import { lmUV } from './textures.js';
import { buildFixedRoof, buildAroChord, buildDome, ROOF } from './roof.js';
import { buildBares } from './bares.js';

export const CEIL = 6.4;      // pé-direito do salão: forro preto liso na altura do topo do tambor do teto retrátil (maquete,
                              // medido por calibração de câmera: pé do tambor a ~5,35 m, vermelho até ~6,75 m; antes 9,2)
export const CUT = 3.7;       // altura do corte tipo maquete na vista de cima
export const GROUND_Y = -1.2; // chão da cidade, fora do prédio (rua e calçada da fachada ficam logo acima: fachada.js)
// Marcas no uv do material brilhante (M.gloss não usa textura; fora de 0..1 nenhuma outra peça cai aí), lidas em materials.js:
export const CHECKER_UV = [2, 0]; // casas brancas do xadrez do palco (esmaecem no mapa)
export const INOX_UV = [3, 0];    // tubos de inox do corrimão (à noite pegam um brilho da cor da cena, como no vídeo v4_1)
// e no material aceso (M.emis), u = 5: peças que o mapa esmaece (linha vermelha do piso do camarote, teto.js)
export const MAP_FADE_UV = [5, 0];
export const REFLECT_LAYER = 1;

const WARM = rgb(0xffb070), WARM_W = rgb(0xffd9b0), TEAL = rgb(0x39c6e0), AMBER = rgb(0xff9a3c);
const RINGC = [1.0, 0.74, 0.46]; // anel de luz: branco-quente (não compete com as cores de categoria)
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const SV0 = 0.625; // atlas das placas: SAÍDA na faixa de cima (v ≥ SV0), pictogramas dos banheiros embaixo
const C_RAIL = rgb(0x24262b); // guarda-corpo preto (modelo do cliente)
const RAIL_H = 1.05, RAIL_T = 0.14; // murinho do guarda-corpo dos camarotes: altura (cintura) e espessura
const C_CAP = rgb(0x74746f), CAP_T = 0.025, CAP_O = 0.015; // tampa de alumínio fosco do murinho (maquete): espessura e aba para cada lado
// Camarote em arquibancada (modelo do cliente): a plataforma indicada é fatiada em patamares, um por lounge, que
// descem em direção ao palco. O patamar onde chega a escada fica na altura nominal do nível; cada patamar mais longe
// do palco sobe `up`, cada um mais perto desce `down`. Só alturas mudam: x,z dos lugares ficam como em venue.json.
// Cliente (vídeo da casa funcionando): dois pilares pretos do piso ao teto no meio do salão, na borda do teto retrátil,
// alinhados com as pontas do palco — com as mangueiras de LED do forro descendo por eles (teto.js). Ficam no mapa para
// mostrar que podem tapar a vista.
export const PILARES = [{ x: -7.0, z: -0.34 }, { x: -7.0, z: 11.16 }], PILAR_W = 0.7; // mesmos valores de venue.json "pillars" (usados no texto dos lugares)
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
// idem para a faixa z0 ≤ z ≤ z1 (usado no xadrez do palco)
function clipZ(poly, z, keepGreater) {
  const out = [], ins = (q) => (keepGreater ? q[1] >= z : q[1] <= z);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = ins(a), ib = ins(b);
    if (ia) out.push(a);
    if (ia !== ib) { const t = (z - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, z]); }
  }
  return out;
}
const C_DARK = rgb(0x0d0e10), C_DARK2 = rgb(0x17181c), C_METAL = rgb(0x8a8f98), C_BLACKM = rgb(0x26282c), C_BRASS = rgb(0xb08a4a);
const INOX = [0.3, 0.31, 0.325]; // inox claro do corrimão das escadas (no material brilhante: o metálico puro só refletia o
                                  // ambiente escuro e o tubo sumia à noite)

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
// tubo redondo de raio r entre dois pontos (corrimão de inox das escadas), marcado com INOX_UV
function tubeBetween(geo, a, b, r, col) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length(), v0 = geo.count;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  geo.add(CYL, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r)), col);
  for (let i = v0; i < geo.count; i++) { geo.uv[i * 2] = INOX_UV[0]; geo.uv[i * 2 + 1] = INOX_UV[1]; }
}
const mat4 = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

export function buildArch(venue, M) {
  const LH = Object.fromEntries(venue.levels.map((l) => [l.id, l.h]));
  const outline = dedupe(ccw(venue.outline));
  const plats = [];
  for (const p of venue.platforms) {
    const base = { ...p, h: p.h ?? LH[p.level], poly: dedupe(ccw(p.poly)) }; // p.h: patamar com altura própria (Lounge 17)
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
  // trechos de testeira com a fita âmbar sob o lábio: [p0, p1, normal x, normal z, piso de baixo, topo] (teto.js banha a
  // testeira e o piso com luz aditiva a partir daqui)
  const edgeRuns = [];
  const EDGE_LED = mul(rgb(0xff9a2a), 3.0); // fita âmbar quente sob o lábio da borda (vídeos v1_29, v3_44)
  for (const p of plats) {
    G.plat.flat(p.poly, p.h, true, platTint[p.h] || [1, 1, 1], uvLM);
    const n = p.poly.length;
    // aresta i e se o trecho k dela leva murinho (mesma regra do laço abaixo): a tampa olha o vizinho para fechar a quina
    const E = (i) => { i = (i + n) % n; const a = p.poly[i], b = p.poly[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, steps: Math.max(1, Math.ceil(L / 0.6)) }; };
    const hasRail = (e, k) => {
      const tm = ((k + 0.5) / e.steps) * e.L, ox = e.uz, oz = -e.ux, qx = e.a[0] + e.ux * tm + ox * 0.35, qz = e.a[1] + e.uz * tm + oz * 0.35;
      if (e.L < 0.02 || !inside(qx, qz)) return false;
      const low = platAt(qx, qz); if (low >= p.h - 0.01 || stairMouth(qx, qz, e.ux, e.uz)) return false;
      return !(p.tier && p.h - low < CAM_TIERS.railMin);
    };
    // ponto da esquadria na quina entre e1 e e2, deslocado d para dentro (d < 0: para fora); null se a quina é aguda demais
    const miter = (e1, e2, d) => { const n1 = [-e1.uz, e1.ux], n2 = [-e2.uz, e2.ux], c = 1 + n1[0] * n2[0] + n1[1] * n2[1]; return c < 0.35 ? null : [e2.a[0] + d * (n1[0] + n2[0]) / c, e2.a[1] + d * (n1[1] + n2[1]) / c]; };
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
        // lábio da borda (4 cm para fora, 6 cm de altura) com a fita de LED âmbar escondida embaixo dele
        const l0 = [p0[0] + ox * 0.04, p0[1] + oz * 0.04], l1 = [p1[0] + ox * 0.04, p1[1] + oz * 0.04];
        G.dark.wall(l0, l1, p.h - 0.06, p.h, false, C_DARK2);
        G.dark.quad([p0[0], p.h - 0.06, p0[1]], [l0[0], p.h - 0.06, l0[1]], [l1[0], p.h - 0.06, l1[1]], [p1[0], p.h - 0.06, p1[1]], C_DARK2); // fundo (olha para baixo)
        G.dark.quad([p0[0], p.h + 0.001, p0[1]], [p1[0], p.h + 0.001, p1[1]], [l1[0], p.h + 0.001, l1[1]], [l0[0], p.h + 0.001, l0[1]], C_DARK2); // topo
        const e0 = [p0[0] + ox * 0.014, p0[1] + oz * 0.014], e1 = [p1[0] + ox * 0.014, p1[1] + oz * 0.014];
        G.emis.wall(e0, e1, p.h - 0.095, p.h - 0.062, false, EDGE_LED);
        edgeRuns.push([p0, p1, ox, oz, low, p.h]);
        if (stairMouth(qx, qz, ux, uz)) continue; // boca de escada: sem guarda-corpo
        if (p.tier && p.h - low < CAM_TIERS.railMin) continue; // degrau entre patamares da arquibancada: sem guarda-corpo
        // guarda-corpo dos camarotes (cliente): murinho preto MACIÇO até a cintura, não vazado — face de fora alinhada com
        // a testeira, 14 cm de espessura e cabeceiras nas pontas de cada trecho; em cima, a tampa de alumínio fosco da
        // maquete (2,5 cm, com 1,5 cm de aba para cada lado, dentro dos 1,05 m), que desenha a linha do murinho no escuro
        const yT = p.h + RAIL_H - CAP_T, i0 = [p0[0] - ox * RAIL_T, p0[1] - oz * RAIL_T], i1 = [p1[0] - ox * RAIL_T, p1[1] - oz * RAIL_T];
        G.dark.wall(p0, p1, p.h, yT, false, C_DARK2);  // face de fora (continua a testeira)
        G.dark.wall(i1, i0, p.h, yT, false, C_RAIL);   // face de dentro (lado do camarote)
        G.dark.wall(i0, p0, p.h, yT, false, C_RAIL);   // cabeceiras (ficam escondidas entre trechos vizinhos)
        G.dark.wall(p1, i1, p.h, yT, false, C_RAIL);
        const yC = yT + CAP_T, kI = RAIL_T + CAP_O, Y = (q, y) => [q[0], y, q[1]];
        let c0 = [p0[0] + ox * CAP_O, p0[1] + oz * CAP_O], c1 = [p1[0] + ox * CAP_O, p1[1] + oz * CAP_O];
        let d0 = [p0[0] - ox * kI, p0[1] - oz * kI], d1 = [p1[0] - ox * kI, p1[1] - oz * kI];
        // quina com murinho dos dois lados: tampa em esquadria (sem fresta em V nas quinas para fora nem dente nas para dentro)
        if (k === 0) { const ep = E(i - 1), ec = E(i); if (ep.L >= 0.02 && hasRail(ep, ep.steps - 1)) { const m = miter(ep, ec, kI), o = miter(ep, ec, -CAP_O); if (m && o) { d0 = m; c0 = o; } } }
        if (k === steps - 1) { const ec = E(i), en = E(i + 1); if (en.L >= 0.02 && hasRail(en, 0)) { const m = miter(ec, en, kI), o = miter(ec, en, -CAP_O); if (m && o) { d1 = m; c1 = o; } } }
        G.dark.quad(Y(c0, yC), Y(d0, yC), Y(d1, yC), Y(c1, yC), C_CAP); // tampo
        G.dark.wall(c0, c1, yT, yC, false, C_CAP); G.dark.wall(d1, d0, yT, yC, false, C_CAP); // bordas de fora e de dentro
        G.dark.wall(d0, c0, yT, yC, false, C_CAP); G.dark.wall(c1, d1, yT, yC, false, C_CAP); // pontas
        G.dark.quad(Y(c1, yT), Y(d1, yT), Y(d0, yT), Y(c0, yT), C_CAP); // embaixo (aparece só nas abas)
        const g0 = [p0[0] - ox * 0.06, p0[1] - oz * 0.06], g1 = [p1[0] - ox * 0.06, p1[1] - oz * 0.06];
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
      // guarda-corpo nos dois lados e no fundo (tubo duplo de inox, montantes vermelhos); a boca (lado oposto a up) fica livre
      const ex = aX ? s.up[0] : 0, ez = aX ? 0 : s.up[1], sxn = aX ? 0 : 1, szn = aX ? 1 : 0;
      const far = [s.x + ex * run / 2, s.z + ez * run / 2], near = [s.x - ex * run / 2, s.z - ez * run / 2], hw = width / 2;
      const runs = [[[near[0] + sxn * hw, near[1] + szn * hw], [far[0] + sxn * hw, far[1] + szn * hw]], [[near[0] - sxn * hw, near[1] - szn * hw], [far[0] - sxn * hw, far[1] - szn * hw]],
        [[far[0] + sxn * hw, far[1] + szn * hw], [far[0] - sxn * hw, far[1] - szn * hw]]];
      for (const [p, q] of runs) {
        for (const hh of [1.0, 0.55]) tubeBetween(G.gloss, [p[0], h + hh, p[1]], [q[0], h + hh, q[1]], 0.024, INOX);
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
    const h0 = LH[s.from], h1 = s.h1 ?? LH[s.to], dh = h1 - h0, nSteps = Math.round(dh / 0.171);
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
    // corrimão dos dois lados acompanhando a inclinação (vídeo v4_1): tubo duplo de inox claro; só os montantes são vermelhos.
    // Escada larga (a grande, escada-a: maquete 35–36 s, casa v1 f_014): um terceiro corrimão igual no eixo do lance
    const RED = rgb(0xc0271c);
    for (const side of width > 3 ? [-1, 0, 1] : [-1, 1]) {
      const off = side * (width / 2 - 0.06);
      const lo = alongX ? [s.x - s.up[0] * run / 2, s.z + off] : [s.x + off, s.z - s.up[1] * run / 2];
      const hi = alongX ? [s.x + s.up[0] * run / 2, s.z + off] : [s.x + off, s.z + s.up[1] * run / 2];
      for (const hh of [0.95, 0.55]) tubeBetween(G.gloss, [lo[0], h0 + hh + 0.12, lo[1]], [hi[0], h1 + hh, hi[1]], 0.024, INOX);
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
    // piso do palco em xadrez preto e branco (vídeos v2_36, v3_42): casas de 0,6 m; as brancas são um cinza contido
    // (o palco leva a luz principal: branco puro estourava na vista de cima e no iPhone), recortadas pelo contorno.
    // O material brilhante não usa textura: u = 2 nas casas brancas marca para o shader esmaecê-las no mapa (materials.js)
    { const S = 0.6, WHITE = [0.13, 0.13, 0.135], zm = (z0 + z1) / 2, chk = () => CHECKER_UV;
      for (let i = Math.floor((xBack - xFront) / S) - 1; i * S + xFront < xFront + S; i++) for (let j = Math.floor((z0 - zm) / S) - 1; zm + j * S < z1 + S; j++) {
        if ((i + j) & 1) continue;
        const cx0 = xFront + i * S, cz0 = zm + j * S;
        let q = clipX(sp, cx0, true); q = clipX(q, cx0 + S, false); q = clipZ(q, cz0, true); q = clipZ(q, cz0 + S, false);
        q = dedupe(q, 0.005); if (q.length >= 3) G.gloss.flat(q, h + 0.003, true, WHITE, chk);
      } }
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
    // moldura do telão e coxias. Telão da maquete: proporção 2:1 (7,0 × 3,4 m) com o topo encostado logo abaixo do pé do
    // tambor do teto retrátil (yAro = CEIL − COLLAR_DROP; nesse azimute o tambor passa ~0,6 m atrás da parede do fundo).
    // A moldura preta desce até o tablado (o telão fica apoiado nele): a base da imagem a h + 0,3 sai de trás da cabine
    // do DJ vista da pista
    const yAro = CEIL - ROOF.COLLAR_DROP, SCR_W = 7.0, SCR_H = 3.4;
    const sy1 = yAro - 0.15, sy0 = sy1 - SCR_H, szA = zc - SCR_W / 2, szB = zc + SCR_W / 2, sx = xBack + 0.22;
    G.dark.box(sx - 0.08, (h + sy1 + 0.1) / 2, zc, 0.12, sy1 + 0.1 - h, szB - szA + 0.3, C_DARK);
    const wingTop = yAro - 0.1; // as coxias cruzam o anel do teto retrátil: param logo abaixo do pé do tambor
    G.dark.box(xBack + 1.3, (h + wingTop) / 2, z0 + 0.1, 2.6, wingTop - h, 0.2, rgb(0x08080a));
    G.dark.box(xBack + 1.3, (h + wingTop) / 2, z1 - 0.1, 2.6, wingTop - h, 0.2, rgb(0x08080a));
    for (const zz of [z0 + 0.1, z1 - 0.1]) G.dark.flat(rectPoly(xBack + 1.3, zz, 2.58, 0.18), CUT - 0.02, true, rgb(0x15171b)); // tampas que o corte de maquete revela
    anchors.screen = { x: sx, y0: sy0, y1: sy1, z0: szA, z1: szB };
    anchors.stage = new THREE.Vector3(stage.focus[0] - 2.2, h + 2.9, stage.focus[1]);
    // cabine do DJ (mesma posição). Na maquete ela fica na pista e o painel amarelo tapa só o pé do telão; aqui ela fica no
    // tablado, 5,2 m à frente do telão: tudo o que sobe acima do tablado tapa, vista da pista, a mesma altura do telão e
    // mais um pouco. Por isso é baixa: praticável de DJ_RIS, tampo a DJ_TOP do tablado e frente de DJ_W (painel ≈ 0,7 da
    // largura do telão, como na maquete)
    const bx = xBack + 4.4, DJ_RIS = 0.1, DJ_TOP = 1.0, DJ_W = 5.0;
    G.dark.add(CBOX, mat4(bx, h + DJ_RIS / 2, zc, 2.4, DJ_RIS, DJ_W + 0.4), C_DARK2);
    G.dark.add(CBOX, mat4(bx + 0.55, h + (DJ_RIS + DJ_TOP - 0.05) / 2, zc, 0.9, DJ_TOP - 0.05 - DJ_RIS, DJ_W), C_DARK);
    G.gloss.box(bx + 0.55, h + DJ_TOP - 0.025, zc, 1.0, 0.05, DJ_W + 0.1, rgb(0x0a0a0c));
    anchors.dj = { x: bx + 1.0, y0: h + DJ_RIS + 0.05, y1: h + DJ_TOP - 0.1, z: zc, w: DJ_W - 0.06 }; // frente da cabine: painel amarelo com o logotipo (teto.js)
    for (const dz of [-0.9, 0, 0.9]) G.dark.add(CBOX, mat4(bx + 0.5, h + DJ_TOP + 0.04, zc + dz, 0.5, 0.08, 0.55), rgb(0x1a1b1f));
    // pórtico de luz do palco (apoiado no chão: o teto acima do palco é a abertura retrátil, não há onde pendurar). Fica
    // inteiro dentro do anel, com o topo da treliça (ty + 0,5) logo abaixo do pé do tambor, emoldurando o telão
    const tx = xFront - 1.3, ty = yAro - 0.55;
    truss(G.rigMetal, [tx, ty, z0 - 0.6], [tx, ty, z1 + 0.6], 0.5, rgb(0x3a3d43));
    for (const zz of [z0 - 0.55, z1 + 0.55]) { const fy = floorAt(tx, zz); for (const ox of [-0.16, 0.16]) beamBetween(G.rigMetal, [tx + ox, fy, zz], [tx + ox, ty + 0.5, zz], 0.07, C_BLACKM); for (let yy = fy + 0.6; yy < ty; yy += 1.2) beamBetween(G.rigMetal, [tx - 0.16, yy, zz], [tx + 0.16, yy + 0.6, zz], 0.035, C_BLACKM); }
    // poucas cabeças móveis, coloridas e suaves (magenta / ciano / âmbar): nada de branco
    const heads = []; anchors.stageRig = { tx, ty, z0, z1, zc, xBack, xFront, h, heads };
    const HEADS = [[1.0, 0.25, 0.72], [0.2, 0.78, 1.0], [1.0, 0.6, 0.22], [1.0, 0.6, 0.22], [0.2, 0.78, 1.0], [1.0, 0.25, 0.72]], nH = HEADS.length;
    for (let k = 0; k < nH; k++) {
      const z = z0 + 1.2 + ((zw - 2.4) * k) / (nH - 1), hc = HEADS[k];
      const f = (k - (nH - 1) / 2) / ((nH - 1) / 2);
      // corpo/lente das cabeças: desenhados em palco.js (anchors.stageRig.heads)
      // presas na corda de CIMA, por dentro da treliça (y = centro da cabeça, ty + 0,2): a cabeça inteira fica entre as
      // duas cordas e nada pende abaixo da de baixo (que da pista fica acima da linha de visada até o topo do telão; do
      // mezanino, na altura dela)
      heads.push({ x: tx, y: ty + 0.2, z, color: hc, dir: [0.82, -0.4, f * 0.46] });
      if (k % 3 !== 1) beams.push({ origin: [tx, ty + 0.2, z], dir: [0.82, -0.4, f * 0.46], len: 22, radius: 1.35, color: hc, k: 0.2,
        sway: { ax: 0.1, ay: 0.14, az: 0.26, sp: 0.09 + 0.011 * k, ph: k * 1.7 } });
    }
    // contraluz atrás da cabine: dois feixes magenta subindo (com o teto aberto, somem no céu)
    for (const k of [1, 3]) {
      const z = z0 + 2 + ((zw - 4) * k) / 4, f = (k - 2) / 2;
      G.dark.add(CBOX, mat4(xBack + 1.0, h + 0.25, z, 0.4, 0.5, 0.4), C_DARK2);
      G.emis.add(DISC, mat4(xBack + 1.0, h + 0.52, z, 0.13, -1, 0.13), mul(rgb(0xff4fb8), 5));
      beams.push({ origin: [xBack + 1.0, h + 0.5, z], dir: [0.5, 0.82, f * 0.34], len: 12, radius: 0.8, color: [1.0, 0.3, 0.72], k: 0.2, sway: { ax: 0.12, ay: 0, az: 0.24, sp: 0.07 + 0.01 * k, ph: 2 + k * 1.3 } });
    }
    // line arrays, cubos de LED e lasers: palco.js
  }

  // ------------------------------------------------------------------ pilares do salão (piso ao teto)
  for (const p of PILARES) {
    const w = PILAR_W / 2, poly = [[p.x - w, p.z - w], [p.x + w, p.z - w], [p.x + w, p.z + w], [p.x - w, p.z + w]];
    G.dark.prism(poly, 0, CEIL, rgb(0x141417), { top: false });
    G.cap.flat(poly.map(([x, z]) => [x + (x > p.x ? 0.06 : -0.06), z + (z > p.z ? 0.06 : -0.06)]), CUT - 0.012, true); // tampa no corte do mapa
  }
  // ------------------------------------------------------------------ blocos (apoio, bastidor)
  for (const b of venue.blocks) {
    const h0 = LH[b.level], top = b.level === 'pista' ? CEIL - ROOF.COLLAR_DROP - 0.2 : h0 + 2.7; // o bastidor fica sob o anel: abaixo do pé do tambor
    G.dark.add(CBOX, mat4(b.x, (h0 + top) / 2, b.z, b.w, top - h0, b.d), rgb(0x101114));
    { // filete quente em volta (só o perímetro: uma caixa cheia aparecia como laje clara quando o corte de maquete abria o bloco)
      const r = rectPoly(b.x, b.z, b.w + 0.03, b.d + 0.03);
      for (let i = 0; i < 4; i++) beamBetween(G.emis, [r[i][0], top - 0.25, r[i][1]], [r[(i + 1) % 4][0], top - 0.25, r[(i + 1) % 4][1]], 0.03, mul(WARM, 1.6));
    }
    if (top > CUT) G.dark.flat(rectPoly(b.x, b.z, b.w - 0.02, b.d - 0.02), CUT - 0.02, true, rgb(0x15171b)); // tampa que o corte revela
  }

  // ------------------------------------------------------------------ aparador preto no mezanino oeste (maquete 65–69 s)
  // Bloco fosco de 1,2 × 0,7 × 1,1 m com tampo grafite, encostado no meio da parede curva entre a suíte S1, a mesa M41 e o
  // lounge L11: fica a ~0,9 m de M41 e a ~1,4 m de L11, sem invadir nenhum lugar do mapa. No metal do rig, como as portas
  // de saída (teto.js): de dia continua preto (no material escuro ficava cinza-claro) e no mapa some.
  {
    const at = [-22.75, -15.0]; let w = null;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (L * L))), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(at[0] - px, at[1] - pz);
      if (!w || d < w.d) w = { d, px, pz, ux: dx / L, uz: dz / L };
    }
    const nx = -w.uz, nz = w.ux, cx = w.px + nx * 0.37, cz = w.pz + nz * 0.37, y0 = floorAt(cx, cz), ry = Math.atan2(-w.uz, w.ux);
    G.rigMetal.add(CBOX, mat4(cx, y0 + 0.53, cz, 1.2, 1.06, 0.7, ry), rgb(0x0b0b0d));
    G.rigMetal.add(BOX, mat4(cx, y0 + 1.08, cz, 1.24, 0.04, 0.74, ry), rgb(0x2c2e32));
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

  // ------------------------------------------------------------------ teto: fixo com furo + aro e poucos embutidos quentes
  {
    const bb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const [x, z] of outline) { bb.x0 = Math.min(bb.x0, x); bb.x1 = Math.max(bb.x1, x); bb.z0 = Math.min(bb.z0, z); bb.z1 = Math.max(bb.z1, z); }
    // nichos de fora (bar do fundo, saída oeste) também ficam sob o teto
    for (const r of [...venue.bars, ...venue.exits]) { bb.x0 = Math.min(bb.x0, r.x - r.w / 2); bb.x1 = Math.max(bb.x1, r.x + r.w / 2); bb.z0 = Math.min(bb.z0, r.z - r.d / 2); bb.z1 = Math.max(bb.z1, r.z + r.d / 2); }
    buildFixedRoof(G, R, bb, CEIL);
    buildAroChord(G, R, outline, CEIL); // tambor do aro sobre o alto da parede do fundo do palco
    // sem treliças sobre o salão (no vídeo o forro é liso): LED do forro, caixas de delay e placas ficam em teto.js
    const rnd = rng(4), outPin = inset(outline, 1.2);
    for (let x = -30; x < 32; x += 6.4) for (let z = -20; z < 22; z += 6.4) {
      const px = x + (rnd() - 0.5) * 0.8, pz = z + (rnd() - 0.5) * 0.8;
      if (!pointInPoly(px, pz, outPin) || Math.hypot(px - R.x, pz - R.z) < R.rOut + 1.2) continue;
      G.rigEmis.add(DISC, mat4(px, CEIL - 0.03, pz, 0.07, 1, 0.07), mul(WARM, 1.2 + rnd() * 0.5)); // bem discretos
    }
  }

  // ------------------------------------------------------------------ bares (bares.js: balcões brancos, geladeiras, painéis azuis,
  // letreiro #BRILHA JK e patrocínio de parede)
  const bares = buildBares(venue, { G, LH, niches, inside, anchors, CEIL, REFLECT_LAYER });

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
    // Cliente: NÃO existe volume saliente. Os banheiros são portas na própria parede da direita do mezanino:
    // o feminino lá no fundo (quase em frente à última mesa encostada na parede) e o masculino mais perto da escada.
    const bx0 = xb, zf = zw + 2.5, zq = zw + 0.5, topW = h0 + 3.0;
    const C_WALL = rgb(0x1d1e22), FRAME = rgb(0x030304);
    {
      const xw = xb - 0.02, dw = 0.92, dh = 2.1, zTop = st.z0 !== undefined ? st.z0 : zw + 7.5;
      const doors = [[zTop - 1.5, 0], [zw + 1.75, 1]]; // [z do centro, k] — k = 0 masculino, 1 feminino
      for (const [cz, k] of doors) {
        G.sign.wall([xw - 0.012, cz + 1.16], [xw - 0.012, cz - 1.16], h0 + 0.04, h0 + 0.04 + 2.9, false, [1, 1, 1], k * 0.5, k * 0.5 + 0.5, 0, SV0 - 0.01);
        G.dark.box(xw - 0.03, h0 + dh / 2, cz, 0.04, dh + 0.05, dw + 0.1, rgb(0x1c0d08));
        G.emis.wall([xw - 0.055, cz + dw / 2], [xw - 0.055, cz - dw / 2], h0 + 0.02, h0 + dh, false, [0.2, 0.07, 0.04]);
        for (const [y0, y1] of [[0.18, 0.95], [1.08, 1.92]]) G.emis.wall([xw - 0.058, cz + dw / 2 - 0.12], [xw - 0.058, cz - dw / 2 + 0.12], h0 + y0, h0 + y1, false, [0.24, 0.09, 0.05]);
        G.metal.box(xw - 0.075, h0 + 1.02, cz - dw / 2 + 0.09, 0.03, 0.18, 0.03, C_BRASS);
        // marca no piso junto à porta (lida na vista de cima)
        const y = h0 + 0.02, cx = xw - 0.75;
        G.sign.quad([cx - 0.45, y, cz + 0.56], [cx + 0.45, y, cz + 0.56], [cx + 0.45, y, cz - 0.56], [cx - 0.45, y, cz - 0.56], [0.6, 0.6, 0.6],
          [[k * 0.5, 0], [k * 0.5 + 0.5, 0], [k * 0.5 + 0.5, SV0 - 0.01], [k * 0.5, SV0 - 0.01]]);
      }
    }
    // --- parede entre o bar e os banheiros (volume mais baixo): porta de moldura preta junto ao bar + dois vãos
    G.dark.box((xa + bx0) / 2, (h0 + topW) / 2, (zw + zq) / 2, bx0 - xa, topW - h0, zq - zw, C_WALL);
    G.dark.flat(rectPoly((xa + bx0) / 2, (zw + zq) / 2, bx0 - xa - 0.02, zq - zw - 0.02), CUT - 0.02, true, rgb(0x15171b));
    G.emis.wall([xa, zq + 0.012], [bx0, zq + 0.012], topW - 0.1, topW - 0.06, true, mul(WARM, 1.1));
    const span = bx0 - xa, zs = zq + 0.012;
    const frame = (cx, w, y0, y1, t) => { for (const [x0, x1, a, b] of [[-w / 2 - t, -w / 2, y0, y1 + t], [w / 2, w / 2 + t, y0, y1 + t], [-w / 2 - t, w / 2 + t, y1, y1 + t], [-w / 2 - t, w / 2 + t, y0 - (y0 > 0.01 ? t : 0), y0]]) if (b > a) G.dark.box(cx + (x0 + x1) / 2, h0 + (a + b) / 2, zs + 0.02, x1 - x0, b - a, 0.06, FRAME); };
    const dx = xa + 0.8, ww = 1.45; // fumódromo: porta de entrada + duas janelas largas
    G.emis.wall([dx - 0.47, zs], [dx + 0.47, zs], h0, h0 + 2.15, true, [0.012, 0.016, 0.02]); // porta de saída (fumódromo)
    frame(dx, 0.94, 0, 2.15, 0.09);
    G.sign.wall([dx - 0.42, zs + 0.03], [dx + 0.42, zs + 0.03], h0 + 2.36, h0 + 2.36 + 0.315, true, [1, 1, 1], 0, 1, SV0, 1);
    G.emis.flat(rectPoly(dx, zs + 0.45, 1.3, 0.3), h0 + 0.012, true, mul(rgb(0xffc400), 0.5)); // faixa amarela no piso
    for (const t of [2.7, 4.4]) {
      const cx = xa + t;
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
  bares.attach(group);
  const out = { G, group, rig, ceilG, ring: R, beams, barStools, anchors, platAt, floorAt, inside, outline, plats, stage, LH, railRuns, edgeRuns, niches, meshes: null };
  out.bares = bares; // publico.js liga os uniformes de dia/cor da cena (bares.bind) e a visibilidade por vista (bares.apply)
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
  // cúpula do teto retrátil: uma malha só; a metade móvel gira no shader (uRoofRot)
  const leaves = new THREE.Mesh(buildDome(R, CEIL), M.roof); leaves.frustumCulled = false; leaves.matrixAutoUpdate = false; leaves.layers.enable(REFLECT_LAYER); rig.add(leaves);
  meshes.leaves = leaves;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), M.ground);
  { // uv do chão externo no mesmo espaço do mapa de luz (fora da faixa fica preto: borda preta + clamp)
    const p = ground.geometry.attributes.position, uv = ground.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) { const [u, v] = lmUV(p.getX(i), p.getZ(i)); uv.setXY(i, u, v); }
  }
  // o chão externo fica no nível da rua (fachada.js): de cima não muda nada; de fora não aparece acima da calçada
  ground.position.y = GROUND_Y; ground.updateMatrix(); ground.frustumCulled = false; ground.matrixAutoUpdate = false; group.add(ground); out.ground = ground;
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
