// Teto retrátil sobre o palco: teto fixo com furo circular, aro (tambor vermelho com grelhas) e, por cima, uma CÚPULA curva
// dividida em duas metades (cliente: "ele é oval... é meio oval e abre a metade"). Uma metade é fixa; a outra, uma casca
// um pouco maior por fora, gira em torno do eixo vertical do círculo e para em cima da fixa. Aberto, o céu aparece em
// metade do círculo e a abertura cresce como um leque. Direção da divisão, lado que abre, flecha e folga ficam aqui.
import * as THREE from 'three';
import { Geo, rgb } from './util.js';

export const ROOF = {
  // Cliente: "em cima do palco mantém oval, e o oval que abre é a metade da pista"; a metade móvel "vem da esquerda
  // para a direita" (de quem olha da pista para o palco). Divisão ao longo de z (eu = +z, a esquerda de quem olha o palco),
  // v = −x (palco); s = −1 põe a metade móvel do lado +x (pista) e o giro leva a borda da esquerda para a direita.
  SPLIT_DEG: 90,        // direção da linha que divide a cúpula no plano x–z (90 = eixo z, atravessado ao eixo do palco)
  OPEN_SIDE: -1,        // lado (±1 ao longo de v) da metade que abre: é onde a metade móvel fica com o teto fechado (−1 = pista)
  DURATION_MS: 7000,    // tempo do giro completo
  OVERLAP: 0.35,        // quanto a cúpula passa do raio externo do aro (m)
  LEAF_Y: 0.34,         // altura do apoio da cúpula acima do teto fixo (m)
  RISE: 5.5,            // flecha da cúpula: do apoio até o topo (m; maquete: topo por dentro a ~12,2 m com o apoio a 6,74 m)
  NEST: 0.32,           // folga entre a casca fixa e a móvel, que passa por fora dela (m)
  // quanto o aro desce abaixo do teto (m). Maquete (calibração de câmera): pé da cornija a ~5,35 m e vermelho de ~5,5 a
  // 6,75 m (faixa de ~1,2 m) com o forro a 6,4 m. As coxias e o pórtico do palco param abaixo do pé (arch.js)
  COLLAR_DROP: 1.05,
  LED_K: 0.04,          // fita na borda da metade móvel: só uma junta fina, mais escura que a casca (por dentro ela é lisa)
  MOON_AZ_DEG: 134,     // azimute da lua (atan2(z, x)): aparece pela metade aberta (pista), à esquerda, vista do hero (abaixo do aro da frente)
  MOON_EL_DEG: 17,      // elevação da lua
  CEIL_MARGIN: 0.3,     // quanto o teto fixo passa da caixa do prédio (nichos inclusive); a fachada fica a 0,45 m dela
};
// Tambor do aro (maquete do arquiteto, confirmado na casa, vídeo v3_60): cinta vermelho-carmim fosca com canelado
// vertical fino, uma fileira de grelhas retangulares (moldura rosada, miolo vermelho-escuro com aletas verticais claras) e
// cornija preta embaixo com filete cinza. Do pé do aro (CEIL − COLLAR_DROP = 5,35 m) até o apoio da cúpula
// (CEIL + LEAF_Y = 6,74 m): 1,39 m de tambor, 1,21 m de vermelho acima da cornija. As grelhas ficam no alto da faixa
// (maquete 62/72/88 s), com o vermelho liso embaixo delas.
// O desenho (canelado, grelhas, cornija) é feito no shader do teto (aroPatch), sobre as faces marcadas pelo uv.x.
export const ARO = {
  CORN: 0.18,      // altura da cornija preta (m)
  CORN_OUT: 0.08,  // quanto a cornija sai das faces do aro (m)
  GRILLES: 40,     // grelhas na volta (passo de ~2,1 m na face interna)
  GW: 1.1, GH: 0.55, // grelha: largura × altura (m; maquete: largura ≈ 0,52 do passo, altura ≈ 0,46–0,48 da faixa de 1,2 m)
  GTOP: 0.1,       // vermelho acima das grelhas, até o apoio da cúpula (m); embaixo delas ficam ~0,56 m de vermelho liso
  FLUTE: 0.085,    // passo do canelado (m)
  GLOW: 1.45,      // brilho próprio do vermelho à noite, × a cor da tinta (abaixo do limiar do bloom; some de dia)
  DAY: 1.7,        // de dia: tinta vermelha na luz de serviço, um pouco mais clara que à noite
};
const U_IN = 4, U_OUT = 5, U_CORN = 6; // marcas no uv.x das faces do aro (o material do teto não usa textura)
// casca da cúpula por dentro: tom quente e neutro, marrom-acinzentado (albedo; a cor da cena entra no material, M.roof)
const DOME_IN = 0x4e3a1c;
const WARM = rgb(0xffa458);
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const BOX = new THREE.BoxGeometry(1, 1, 1);

// Eixos locais do anel: u ao longo da linha de divisão, v na perpendicular; s = lado da metade que abre.
export function roofFrame(ring) {
  const a = (ROOF.SPLIT_DEG * Math.PI) / 180, eu = [Math.cos(a), Math.sin(a)], ev = [-Math.sin(a), Math.cos(a)];
  return { eu, ev, s: ROOF.OPEN_SIDE, RL: ring.rOut + ROOF.OVERLAP, W: (u, v) => [ring.x + eu[0] * u + ev[0] * v, ring.z + eu[1] * u + ev[1] * v] };
}
// Abertura 0..1 → giro da metade móvel. th = ângulo do setor aberto (0..π, medido de eu para s·ev); al = o mesmo giro
// no plano x–z do mundo (positivo leva x para z), que é o que o shader aplica.
export function roofTurn(ring, open) {
  const F = roofFrame(ring), th = Math.PI * Math.min(1, Math.max(0, open));
  return { th, al: F.s * th, F };
}

// Teto fixo com furo + tambor do aro. Tudo vai para G.ceil (material fosco com cor por vértice); o tambor (faces marcadas
// no uv.x) é desenhado no shader do teto (aroPatch).
export function buildFixedRoof(G, ring, bbox, CEIL) {
  const N = 120, da = (Math.PI * 2) / N, C_CEIL = [0.35, 0.35, 0.4], C_ARO = [1, 1, 1];
  // o teto fixo passa só um pouco do prédio: além disso ele apareceria por cima da fachada, vista da rua
  const M0 = ROOF.CEIL_MARGIN, x0 = bbox.x0 - M0, x1 = bbox.x1 + M0, z0 = bbox.z0 - M0, z1 = bbox.z1 + M0;
  const edge = (a) => { // ponto do retângulo externo na direção a
    const c = Math.cos(a), s = Math.sin(a);
    const tx = c > 0 ? (x1 - ring.x) / c : c < 0 ? (x0 - ring.x) / c : Infinity, tz = s > 0 ? (z1 - ring.z) / s : s < 0 ? (z0 - ring.z) / s : Infinity, t = Math.min(tx, tz);
    return [ring.x + c * t, ring.z + s * t];
  };
  const P = (r, a) => [ring.x + Math.cos(a) * r, ring.z + Math.sin(a) * r];
  const yB = CEIL - ROOF.COLLAR_DROP;
  // cantos do retângulo externo entram como direções extras para o teto fechar até a quina
  const angs = []; for (let i = 0; i < N; i++) angs.push(i * da);
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { let a = Math.atan2(cz - ring.z, cx - ring.x); if (a < 0) a += Math.PI * 2; angs.push(a); }
  angs.sort((p, q) => p - q);
  for (let i = 0; i < angs.length; i++) {
    const a0 = angs[i], a1 = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2; if (a1 - a0 < 1e-6) continue;
    G.ceil.flat([P(ring.rOut, a0), P(ring.rOut, a1), edge(a1), edge(a0)], CEIL, false, C_CEIL);
  }
  const yC = yB + ARO.CORN, yT = CEIL + ROOF.LEAF_Y, rI = ring.rIn - ARO.CORN_OUT, rO = ring.rOut + ARO.CORN_OUT;
  const uC = () => [U_CORN, 0];
  for (let i = 0; i < N; i++) {
    const a0 = i * da, a1 = a0 + da;
    G.ceil.wall(P(ring.rIn, a0), P(ring.rIn, a1), yC, yT, true, C_ARO, U_IN, U_IN);        // face interna (olha para o centro)
    G.ceil.wall(P(ring.rOut, a0), P(ring.rOut, a1), yC, CEIL, false, C_ARO, U_OUT, U_OUT); // face externa
    // cornija: sai ARO.CORN_OUT das duas faces, com tampo e fundo
    G.ceil.wall(P(rI, a0), P(rI, a1), yB, yC, true, C_ARO, U_CORN, U_CORN);
    G.ceil.wall(P(rO, a0), P(rO, a1), yB, yC, false, C_ARO, U_CORN, U_CORN);
    G.ceil.flat([P(rI, a0), P(rI, a1), P(ring.rIn, a1), P(ring.rIn, a0)], yC, true, C_ARO, uC);
    G.ceil.flat([P(ring.rOut, a0), P(ring.rOut, a1), P(rO, a1), P(rO, a0)], yC, true, C_ARO, uC);
    G.ceil.flat([P(rI, a0), P(rI, a1), P(rO, a1), P(rO, a0)], yB, false, C_ARO, uC);
  }
}

// Onde a parede do salão passa por dentro do círculo (fundo do palco: o aro fica atrás dela), uma faixa do tambor, com a
// cornija, cobre o alto da parede para a cinta vermelha não ter falha. Ela para no topo da parede (CEIL): acima dele já
// aparece o tambor de verdade, mais longe, e com o teto aberto o céu continua descendo até ele como antes. outline: contorno do salão em sentido anti-horário
// (as paredes de arch.js olham para a esquerda dele).
export function buildAroChord(G, ring, outline, CEIL) {
  const yB = CEIL - ROOF.COLLAR_DROP, yC = yB + ARO.CORN, yT = CEIL + 0.01, C = [1, 1, 1], uC = () => [U_CORN, 0];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz;
    const fx = a[0] - ring.x, fz = a[1] - ring.z, B = 2 * (fx * dx + fz * dz), D = B * B - 4 * L2 * (fx * fx + fz * fz - ring.rIn * ring.rIn);
    if (L2 < 1e-6 || D <= 0) continue;
    const t0 = Math.max(0, (-B - Math.sqrt(D)) / (2 * L2)), t1 = Math.min(1, (-B + Math.sqrt(D)) / (2 * L2));
    if (t1 - t0 < 1e-3) continue;
    const L = Math.sqrt(L2), nx = -dz / L, nz = dx / L, n = Math.max(1, Math.ceil(((t1 - t0) * L) / 0.7));
    const Q = (t, o) => [a[0] + dx * t + nx * o, a[1] + dz * t + nz * o], o0 = 0.02, o1 = o0 + ARO.CORN_OUT;
    for (let k = 0; k < n; k++) {
      const ta = t0 + ((t1 - t0) * k) / n, tb = t0 + ((t1 - t0) * (k + 1)) / n;
      G.ceil.wall(Q(ta, o0), Q(tb, o0), yC, yT, true, C, U_IN, U_IN);
      G.ceil.wall(Q(ta, o1), Q(tb, o1), yB, yC, true, C, U_CORN, U_CORN);
      G.ceil.flat([Q(ta, o0), Q(tb, o0), Q(tb, o1), Q(ta, o1)], yC, true, C, uC);
      G.ceil.flat([Q(ta, o0), Q(tb, o0), Q(tb, o1), Q(ta, o1)], yB, false, C, uC);
    }
  }
}

// Desenho do tambor no material do teto (M.ceil, Lambert): nas faces marcadas (uv.x = U_IN, U_OUT, U_CORN) troca a cor
// por vermelho-carmim com canelado fino, grelhas (só na face interna) e cornija preta com filete cinza. Brilho próprio
// fraco à noite (abaixo do limiar do bloom); de dia, a tinta clareada pela luz de serviço (o teto liso continua cinza).
// Tudo pela posição no mundo: nenhum triângulo a mais para canelado e grelhas.
export function aroPatch(mat, U, ring, CEIL) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  const f = (v) => Number(v).toFixed(4), v3 = (c) => `vec3(${f(c[0])}, ${f(c[1])}, ${f(c[2])})`;
  const yB = CEIL - ROOF.COLLAR_DROP, yC = yB + ARO.CORN, yT = CEIL + ROOF.LEAF_Y, yG = yT - ARO.GTOP - ARO.GH / 2;
  const pitch = (2 * Math.PI * ring.rIn) / ARO.GRILLES;
  const PAINT = rgb(0x9c2e24), FRAME = rgb(0xd88a94), CORE = rgb(0x5a1a24), SLAT = rgb(0xc26e78);
  mat.onBeforeCompile = (s, r) => {
    if (prev) prev(s, r);
    s.uniforms.uAroDay = U.day;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAroP; varying float vAroU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAroP = (modelMatrix * vec4(transformed, 1.0)).xyz; vAroU = uv.x;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAroP; varying float vAroU; uniform float uAroDay;')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        float aroM = step(${f(U_IN - 0.5)}, vAroU); vec3 aroE = vec3(0.0);
        // larguras de pixel em metros (contínuas: sem o salto do atan); fora do if: derivada só em fluxo uniforme
        float fws = max(length(vec2(fwidth(vAroP.x), fwidth(vAroP.z))), 1e-4), fwy = max(fwidth(vAroP.y), 1e-4);
        if (aroM > 0.5) {
          vec2 aq = vAroP.xz - vec2(${f(ring.x)}, ${f(ring.z)});
          float ath = atan(aq.y, aq.x), ay = vAroP.y;
          // canelado: meia-cana a cada FLUTE m, some ao longe (sem moiré)
          float fl = ath * ${f(ring.rIn / ARO.FLUTE)};
          float fa = 1.0 - smoothstep(0.3, 0.6, fws / ${f(ARO.FLUTE)});
          float flute = 1.0 - 0.34 * fa * pow(0.5 + 0.5 * cos(6.28318 * fl), 2.0);
          vec3 alb = ${v3(PAINT)} * flute, glo = alb;
          if (vAroU < ${f(U_IN + 0.5)}) { // face interna: fileira de grelhas (moldura rosada, miolo escuro com aletas)
            float lx = (fract(ath * ${f(ARO.GRILLES / (2 * Math.PI))} + 0.5) - 0.5) * ${f(pitch)}, ly = ay - ${f(yG)};
            float gO = (1.0 - smoothstep(-fws, fws, abs(lx) - ${f(ARO.GW / 2)})) * (1.0 - smoothstep(-fwy, fwy, abs(ly) - ${f(ARO.GH / 2)}));
            float gI = (1.0 - smoothstep(-fws, fws, abs(lx) - ${f(ARO.GW / 2 - 0.05)})) * (1.0 - smoothstep(-fwy, fwy, abs(ly) - ${f(ARO.GH / 2 - 0.05)}));
            float sl = abs(fract(lx / 0.06) - 0.5), sa = 1.0 - smoothstep(0.25, 0.5, fws / 0.06);
            float slat = mix(0.45, smoothstep(0.18 - fws / 0.06, 0.18 + fws / 0.06, sl), sa);
            vec3 gc = mix(${v3(FRAME)}, mix(${v3(CORE)}, ${v3(SLAT)}, slat), gI);
            alb = mix(alb, gc, gO); glo = mix(glo, gc * mix(0.8, 0.6, gI), gO);
          }
          // cornija: preta, com filete cinza no alto
          float isC = step(${f(U_CORN - 0.5)}, vAroU);
          float fil = isC * (1.0 - smoothstep(-fwy, fwy, abs(ay - ${f(yC - 0.025)}) - 0.016));
          alb = mix(alb, mix(vec3(0.004), vec3(0.06), fil), isC); glo = mix(glo, vec3(0.002) + fil * 0.03, isC);
          diffuseColor.rgb = alb * 0.16;
          vec3 aUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          aroE = glo * ${f(ARO.GLOW)} * (1.0 - uAroDay) + alb * ${f(ARO.DAY)} * uAroDay * (1.0 + 0.25 * dot(normal, aUp));
        }`)
      .replace('#include <lights_lambert_fragment>', 'totalEmissiveRadiance = mix(totalEmissiveRadiance, aroE, aroM);\n#include <lights_lambert_fragment>');
  };
  mat.customProgramCacheKey = () => `${prevKey}|aro`;
}

// Cúpula em duas metades: uma malha só. aExtra.x = 1 na metade móvel (o shader gira esses vértices em torno do eixo
// vertical do círculo, ver uRoofRot); aExtra.y = 1 na fita de LED, + PECA (2) em tudo que não é casca (cinta, vigas, aba,
// fita e trilho): vista da rua essas peças recuam para dentro da esfera (materials.js, M.roof). A marca é pela peça, não
// pela cor: por dentro casca e vigas têm o mesmo tom. As faces olham para dentro (para quem está embaixo).
export const DOME_PECA = 2;
const PECA = DOME_PECA;
export function buildDome(ring, CEIL) {
  const F = roofFrame(ring), { s } = F, G = new Geo(true);
  const a = F.RL, yB = CEIL + ROOF.LEAF_Y, h = ROOF.RISE;
  const Rs = (a * a + h * h) / (2 * h), cy = yB + h - Rs;               // esfera da casca fixa (centro abaixo do salão)
  const R2 = Rs + ROOF.NEST, a2 = Math.sqrt(R2 * R2 - (yB - cy) ** 2);  // casca móvel: concêntrica, por fora
  // por dentro a cúpula é uma casca lisa e fosca (maquete): vigas, cinta e trilho no mesmo tom quente e neutro da casca,
  // sem nervuras à vista; a cor da cena de luz entra no material (materials.js, M.roof)
  const C_PANEL = rgb(DOME_IN), C_BEAM = C_PANEL, C_RAIL = C_PANEL;
  const yAt = (R, r) => cy + Math.sqrt(Math.max(0, R * R - r * r));
  const P = (R, sd, phi, r) => { const w = F.W(Math.cos(phi) * r, Math.sin(phi) * r * sd); return [w[0], yAt(R, r), w[1]]; };
  const inward = (p) => { const n = [ring.x - p[0], cy - p[1], ring.z - p[2]], l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
  const avg = (n0, n1) => { const n = [n0[0] + n1[0], n0[1] + n1[1], n0[2] + n1[2]], l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
  // triângulo com normais suaves; a ordem dos vértices segue a normal pedida (face da frente para esse lado)
  const tri = (A, B, C, nA, nB, nC, col) => {
    const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], ac = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const cr = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const ok = cr[0] * (nA[0] + nB[0] + nC[0]) + cr[1] * (nA[1] + nB[1] + nC[1]) + cr[2] * (nA[2] + nB[2] + nC[2]) >= 0;
    for (const [p, n] of ok ? [[A, nA], [B, nB], [C, nC]] : [[A, nA], [C, nC], [B, nB]]) G._v(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0, col);
  };
  const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3();
  // viga reta de p0 a p1 pendurada para dentro (lado da normal n): espessura th ao longo de n, largura w
  const bar3 = (p0, p1, n, th, w, col) => {
    _x.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]); const L = _x.length(); if (L < 0.02) return; _x.divideScalar(L);
    _n.set(n[0], n[1], n[2]); _n.addScaledVector(_x, -_n.dot(_x)).normalize(); _z.crossVectors(_x, _n);
    _m.makeBasis(_x, _n, _z).scale(_s.set(L, th, w));
    _m.setPosition((p0[0] + p1[0]) / 2 + _n.x * th / 2, (p0[1] + p1[1]) / 2 + _n.y * th / 2, (p0[2] + p1[2]) / 2 + _n.z * th / 2);
    const e = G.ex; G.ex = [e[0], e[1] + PECA]; G.add(BOX, _m, col); G.ex = e;
  };
  const NA = 28, NR = 9, NE = 36;
  const half = (R, rMax, sd, moving) => {
    G.ex = [moving ? 1 : 0, 0];
    // casca
    for (let i = 0; i < NA; i++) for (let k = 0; k < NR; k++) {
      const p0 = (i / NA) * Math.PI, p1 = ((i + 1) / NA) * Math.PI, r0 = (k / NR) * rMax, r1 = ((k + 1) / NR) * rMax;
      const A = P(R, sd, p0, r0), B = P(R, sd, p0, r1), C = P(R, sd, p1, r1), D = P(R, sd, p1, r0);
      if (k > 0) tri(A, B, C, inward(A), inward(B), inward(C), C_PANEL);
      else tri(A, B, C, [0, -1, 0], inward(B), inward(C), C_PANEL);
      if (k > 0) tri(A, C, D, inward(A), inward(C), inward(D), C_PANEL);
    }
    // cinta da borda (atrás do tambor do aro)
    { const r = 0.985 * rMax, K = 24;
      for (let i = 0; i < K; i++) {
        const A = P(R, sd, (i / K) * Math.PI, r), B = P(R, sd, ((i + 1) / K) * Math.PI, r);
        bar3(A, B, avg(inward(A), inward(B)), 0.26, 0.16, C_PANEL);
      } }
    // viga em arco na borda reta (o diâmetro)
    for (let i = 0; i < NE; i++) {
      const u0 = -rMax + (2 * rMax * i) / NE, u1 = -rMax + (2 * rMax * (i + 1)) / NE;
      const w0 = F.W(u0, 0), w1 = F.W(u1, 0), A = [w0[0], yAt(R, Math.abs(u0)), w0[1]], B = [w1[0], yAt(R, Math.abs(u1)), w1[1]];
      bar3(A, B, avg(inward(A), inward(B)), moving ? 0.1 : 0.12, 0.14, C_BEAM); // fina: só marca a junta das metades
    }
  };
  half(Rs, a, -s, false);
  half(R2, a2, s, true);
  // metade móvel: aba na borda reta, da casca de fora até logo acima da casca fixa (fecha a fresta entre as duas),
  // com a fita de LED quente embaixo. Vista dos dois lados.
  G.ex = [1, 0];
  const flangeBot = (r) => (r <= a ? yAt(Rs, r) + 0.06 : yB);
  for (let i = 0; i < NE; i++) {
    const u0 = -a2 + (2 * a2 * i) / NE, u1 = -a2 + (2 * a2 * (i + 1)) / NE;
    const w0 = F.W(u0, 0), w1 = F.W(u1, 0), r0 = Math.abs(u0), r1 = Math.abs(u1);
    const A0 = [w0[0], flangeBot(r0), w0[1]], B0 = [w1[0], flangeBot(r1), w1[1]], A1 = [w0[0], yAt(R2, r0), w0[1]], B1 = [w1[0], yAt(R2, r1), w1[1]];
    G.ex = [1, PECA];
    for (const sg of [1, -1]) { const n = [F.ev[0] * sg, 0, F.ev[1] * sg]; tri(A0, B0, B1, n, n, n, C_BEAM); tri(A0, B1, A1, n, n, n, C_BEAM); }
    G.ex = [1, 0];
    if (r0 <= a && r1 <= a) { G.ex = [1, 1]; bar3([A0[0], A0[1] + 0.03, A0[2]], [B0[0], B0[1] + 0.03, B0[2]], [0, -1, 0], 0.03, 0.07, mul(WARM, ROOF.LED_K)); G.ex = [1, 0]; }
  }
  // trilho circular no apoio (fixo), onde as duas cascas assentam
  G.ex = [0, 0];
  const rR = (a + a2) / 2, KR = 72;
  for (let i = 0; i < KR; i++) {
    const t0 = (i / KR) * Math.PI * 2, t1 = ((i + 1) / KR) * Math.PI * 2;
    const A = [ring.x + Math.cos(t0) * rR, yB, ring.z + Math.sin(t0) * rR], B = [ring.x + Math.cos(t1) * rR, yB, ring.z + Math.sin(t1) * rR];
    bar3(A, B, [0, -1, 0], 0.14, a2 - a + 0.3, C_RAIL);
  }
  return G.build();
}

// Céu noturno de São Paulo: cúpula enorme sombreada pela direção do olhar (só aparece pelo furo, o resto é tapado
// pelo teto e pelas paredes). Estrelas poucas e finas, lua pequena, brilho quente de cidade perto do horizonte.
export function makeSky(U, CEIL) {
  const az = (ROOF.MOON_AZ_DEG * Math.PI) / 180, el = (ROOF.MOON_EL_DEG * Math.PI) / 180;
  const moon = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uMoon: { value: moon }, uGain: U.skyK, uDay: U.day, uOut: U.out },
    vertexShader: 'varying vec3 vDir; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: `varying vec3 vDir; uniform float uTime; uniform vec3 uMoon; uniform float uGain; uniform float uDay; uniform float uOut;
      #define UOUT_H vec3(0.22, 0.75, 1.15)
      #define UOUT_Z vec3(0.12, 0.6, 1.05)
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec3 d = vDir * inversesqrt(max(dot(vDir, vDir), 1e-8)); float el = clamp(d.y, 0.0, 1.0);
        // gradiente azul-petróleo profundo + brilho quente de cidade perto do horizonte
        vec3 col = mix(vec3(0.010, 0.034, 0.058), vec3(0.002, 0.009, 0.022), smoothstep(0.08, 0.8, el));
        col += vec3(0.20, 0.085, 0.035) * pow(clamp(1.0 - el, 1e-4, 1.0), 7.0);
        // véu de nuvem bem tênue, iluminado por baixo pela cidade
        vec2 sp = d.xz / max(1.0 + d.y, 0.05);
        float cl = noise(sp * 5.0 + vec2(uTime * 0.004, 0.0)) * 0.6 + noise(sp * 13.0 - vec2(0.0, uTime * 0.006)) * 0.4;
        col += vec3(0.016, 0.013, 0.014) * smoothstep(0.5, 0.9, cl) * (1.0 - 0.6 * el);
        // estrelas: uma por célula (poucas), com no mínimo ~1 px e cintilação sutil
        vec2 g = sp * 64.0, id = floor(g), f = fract(g) - 0.5;
        float h = hash(id), h2 = hash(id + 17.3);
        vec2 off = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.7;
        float w = max(0.045, fwidth(g.x) * 0.85);
        float st = step(0.915, h) * smoothstep(w, w * 0.25, length(f - off)) * (0.25 + 2.4 * h2 * h2 * h2);
        st *= 0.8 + 0.2 * sin(uTime * (1.2 + 2.0 * h2) + h * 40.0);
        col += mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.9, 0.75), hash(id + 5.5)) * st * smoothstep(0.02, 0.3, el) * (1.0 - 0.7 * smoothstep(0.5, 0.9, cl));
        // lua pequena e suave
        float ang = acos(clamp(dot(d, uMoon), -1.0, 1.0));
        float disc = smoothstep(0.0165, 0.0135, ang);
        float mare = 0.82 + 0.18 * noise(d.xz * 90.0 + d.y * 40.0);
        col = mix(col, vec3(1.0, 0.96, 0.86) * 1.5 * mare, disc);
        col += vec3(0.5, 0.62, 0.8) * (0.055 * exp(-ang * 14.0) + 0.16 * exp(-ang * 70.0)) * (1.0 - disc);
        // modo dia: céu azul-claro com nuvens leves e o sol no lugar da lua (valores contidos: nada estourado)
        if (uDay > 0.001) {
          vec3 dcol = mix(vec3(0.62, 0.78, 0.95), vec3(0.20, 0.42, 0.80), smoothstep(0.0, 0.9, el));
          // da rua (abertura): o céu liso, ciano, da maquete (#6fb9d6 no horizonte → #50a7cc no alto), sem nuvens nem sol
          dcol = mix(dcol, mix(UOUT_H, UOUT_Z, smoothstep(0.0, 0.5, el)), uOut);
          float dc = noise(sp * 3.2 + vec2(uTime * 0.006, 0.0)) * 0.55 + noise(sp * 7.5 - vec2(0.0, uTime * 0.009)) * 0.3 + noise(sp * 17.0) * 0.15;
          dcol = mix(dcol, vec3(1.0, 1.0, 0.98), smoothstep(0.52, 0.78, dc) * 0.85 * (1.0 - uOut));
          float sun = smoothstep(0.03, 0.022, ang) * (1.0 - uOut);
          dcol = mix(dcol, vec3(1.9, 1.75, 1.4), sun);
          dcol += vec3(1.0, 0.9, 0.7) * (0.22 * exp(-ang * 9.0) + 0.5 * exp(-ang * 40.0)) * (1.0 - sun) * (1.0 - uOut);
          col = mix(col, dcol * 0.9, uDay);
        }
        gl_FragColor = vec4(clamp(col * uGain, 0.0, 16.0), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2 + 0.12), mat);
  m.position.set(0, CEIL - 2, 0); m.frustumCulled = false; m.matrixAutoUpdate = false; m.updateMatrix(); m.renderOrder = -1; m.layers.enable(1);
  return m;
}

// GLSL da poça de luar no piso (usado nos materiais de piso). uRoofA = (cx, cz, rIn, abertura) e
// uRoofB = (eu.x, eu.z, s, th): a luz entra só pelo setor aberto, de 0 a th, medido de eu para s·ev.
export const MOON_GLSL = `
  float moonPool(vec3 wp, vec4 A, vec4 B){
    vec2 q = wp.xz - A.xy; float r = length(q);
    float circ = smoothstep(A.z * 1.03, A.z * 0.45, r);
    vec2 eu = B.xy, ev = vec2(-B.y, B.x) * B.z;
    // ângulo medido a partir da bissetriz do setor aberto (sem o salto de ±π do atan): as duas bordas têm a mesma rampa
    float h = 0.5 * B.w; vec2 m = cos(h) * eu + sin(h) * ev;
    float d = acos(clamp(dot(q, m) / max(r, 1e-4), -1.0, 1.0));
    float sec = 1.0 - smoothstep(h - 0.13, h + 0.13, d);
    return circ * sec * smoothstep(0.0, 0.1, A.w);
  }`;
