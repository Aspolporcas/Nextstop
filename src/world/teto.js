// Teto e salão (como nos vídeos da casa): forro escuro e liso de placas acústicas com degraus de forro rebaixado
// contornados por fitas de LED em zigue-zague, linhas diagonais longas, caixas de som de delay penduradas, plaquinhas
// vermelhas iluminadas nas paredes, a placa SPATEN na parede do Lounge 10 (painel em V com contorno dourado), luz âmbar
// sob o lábio das bordas do camarote/mezanino e as mangueiras de LED que saem do forro e descem pelos dois pilares.
// O tambor vermelho do aro do teto retrátil é desenhado no material do teto (roof.js, aroPatch).
// Detalhes da maquete também ficam aqui: portas pretas duplas sob as placas SAÍDA da pista, painel amarelo com o
// logotipo na frente da cabine do DJ, linha de LED vermelha no piso do camarote e halo azul no forro do bar do mezanino.
// As fitas de LED seguem a cor da cena de luz (U.sceneA/B, magenta → verde → azul; ver index.js).
// Tudo que fica no alto vai para arch.rig / arch.ceilG (somem na vista de cima).
// Custo: 3 draw calls (LED + placas numa malha só, reflexo dela, halo aditivo).
import * as THREE from 'three';
import { Geo, rgb, chamferBox, pointInPoly, inset, ccw, dedupe, rng, centroid } from './util.js';
import { CEIL, REFLECT_LAYER, PILARES, PILAR_W, CAM_TIERS, MAP_FADE_UV } from './arch.js';
import { BASE_H } from './places.js';
import { ROOF, aroPatch } from './roof.js';
import { drawLogo } from '../brand/logo.js';

const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const AMBER = rgb(0xff9a2a), GOLD = rgb(0xffc062), GOLD_R = rgb(0xff7a30);
export const TETO = {
  LED_K: 2.0,        // brilho das linhas de LED (acima de ~0,85 entra no bloom)
  HALO_K: 0.1,       // brilho do halo que a fita joga no forro
  LED_W: 0.035,      // largura da fita (m): traço fino, como no vídeo
  SIGN_K: 1.55,      // brilho das placas vermelhas
  STEP1: 0.35,       // 1º degrau do forro rebaixado (m abaixo do teto)
  STEP2: 0.7,        // 2º degrau
  KEEP: 0.8,         // folga além do aro do teto retrátil (nada de LED por dentro do círculo)
  EDGE_WASH: 0.15,   // luz âmbar que a fita sob o lábio da borda joga na testeira (aditivo, some de dia)
  EDGE_FLOOR: 0.12,  // e no piso logo abaixo
  SPATEN_K: 2.3,     // brilho do contorno dourado e dos tubos de luz da placa SPATEN
  PILAR_K: 1.6,      // brilho das mangueiras que descem pelos pilares (vistas de perto: um pouco abaixo das fitas do forro)
  PILAR_HALO: 0.22,  // halo que elas jogam nas faces do pilar (aditivo, some de dia)
  PILAR_Y0: 0.4,     // onde as mangueiras dos pilares terminam (m acima do piso)
  BAR_HALO: 1.0,     // luz azul-ciano do painel do bar do mezanino no forro e na parede acima dele (aditivo, some de dia)
  DJ_K: 0.9,         // painel amarelo da cabine do DJ: abaixo do limiar do bloom (fosco, pouco emissivo; igual de dia)
  CAM_Y0: 0.12,      // linha vermelha do camarote: rodapé de LED na face do mezanino, de CAM_Y0 a CAM_Y1 acima do piso
  CAM_Y1: 0.17,      // do patamar (acima da base de 6 cm dos lounges, que vão até a face, e do filete roxo da categoria)
  CAM_K: 0.84,       // brilho do filete (vermelho-alaranjado da maquete): abaixo do limiar do bloom (poucas luzes claras)
  CAM_HALO: 0.3,     // halo que ele joga no piso em frente e na face acima dele (aditivo, some de dia e no mapa)
  CAM_HALO_D: 0.45,  // até onde o halo vai no piso (m a partir da face)
};
// Atlas desenhado em coordenadas 512×512 (canvas de 1024 px, escala 2: a placa SPATEN é grande). Faixa de cima (canvas y 0..128 → v 0,75..1): placa SAÍDA (u 0..0,75) e um bloco branco (u ≥ 0,8125)
// para as fitas de LED. Resto (canvas y 128..512 → v 0..0,75): arte da placa SPATEN (painel de topo reto com V embaixo).
// Fitas de LED: u = 0,86 → cor fixa (a do vértice); u = 0,97 → cor da cena, tom A→B codificado em v (0,765..0,985).
const V_TOP = 0.75, SIGN_U1 = 0.75;
const UV_FIX = [0.86, 0.875], UV_RED = [0.012, 0.875];
const uvScene = (tone) => [0.97, 0.765 + 0.22 * tone];
// Placa SPATEN (casa real, vídeos v1_5/v3_17/v2_40): topo reto, laterais verticais curtas e um V bem marcado embaixo
// (braços a 38°; a maquete tem um V raso de 20°, mas as fotos da casa mostram o V fundo). Medidas em frações da largura W:
// geometria e arte usam as mesmas. Arte no atlas: caixa x 4..508, y 136..136 + 504·SP_H (vértice embaixo, no centro).
// O topo fica em v 0,734: de v 0,74 para cima (u ≥ 0,8) o shader trata como fita de LED e pinta a cor da cena.
const SP_SIDE = 0.1, SP_V = 0.5 * Math.tan((38 * Math.PI) / 180), SP_H = SP_SIDE + SP_V; // laterais, flecha do V, altura (× W)
const SP_AW = 504, SP_Y0 = 136;
// fs: lateral (× W, −0,5..0,5); fy: altura acima do vértice (× W)
const spUV = (fs, fy) => [(4 + SP_AW * (fs + 0.5)) / 512, 1 - (SP_Y0 + SP_AW * (SP_H - fy)) / 512];
// letreiro (× W, acima do vértice): selo, SPATEN, MUNICH e 1397 compactos e centrados sobre o vértice (casa real)
const SP_SEAL = { y: 0.295, r: 0.034 };

// Placa de patrocínio (cliente liberou as marcas que aparecem nos vídeos): painel preto com selo redondo claro,
// "SPATEN" branco e pesado (~0,3 W), "MUNICH" pequeno embaixo e "1397" logo acima do vértice. O contorno dourado e os
// tubos de luz são geometria.
function drawSpaten(g) {
  const k = SP_AW, cx = 4 + k / 2, Y = (f) => SP_Y0 + k * (SP_H - f); // f (× W, acima do vértice) → y do canvas
  g.fillStyle = '#070504'; g.fillRect(0, 128, 512, 384); // fundo preto quente do painel
  const font = (w, px) => `${w} ${px}px "Inter Variable", Inter, "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  // texto com altura de maiúscula e largura dadas (× W): mede e espreme na horizontal (independe da fonte que carregar)
  const text = (s, weight, cap, base, width, color, track = 0) => {
    const px = (k * cap) / 0.72, sp = 'letterSpacing' in g ? px * track : 0; // (sem letterSpacing: sai sem espaçamento)
    g.font = font(weight, px); if (sp) g.letterSpacing = `${sp}px`;
    const sx = (k * width) / (g.measureText(s).width - sp);
    g.fillStyle = color; g.save(); g.translate(cx + (sp * sx) / 2, Y(base)); g.scale(sx, 1); g.fillText(s, 0, 0); g.restore();
    if (sp) g.letterSpacing = '0px';
  };
  const LT = '#fff', SEAL = '#d9d3c9', BG = '#070504';
  text('SPATEN', 900, 0.095, 0.148, 0.3, LT);
  text('MUNICH', 700, 0.014, 0.118, 0.085, LT, 0.35);
  text('1397', 800, 0.045, 0.056, 0.105, LT);
  // selo redondo claro (casa real): disco claro com filete escuro por dentro, uma pá estilizada escura no meio e
  // filetes claros dos dois lados
  const ey = Y(SP_SEAL.y), r = k * SP_SEAL.r, disc = (rr) => { g.beginPath(); g.arc(cx, ey, rr, 0, Math.PI * 2); g.fill(); };
  g.fillStyle = SEAL; disc(r);
  g.strokeStyle = BG; g.lineWidth = r * 0.08; g.beginPath(); g.arc(cx, ey, r * 0.8, 0, Math.PI * 2); g.stroke();
  g.fillStyle = BG; // pá: punho em T, cabo e lâmina de fundo arredondado
  g.fillRect(cx - r * 0.2, ey - r * 0.62, r * 0.4, r * 0.11); g.fillRect(cx - r * 0.06, ey - r * 0.56, r * 0.12, r * 0.6);
  g.beginPath(); g.moveTo(cx - r * 0.25, ey); g.lineTo(cx + r * 0.25, ey); g.lineTo(cx + r * 0.25, ey + r * 0.3);
  g.quadraticCurveTo(cx + r * 0.25, ey + r * 0.6, cx, ey + r * 0.62); g.quadraticCurveTo(cx - r * 0.25, ey + r * 0.6, cx - r * 0.25, ey + r * 0.3);
  g.closePath(); g.fill();
  g.fillStyle = SEAL;
  for (const s of [-1, 1]) g.fillRect(cx + s * r * 1.25 - (s < 0 ? r * 1.3 : 0), ey - r * 0.32, r * 1.3, Math.max(1, r * 0.06));
}

// Painel amarelo da frente da cabine do DJ (maquete 9–11 s): fundo amarelo fosco com o wordmark oficial repetido em
// tom escuro. No atlas, faixa livre abaixo da arte SPATEN (canvas y DJ_Y0..DJ_Y1, largura toda).
const DJ_Y0 = 387, DJ_Y1 = 510, DJ_REP = 3;
function drawDJ(g) {
  const h = DJ_Y1 - DJ_Y0, gr = g.createLinearGradient(0, DJ_Y0, 0, DJ_Y1);
  gr.addColorStop(0, '#f4c556'); gr.addColorStop(1, '#e4a838');
  g.fillStyle = gr; g.fillRect(0, DJ_Y0, 512, h);
  for (let k = 0; k < DJ_REP; k++) drawLogo(g, 'wordmark', { cx: (512 * (k + 0.5)) / DJ_REP, cy: DJ_Y0 + h / 2, width: (512 / DJ_REP) * 0.74, color: 'rgba(96,52,6,0.88)' });
}

function makeAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const g = c.getContext('2d'); g.scale(2, 2);
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff'; g.fillRect(416, 0, 96, 128);
  drawSpaten(g);
  drawDJ(g);
  // placa: caixa vermelha, filete branco, "SAÍDA" e uma seta
  g.fillStyle = '#d8101e'; g.fillRect(0, 0, 384, 128);
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 4; g.strokeRect(12, 12, 360, 104);
  g.fillStyle = '#fff';
  // texto "SAÍDA" (cliente: as placas vermelhas são de saída)
  g.font = '800 64px "Inter Variable", Inter, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SAÍDA', 146, 68, 220);
  // seta →
  g.fillRect(270, 56, 52, 16);
  g.beginPath(); g.moveTo(312, 38); g.lineTo(350, 64); g.lineTo(312, 90); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Fitas e placas: as fitas marcadas no atlas trocam a cor pela da cena (o brilho vem da cor do vértice, cinza);
// de dia (uDay) as fitas quase apagam e as placas ficam acesas mais fracas. O painel amarelo do DJ (faixa de baixo do
// atlas) não muda de dia: é tinta amarela fosca, e mais escura que à noite viraria mostarda.
function ledPatch(mat, U, ledK, signK) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDay: U.day, uSA: U.sceneA, uSB: U.sceneB });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay; uniform vec3 uSA; uniform vec3 uSB;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float isLed = step(0.8, vMapUv.x) * step(${(V_TOP - 0.01).toFixed(3)}, vMapUv.y);
          float isScene = isLed * step(0.915, vMapUv.x);
          vec3 sc = mix(uSA, uSB, clamp((vMapUv.y - 0.765) / 0.22, 0.0, 1.0)) * vColor.r;
          diffuseColor.rgb = mix(diffuseColor.rgb, sc, isScene);
          float isDJ = step(vMapUv.y, ${(1 - DJ_Y0 / 512 + 0.002).toFixed(4)});
          diffuseColor.rgb *= mix(1.0, mix(mix(${signK.toFixed(2)}, 1.0, isDJ), ${ledK.toFixed(2)}, isLed), uDay);
        }`);
  };
  mat.customProgramCacheKey = () => 'teto-led-cena';
}
// Halo aditivo (forro em volta das fitas, testeiras e piso sob as bordas): uv.x = 1 → cor da cena com tom uv.y e brilho
// pela cor do vértice; uv.x = 0 → a própria cor do vértice (âmbar das bordas). Some de dia.
function haloMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { uDay: U.day, uSA: U.sceneA, uSB: U.sceneB },
    vertexColors: true,
    vertexShader: 'varying vec3 vC; varying vec2 vU; void main(){ vC = color; vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vC; varying vec2 vU; uniform float uDay; uniform vec3 uSA; uniform vec3 uSB;
      void main(){ vec3 c = vU.x > 0.5 ? mix(uSA, uSB, vU.y) * vC.r : vC; gl_FragColor = vec4(c * (1.0 - uDay), 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

// grade sutil de placas acústicas (62,5 cm) no forro: só nas faces horizontais escuras do material do teto
function acousticGrid(M) {
  const prev = M.ceil.onBeforeCompile, prevKey = M.ceil.customProgramCacheKey ? M.ceil.customProgramCacheKey() : '';
  M.ceil.onBeforeCompile = (s, r) => {
    if (prev) prev(s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 fn = normalize(cross(dFdx(vTW), dFdy(vTW)));
          if (abs(fn.y) > 0.9 && diffuseColor.r < 0.0025) {
            vec2 q = vTW.xz / 0.625, f = abs(fract(q) - 0.5);
            float ln = smoothstep(0.455, 0.5, max(f.x, f.y));
            float h = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453);
            diffuseColor.rgb *= (0.9 + 0.2 * h) * (1.0 + 0.9 * ln);
          }
        }`);
  };
  M.ceil.customProgramCacheKey = () => `${prevKey}|grade`;
}

export function buildTeto(venue, arch, M, U) {
  const R = venue.ring, outline = arch.outline;
  const inner = inset(outline, 0.3);
  const okAt = (x, z) => Math.hypot(x - R.x, z - R.z) > R.rOut + TETO.KEEP && pointInPoly(x, z, inner);
  const L = new Geo(), H = new Geo(); // L: fitas + placas (opaco); H: halo aditivo no forro
  const Gc = arch.G.ceil, Gm = arch.G.rigMetal;

  // trechos de um segmento que ficam dentro do salão e fora do círculo do teto retrátil
  const pieces = (a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 0.3)), out = [];
    let run = null;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, tm = (t0 + t1) / 2;
      if (okAt(a[0] + dx * tm, a[1] + dz * tm)) { if (run) run[1] = t1; else run = [t0, t1]; } else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
    return out.map(([t0, t1]) => [[a[0] + dx * t0, a[1] + dz * t0], [a[0] + dx * t1, a[1] + dz * t1]]);
  };
  // fita de LED: perfil de 3,5 cm × 3,5 cm encostado em yTop (fundo + duas laterais), pontas estendidas para fechar as quinas.
  // tone: 0 = tom A da cena, 1 = tom B (a cor vem do shader; a do vértice só leva o brilho)
  const rail = (a, b, yTop, tone, haloY = yTop, haloK = 1) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 0.05) return;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux, w = TETO.LED_W / 2, e = w;
    const A = [a[0] - ux * e, a[1] - uz * e], B = [b[0] + ux * e, b[1] + uz * e], y0 = yTop - 0.035;
    const P = (p, s, y) => [p[0] + nx * w * s, y, p[1] + nz * w * s];
    const t = uvScene(tone), uv = [t, t, t, t], col = [TETO.LED_K, TETO.LED_K, TETO.LED_K];
    L.quad(P(A, -1, y0), P(B, -1, y0), P(B, 1, y0), P(A, 1, y0), col, uv);
    L.quad(P(A, 1, y0), P(B, 1, y0), P(B, 1, yTop), P(A, 1, yTop), col, uv);
    L.quad(P(A, -1, y0), P(B, -1, y0), P(B, -1, yTop), P(A, -1, yTop), col, uv);
    if (haloK > 0) { // halo: faixa de 1,8 m, clara no meio e apagada nas bordas (interpolação da cor do vértice)
      const hw = 0.9, k = TETO.HALO_K * haloK, hc = [k, k, k], z0 = [0, 0, 0], yh = haloY - 0.006;
      const Q = (p, s) => [p[0] + nx * hw * s, yh, p[1] + nz * hw * s], C = (p) => [p[0], yh, p[1]];
      H._v(...Q(a, -1), 0, -1, 0, 1, tone, z0); H._v(...Q(b, -1), 0, -1, 0, 1, tone, z0); H._v(...C(b), 0, -1, 0, 1, tone, hc);
      H._v(...Q(a, -1), 0, -1, 0, 1, tone, z0); H._v(...C(b), 0, -1, 0, 1, tone, hc); H._v(...C(a), 0, -1, 0, 1, tone, hc);
      H._v(...C(a), 0, -1, 0, 1, tone, hc); H._v(...C(b), 0, -1, 0, 1, tone, hc); H._v(...Q(b, 1), 0, -1, 0, 1, tone, z0);
      H._v(...C(a), 0, -1, 0, 1, tone, hc); H._v(...Q(b, 1), 0, -1, 0, 1, tone, z0); H._v(...Q(a, 1), 0, -1, 0, 1, tone, z0);
    }
  };
  const line = (pts, yTop, tone, { closed = false, haloY = yTop, haloK = 1 } = {}) => {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) for (const [p, q] of pieces(pts[i], pts[(i + 1) % n])) rail(p, q, yTop, tone, haloY, haloK);
  };
  const scale = (poly, c, k) => poly.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);
  // desloca cada vértice para fora (k > 0) pela bissetriz
  const grow = (poly, d) => inset(poly, -d);

  // degrau de forro rebaixado: fundo em ySoffit, testeira até yAbove; fita de LED no lábio de fora; halo no forro de cima
  const C_TILE = [0.35, 0.35, 0.4], C_FASCIA = [0.28, 0.28, 0.32];
  const soffit = (polyIn, ySoffit, yAbove, tone) => {
    const poly = dedupe(ccw(polyIn));
    Gc.flat(poly, ySoffit, false, C_TILE);
    for (let i = 0; i < poly.length; i++) Gc.wall(poly[i], poly[(i + 1) % poly.length], ySoffit, yAbove, false, C_FASCIA);
    line(grow(poly, 0.03), ySoffit + 0.03, tone, { closed: true, haloY: yAbove });
    return poly;
  };
  const ceilAt = []; // [{poly, y}] do mais baixo para o mais alto (para pendurar as caixas)
  const yA = CEIL - TETO.STEP1, yB = CEIL - TETO.STEP2;
  const tA = 0, tB = 1, tM = 0.5; // tons da cena: A (magenta / verde / azul), B (roxo / verde-água / violeta) e o meio

  // ---- pista: ilha de forro em zigue-zague, dois degraus, contornos concêntricos
  const CI = [14.7, 5.08]; // centro do telão de 4 faces (sobre o bar central): o rebaixo e os LEDs ficam em volta dele
  const A = [[-1.5, -5.5], [6, -3.2], [12.5, -6.6], [20, -4.2], [29, -6.6], [29.8, 2.5], [26.5, 7.5], [29.8, 16.8], [19.5, 14.2], [11, 17.2], [3.5, 13.8], [-2, 16.5], [-1.2, 10.5], [-3.6, 5], [0.2, 0.5]];
  const B = scale(A, CI, 0.62);
  soffit(A, yA, CEIL, tA);
  soffit(B, yB, yA, tM);
  // (o contorno mais de dentro, em escala 0,32, foi retirado: com ele as linhas ficavam juntas demais)
  const contour = scale(A, CI, 1.13);
  // contorno de fora, no forro liso (cortado no aro). Polilinha aberta sem o vértice mais perto do aro (o 13, em
  // [-5,98; 4,99], dentro da folga): com ele os dois trechos vizinhos paravam no meio do forro, como pontas soltas entre
  // os pilares. Dos vértices vizinhos (12 e 14) as fitas descem pelos pilares (ver mais abaixo), que continuam o contorno.
  const gap = contour.reduce((m, p, i) => (Math.hypot(p[0] - R.x, p[1] - R.z) < Math.hypot(contour[m][0] - R.x, contour[m][1] - R.z) ? i : m), 0);
  if (okAt(...contour[gap])) line(contour, CEIL, tB, { closed: true, haloK: 0.8 }); // (se o contorno mudar e nenhum cair na folga)
  else line([...contour.slice(gap + 1), ...contour.slice(0, gap)], CEIL, tB, { haloK: 0.8 });
  ceilAt.push({ poly: B, y: yB }, { poly: A, y: yA });

  // ---- mezanino / camarote: faixa rebaixada que acompanha a parede curva, borda de dentro em dentes
  const D = [[-27, -9.6], [-22.5, -14.5], [-17, -18], [-11, -19.6], [0, -19.4], [10.8, -19.8], [10.5, -15.8], [4, -17], [-3, -15.2], [-9, -16.8], [-13.5, -12.2], [-19.5, -11.3], [-24, -9.8]];
  soffit(D, yA, CEIL, tA);
  ceilAt.push({ poly: D, y: yA });
  line([[-24.5, -7.6], [-14.5, -10.6], [-9.5, -14.3], [7.5, -9.0], [12.3, -11.8]], CEIL, tM);  // diagonais longas sobre o camarote
  line([[23.5, -11.6], [20, -4.2]], CEIL, tB);                                                    // da ilha até o canto do camarote 10
  line([[24.6, 19.4], [29.8, 16.8]], CEIL, tB);
  const stubs = [[[-4.2, 18.3], [-2, 16.5]], [[-4.4, -8.1], [-1.5, -5.5]]]; // diagonais curtas que saem das pontas da ilha (a ponta solta segue para os pilares)
  for (const s of stubs) line(s, CEIL, tB);

  // ---- caixas de som de delay penduradas (0,6 × 0,9 × 0,5 m), apontadas para longe do palco e inclinadas para baixo
  const C_SPK = [0.014, 0.014, 0.016], C_GRILL = [0.05, 0.05, 0.055], C_HW = [0.03, 0.03, 0.034];
  const box = chamferBox(0.05), cube = new THREE.BoxGeometry(1, 1, 1);
  const fz = venue.stage.focus, yAxis = new THREE.Vector3(0, 1, 0), xAxis = new THREE.Vector3(1, 0, 0);
  const underside = (x, z) => { for (const c of ceilAt) if (pointInPoly(x, z, c.poly)) return c.y; return CEIL; };
  // Penduradas logo abaixo do forro de cima delas (centro a SPK_DROP do fundo do forro): com o pé-direito de 6,4 m a base
  // fica a ~4,2–4,6 m da pista e a ~2,2 m do piso do mezanino
  const SPK_DROP = 0.98;
  for (const [x, z] of [[1.2, -2.2], [1.0, 12.6], [21.5, -2.4], [21.5, 13.4], [-5.5, -17.6], [-17.5, -15.0]]) {
    const y = underside(x, z) - SPK_DROP, yaw = Math.atan2(x - fz[0], z - fz[1]);
    const q = new THREE.Quaternion().setFromAxisAngle(yAxis, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, 0.3));
    const at = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
    Gm.add(box, new THREE.Matrix4().compose(at(0, 0, 0), q, new THREE.Vector3(0.6, 0.9, 0.5)), C_SPK);
    Gm.add(cube, new THREE.Matrix4().compose(at(0, 0, 0.252), q, new THREE.Vector3(0.52, 0.8, 0.01)), C_GRILL);
    // forquilha: duas hastes laterais até uma barra acima da caixa, e o tirante até o forro
    const top = y + 0.62, qy = new THREE.Quaternion().setFromAxisAngle(yAxis, yaw);
    for (const s of [-1, 1]) {
      const p = at(s * 0.33, 0, 0);
      Gm.add(cube, new THREE.Matrix4().compose(new THREE.Vector3(p.x, (p.y + top) / 2, p.z), qy, new THREE.Vector3(0.04, top - p.y, 0.05)), C_HW);
    }
    Gm.add(cube, new THREE.Matrix4().compose(new THREE.Vector3(x, top, z), qy, new THREE.Vector3(0.74, 0.05, 0.06)), C_HW);
    const yc = underside(x, z);
    Gm.add(cube, new THREE.Matrix4().compose(new THREE.Vector3(x, (top + yc) / 2, z), qy, new THREE.Vector3(0.035, yc - top, 0.035)), C_HW);
  }

  // ---- placas vermelhas iluminadas (0,9 × 0,3 m) a ~3 m do piso local, nas paredes da pista, camarote e mezanino
  const signCol = [TETO.SIGN_K, TETO.SIGN_K, TETO.SIGN_K], caseCol = [0.32, 0.32, 0.32];
  const sign = (x, z, nx, nz) => {
    const fl = arch.floorAt(x + nx * 0.8, z + nz * 0.8), y = fl + 3.05, tx = -nz, tz = nx, hw = 0.45, hh = 0.15;
    const P = (s, v, d) => [x + tx * hw * s + nx * d, y + hh * v, z + tz * hw * s + nz * d];
    const R0 = [UV_RED, UV_RED, UV_RED, UV_RED];
    // caixa (faces laterais), frente com a arte
    L.quad(P(-1, -1, 0.0), P(1, -1, 0.0), P(1, -1, 0.08), P(-1, -1, 0.08), caseCol, R0);
    L.quad(P(-1, 1, 0.08), P(1, 1, 0.08), P(1, 1, 0.0), P(-1, 1, 0.0), caseCol, R0);
    L.quad(P(-1, -1, 0.0), P(-1, -1, 0.08), P(-1, 1, 0.08), P(-1, 1, 0.0), caseCol, R0);
    L.quad(P(1, -1, 0.08), P(1, -1, 0.0), P(1, 1, 0.0), P(1, 1, 0.08), caseCol, R0);
    // a seta aponta para a direita de quem olha a placa (−t visto de frente): u cresce nessa direção
    L.quad(P(1, -1, 0.081), P(-1, -1, 0.081), P(-1, 1, 0.081), P(1, 1, 0.081), signCol, [[0, V_TOP], [SIGN_U1, V_TOP], [SIGN_U1, 1], [0, 1]]);
  };
  // porta dupla preta sob a placa (maquete 9–11 s e 17–20 s; casa v2 f_003): duas folhas de 0,9 × 2,3 m com fresta no
  // meio, batente e barra antipânico discretos, preto sobre a parede preta. (x, z): face da parede; n: para dentro.
  // Tudo no metal do rig (arch.G.rigMetal): de dia ele levanta pouco e a porta continua preta (no material escuro ela
  // ficava mais clara que a parede); à noite o reflexo fosco das luzes da casa desenha as folhas; no mapa some (o mapa
  // não precisa das portas).
  const C_LEAF = rgb(0x17181b), C_FRAME = rgb(0x09090a), C_GAP = [0.002, 0.002, 0.002], C_BAR = rgb(0x34363b); // em Gm (rigMetal)
  const exitDoor = (x, z, nx, nz) => {
    const fl = arch.floorAt(x + nx * 0.8, z + nz * 0.8), tx = -nz, tz = nx, ax = Math.abs(nx) > 0.5, W = 0.9, HD = 2.3, F = 0.07;
    // caixa: s ao longo da parede, d para dentro (a partir da face), y a partir do piso; ws/hs/ds: tamanhos
    const B = (geo, s, y, d, ws, hs, ds, col) => geo.box(x + tx * s + nx * d, fl + y, z + tz * s + nz * d, ax ? ds : ws, hs, ax ? ws : ds, col);
    for (const sg of [-1, 1]) {
      B(Gm, sg * (W / 2 + 0.004), HD / 2, 0.018, W - 0.008, HD, 0.036, C_LEAF);           // folha
      B(Gm, sg * (W + F / 2), (HD + F) / 2, 0.03, F, HD + F, 0.06, C_FRAME);               // batente lateral
      B(Gm, sg * (W / 2 - 0.02), 1.0, 0.07, W - 0.22, 0.045, 0.035, C_BAR);               // barra antipânico
      for (const e of [0.1, W - 0.14]) B(Gm, sg * e, 1.0, 0.052, 0.04, 0.09, 0.04, C_BAR); // suportes da barra
    }
    B(Gm, 0, HD / 2, 0.012, 0.012, HD, 0.024, C_GAP);                                       // fresta entre as folhas
    B(Gm, 0, HD + F / 2, 0.03, 2 * W + 2 * F, F, 0.06, C_FRAME);                            // batente de cima
  };
  // [x, z, normal para dentro, porta]. porta: deslocamento da porta dupla ao longo da parede em relação à placa (m, no
  // sentido t = (−nz, nx); a seta da placa aponta para −t), ou nada = placa sem porta. Na pista a placa ganha a porta;
  // a do fumódromo oeste já tem as portas do nicho (arch.js) e as do camarote e do mezanino ficam sem porta.
  // Parede sul: as mesas altas M81–M85 (vale o mapa) ficam a ~1,2 m da parede, de x 9,4 a 20,1. A porta da placa de
  // x 9,5 vai para o vão livre entre L28 e M81 (x 7,4), no lado para onde a seta aponta; a placa de x 20,5 fica sem
  // porta: o único vão livre perto dela (x 20,1–24,2) está do lado contrário ao da seta, que já leva à porta de x 7,4.
  for (const [x, z, nx, nz, door] of [
    [32.04, -2.5, -1, 0, 0], [32.04, 11.5, -1, 0, 0], // parede leste da pista
    [9.5, 18.59, 0, -1, -2.1], [20.5, 18.59, 0, -1],  // parede sul
    [28.2, -8.34, 0, 1, 0],                           // canto nordeste
    [22.6, -11.99, 0, 1],                             // fundo do camarote 10 (à direita da placa SPATEN)
    [-32.04, 17.6, 1, 0],                             // sobre a saída do fumódromo (pista)
    [-12.5, 21.89, 0, -1, 0],                         // parede sudoeste
    [8.12, -21.89, 0, 1],                             // sobre a saída do fumódromo (mezanino)
    [-20.15, -17.2, 0.61, 0.79],                      // parede curva do mezanino
  ]) { sign(x, z, nx, nz); if (door !== undefined) exitDoor(x - nx * 0.06 - nz * door, z - nz * 0.06 + nx * door, nx, nz); }

  // ---- tubo de seção quadrada (fitas de LED de cor fixa, barras de luz): 4 faces, material dos dois lados.
  // uv vale na ponta a e uvB na ponta b: com dois tons de cena (uvScene), o shader faz o degradê ao longo do tubo.
  const tube = (a, b, t, col, uv = UV_FIX, uvB = uv) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A).normalize();
    const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? xAxis : yAxis).normalize().multiplyScalar(t / 2);
    const v = new THREE.Vector3().crossVectors(d, u).normalize().multiplyScalar(t / 2);
    const P = (p, su, sv) => p.clone().addScaledVector(u, su).addScaledVector(v, sv).toArray(), UV = [uv, uv, uvB, uvB];
    for (const [s0, s1] of [[[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]], [[-1, 1], [1, 1]]]) L.quad(P(A, ...s0), P(A, ...s1), P(B, ...s1), P(B, ...s0), col, UV);
  };

  // ---- placa SPATEN (casa real, vídeos v1_5/v3_17/v2_40): painel preto de topo reto, laterais verticais curtas e V
  // embaixo, com contorno de LED dourado nas laterais e no V; tubos de luz curtos pendurados DENTRO do painel, logo abaixo
  // da aresta de cima (sem haste acima). Cliente: a propaganda da Spaten fica SÓ na parede do fundo do Lounge 10 — uma
  // placa, presa na parede (sem cabos até o forro). (x, z) = ponto 8 cm à frente da parede; yaw = para onde a face olha (0 = +z).
  // Tubos [lateral × W, cor]: espaçamento irregular, alguns em par; cores quentes misturadas (dourado, laranja, branco-quente).
  const WARM_W = rgb(0xffe2b4);
  const SP_TUBES = [[-0.474, GOLD], [-0.452, WARM_W], [-0.36, GOLD_R], [-0.29, GOLD], [-0.178, WARM_W], [-0.156, GOLD], [-0.068, GOLD_R],
    [0.03, GOLD], [0.112, WARM_W], [0.134, GOLD_R], [0.232, GOLD], [0.316, WARM_W], [0.398, GOLD_R], [0.42, GOLD], [0.474, WARM_W]];
  const rs = rng(1397);
  const spaten = (x, z, yTip, yaw, SW, gap) => {
    const tk = Math.max(0.045, SW * 0.008), bt = Math.max(0.05, SW * 0.0135); // espessura do contorno e dos tubos (os da casa são grossos, ~10 cm)
    const r = [Math.cos(yaw), -Math.sin(yaw)], n = [Math.sin(yaw), Math.cos(yaw)], yTop = yTip + SW * SP_H, yC = yTip + SW * SP_V;
    const W = (s, y, d = 0) => [x + r[0] * s + n[0] * d, y, z + r[1] * s + n[1] * d]; // s: lateral (m), d: para a frente
    const q = new THREE.Quaternion().setFromAxisAngle(yAxis, yaw);
    // painel (pentágono): letras brancas abaixo do limiar do bloom (só o contorno e os tubos brilham)
    const panelK = [0.78, 0.78, 0.78], P = (s, y) => W(s, y, 0.016), T = (s, y) => spUV(s / SW, (y - yTip) / SW), h = SW / 2;
    const pent = [[-h, yTop], [-h, yC], [0, yTip], [h, yC], [h, yTop]];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 4], [4, 2, 3]]) L.tri(P(...pent[a]), P(...pent[b]), P(...pent[c]), panelK, T(...pent[a]), T(...pent[b]), T(...pent[c]));
    // contorno dourado por fora da borda: laterais + V. Pontas em esquadria: as faces de fora se encontram nas quinas e no
    // vértice, sem dentes para fora (eS: quina lateral/V; eV: vértice)
    const gold = mul(GOLD, TETO.SPATEN_K), o = tk / 2, tanA = SP_V * 2, cosA = 1 / Math.hypot(1, tanA), sinA = tanA * cosA;
    const yT = yTip - o / cosA, yB = yT + (h + o) * tanA, eS = (o * (1 - sinA)) / cosA, eV = o * tanA; // vértice e quinas do contorno
    for (const s of [-1, 1]) {
      tube(W(s * (h + o), yTop), W(s * (h + o), yB - eS), tk, gold);
      tube(W(s * (h + o + eS * cosA), yB + eS * sinA), W(-s * eV * cosA, yT - eV * sinA), tk, gold);
    }
    // aresta de cima: caixa preta da parede até a frente dos tubos (os tubos saem dela)
    Gm.add(cube, new THREE.Matrix4().compose(new THREE.Vector3(...W(0, yTop + 0.05, (0.1 - gap) / 2)), q, new THREE.Vector3(SW + 2 * tk, 0.12, gap + 0.1)), C_HW);
    // tubos de luz: comprimentos sorteados, sem descer até o V nem cobrir o selo do letreiro
    const sealTop = yTip + SW * (SP_SEAL.y + SP_SEAL.r) + 0.08, sealX = SW * SP_SEAL.r + 0.12;
    for (const [fs, c] of SP_TUBES) {
      const s = fs * SW, yEdge = yTip + Math.abs(s) * tanA + 0.16, yMin = Math.max(yEdge, Math.abs(s) < sealX ? sealTop : -Infinity);
      const len = Math.min((0.26 + 0.2 * rs()) * SW * 0.5, yTop - 0.04 - yMin), k = TETO.SPATEN_K * (c === WARM_W ? 0.75 : 0.9 + 0.2 * rs());
      if (len > 0.2) tube(W(s, yTop + 0.02, 0.06), W(s, yTop + 0.02 - len, 0.06), bt, mul(c, k));
    }
    for (const sx of [-h * 0.6, 0, h * 0.6]) { // suportes placa → parede (atrás do painel)
      Gm.add(cube, new THREE.Matrix4().compose(new THREE.Vector3(...W(sx, yTop - 0.3, -gap / 2)), q, new THREE.Vector3(0.03, 0.03, gap)), C_HW);
    }
  };
  { // Lounge 10 (camarote, x 12,65..21): a placa fica bem no centro da parede do fundo (z = -12,05, face para a pista)
    // e ocupa praticamente a parede inteira do lounge (cliente). Vértice a 1,6 m do piso do lounge (bem acima do encosto
    // do sofá; da pista, perto do camarote, o 1397 ainda aparece acima do murinho, como no vídeo v3_17); a largura (até
    // 7,2 m) é a que cabe com a caixa de cima a ~0,25 m do forro liso (6,4 m): ~6,6 m. A placa SAÍDA desta parede fica à
    // direita dela (x 22,6) e as telas VODKA & RED BULL não ficam nesta parede.
    const L10 = venue.places.find((p) => p.id === 'L10'), hC = (venue.levels.find((l) => l.id === 'camarote') || { h: 1.2 }).h;
    const cx = L10 ? (Math.min(...L10.poly.map((v) => v[0])) + Math.max(...L10.poly.map((v) => v[0]))) / 2 : 16.82;
    const yTip = hC + 1.6, SW = Math.min(7.2, (CEIL - 0.36 - yTip) / SP_H);
    spaten(cx, -12.05 + 0.08, yTip, 0, SW, 0.08);
  }

  // ---- mangueiras de LED nos pilares (cliente: os cubos de LED dos pilares saem; as mangueiras do teto descem por eles).
  // Os pilares ficam embaixo do aro do teto retrátil; só a quina do lado da pista voltada para fora do aro sobe livre até
  // o forro. Duas fitas do forro chegam a essa quina pelo lado de fora do aro — uma do vértice do contorno da ilha que
  // aponta para o pilar, outra da ponta solta da diagonal curta (fecham um "V", como o zigue-zague do resto) — e dali
  // a mangueira desce. As outras três quinas saem de um anel logo abaixo do fundo do aro. Tudo termina a PILAR_Y0 do piso.
  // Mesmo perfil fino, cor de cena e Geo L das fitas: nenhuma draw call nova. Degradê de cena pela altura: tom B no alto
  // (o das fitas do forro de onde saem) e tom A perto do piso. Só com o tom B o pilar ficava roxo na cena magenta e
  // violeta na azul, quase igual: não parecia trocar de cor junto com o resto da casa.
  // Os trechos verticais e a chegada ao pilar não passam por okAt (que cortaria tudo perto do aro).
  {
    const w = TETO.LED_W, hw = PILAR_W / 2, off = hw + 0.01 + w / 2; // eixo da mangueira: 1 cm fora das faces do pilar
    const yAro = CEIL - ROOF.COLLAR_DROP, yRing = yAro - 0.08, col = [TETO.PILAR_K, TETO.PILAR_K, TETO.PILAR_K];
    const rAt = (x, z) => Math.hypot(x - R.x, z - R.z);
    // halo nas faces: faixa de 0,3 m a partir da quina, clara junto da mangueira e apagada na outra ponta
    const hc = [TETO.PILAR_HALO, TETO.PILAR_HALO, TETO.PILAR_HALO], h0 = [0, 0, 0];
    for (const P of PILARES) {
      const corners = [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([sx, sz]) => ({ sx, sz, x: P.x + sx * off, z: P.z + sz * off }));
      const y0 = arch.floorAt(P.x + off, P.z) + TETO.PILAR_Y0;
      const toneAt = (y) => tA + (tB - tA) * Math.min(1, Math.max(0, (y - y0) / (CEIL - y0))); // A no pé, B no forro
      const haloFace = (a, b, ya, yb) => { // a: na quina (claro), b: para dentro da face (apagado); 6 mm fora da face
        const V = (p, y, cc) => H._v(p[0], y, p[1], 0, 0, 0, 1, toneAt(y), cc);
        V(a, ya, hc); V(b, ya, h0); V(b, yb, h0); V(a, ya, hc); V(b, yb, h0); V(a, yb, hc);
      };
      // quina livre (fora do aro): a mais longe do centro do aro
      const free = corners.reduce((m, c) => (rAt(c.x, c.z) > rAt(m.x, m.z) ? c : m));
      for (const c of corners) {
        const yTop = c === free && rAt(c.x, c.z) > R.rOut + 0.03 ? CEIL : yAro - 0.005;
        tube([c.x, y0, c.z], [c.x, yTop, c.z], w, col, uvScene(toneAt(y0)), uvScene(toneAt(yTop)));
        // halo nas duas faces vizinhas à quina
        const fx = P.x + c.sx * (hw + 0.006), fz = P.z + c.sz * (hw + 0.006), cx = P.x + c.sx * hw, cz = P.z + c.sz * hw, yh = Math.min(yTop, yAro);
        haloFace([fx, cz], [fx, cz - c.sz * 0.3], y0, yh);
        haloFace([cx, fz], [cx - c.sx * 0.3, fz], y0, yh);
      }
      // anel logo abaixo do aro amarrando as quatro quinas
      const uvRing = uvScene(toneAt(yRing));
      for (let i = 0; i < 4; i++) { const a = corners[i], b = corners[(i + 1) % 4]; tube([a.x, yRing, a.z], [b.x, yRing, b.z], w, col, uvRing); }
      // fitas do forro até a quina livre: do vértice do contorno da ilha mais perto do pilar e da ponta solta da diagonal curta
      // (sem nenhum ponto fora da folga do aro — se o contorno ou TETO.KEEP mudarem —, a fita é pulada em vez de quebrar o mundo)
      const near = (pts) => pts.filter(([x, z]) => okAt(x, z)).reduce((m, p) => (!m || Math.hypot(p[0] - P.x, p[1] - P.z) < Math.hypot(m[0] - P.x, m[1] - P.z) ? p : m), null);
      for (const src of [near(contour), near(stubs.map((s) => s[0]))]) if (src) rail(src, [free.x, free.z], CEIL, tB, CEIL, 0.8);
    }
  }

  // ---- halo azul-ciano no forro sobre o bar do mezanino (maquete 46–48 s): a luz do painel retroiluminado sobe pela parede
  // do fundo, lava o forro alto junto da parede e a borda curva do rebaixo do mezanino (testeira e fundo), mais forte logo
  // acima do painel (#1b3a55) e apagando para longe (#0e1623). Na parede a mancha nasce na largura do topo do painel e
  // abre para cima (sem borda reta ao lado dele). Aditivo no H: some de dia e no mapa. Grades pequenas com a cor por
  // vértice (degradê pela interpolação).
  {
    const b = venue.bars.find((q) => q.id === 'bar-topo'), pn = b && arch.anchors[b.id + ':painel'];
    if (pn) {
      const xa = Math.min(pn.a[0], pn.b[0]), xb = Math.max(pn.a[0], pn.b[0]), yP = pn.a[1], yC = CEIL - 0.006, yS = yA - 0.005;
      const zW = b.z - b.d / 2 - 0.04 + 0.006, OPEN = 1.3, X0 = xa - OPEN, X1 = xb + OPEN; // face da parede; quanto a mancha abre
      // borda do rebaixo do mezanino (D) do lado da parede: o z mais perto da parede entre as arestas de D que cruzam x
      const zEdge = (x) => {
        let z = null;
        for (let i = 0; i < D.length; i++) {
          const a = D[i], c = D[(i + 1) % D.length]; if ((a[0] - x) * (c[0] - x) > 0 || a[0] === c[0]) continue;
          const zz = a[1] + ((c[1] - a[1]) * (x - a[0])) / (c[0] - a[0]); if (z === null || zz < z) z = zz;
        }
        return z === null ? zW + 2.5 : z;
      };
      const k = TETO.BAR_HALO, NEAR = mul([0.02, 0.075, 0.17], k), TOP = mul([0.011, 0.042, 0.096], k), FAR = [0, 0, 0];
      const fx = (u) => Math.pow(Math.sin(Math.PI * u), 0.9), mixc = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
      const wash = (pt, colAt, nu, vs) => {
        const V = (u, v) => { const p = pt(u, v); H._v(p[0], p[1], p[2], 0, 0, 0, 0, 0, mul(colAt(v), Math.max(0, fx(u)))); };
        for (let i = 0; i < nu; i++) for (let j = 0; j + 1 < vs.length; j++) {
          const u0 = i / nu, u1 = (i + 1) / nu, v0 = vs[j], v1 = vs[j + 1];
          V(u0, v0); V(u1, v0); V(u1, v1); V(u0, v0); V(u1, v1); V(u0, v1);
        }
      };
      const xAt = (u) => X0 + (X1 - X0) * u;
      // parede: forte nos primeiros ~0,5 m acima do painel, decaindo até TOP no forro; o pé entra em ~1 cm
      wash((u, v) => { const o = OPEN * v; return [xa - o + (xb - xa + 2 * o) * u, yP + (yC - yP) * v, zW]; },
        (v) => mul(mixc(TOP, NEAR, Math.exp(-v / 0.16)), 0.35 + 0.65 * Math.min(1, v / 0.012)), 20, [0, 0.012, 0.04, 0.09, 0.16, 0.26, 0.4, 0.6, 0.8, 1]);
      // forro alto, da parede até a borda do rebaixo
      wash((u, v) => { const x = xAt(u); return [x, yC, zW + (zEdge(x) - 0.01 - zW) * v]; }, (v) => mixc(TOP, mul(TOP, 0.8), v), 20, [0, 1]);
      // testeira do rebaixo (olha para a parede e o painel) e o fundo dele, apagando para dentro do mezanino
      wash((u, v) => { const x = xAt(u); return [x, yS + (yC - yS) * v, zEdge(x) - 0.006]; }, () => mul(TOP, 0.9), 20, [0, 1]);
      wash((u, v) => { const x = xAt(u); return [x, yS, zEdge(x) + 1.8 * v]; }, (v) => mixc(mul(TOP, 0.75), FAR, Math.pow(v, 0.7)), 20, [0, 0.15, 0.35, 0.6, 1]);
    }
  }

  // ---- painel amarelo com o logotipo na frente da cabine do DJ (no lugar dos filetes; a cabine fica onde está)
  // Painel de ~4,7 × 0,75 m (≈ 0,7 da largura do telão, como na maquete; baixo porque a cabine fica no tablado, à frente do
  // telão, ver arch.js): a faixa da arte (3 logotipos, proporção ~4,2:1) fica no meio, com a altura do painel, e as pontas
  // continuam no amarelo liso da borda da faixa (sem esticar o logotipo).
  if (arch.anchors.dj) {
    const d = arch.anchors.dj, x = d.x + 0.004, hw = d.w / 2 - 0.12, hh = (d.y1 - d.y0) / 2, yc = (d.y0 + d.y1) / 2;
    const aw = Math.min(hw, (hh * 512) / (DJ_Y1 - DJ_Y0)); // meia-largura da arte com a proporção da textura
    const v0 = 1 - DJ_Y1 / 512, v1 = 1 - DJ_Y0 / 512, k = [TETO.DJ_K, TETO.DJ_K, TETO.DJ_K];
    // visto da pista (olhando para −x) a direita é −z: u cresce para −z
    const strip = (za, zb, u0, u1) => L.quad([x, yc - hh, za], [x, yc - hh, zb], [x, yc + hh, zb], [x, yc + hh, za], k, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    strip(d.z + aw, d.z - aw, 0, 1);
    if (hw - aw > 0.01) { strip(d.z + hw, d.z + aw, 0.004, 0.02); strip(d.z - aw, d.z - hw, 0.98, 0.996); } // pontas: amarelo liso
  }

  // ---- linha de LED vermelha no pé da frente do mezanino, ao longo do camarote (maquete 51/56/68 s; casa v1_38): rodapé
  // de LED na própria face do mezanino, a CAM_Y0..CAM_Y1 do piso do patamar (acima da base dos lounges, que vão até a
  // face), acompanhando o arco de 'camarote-arco' até o alto da escada grande e subindo os degraus da arquibancada. Fica
  // atrás dos encostos dos sofás de L6–L9 (que encostam na face) e aparece no corredor e nos vãos entre os lounges.
  // Vai no material aceso do salão (arch.G.emis) marcado com MAP_FADE_UV, que some no mapa (materials.js); o halo fraco
  // no piso vai no H (some de dia e no mapa). Nenhuma draw call nova.
  {
    const cam = venue.platforms.find((p) => p.id === CAM_TIERS.platform), hMez = (venue.levels.find((l) => l.id === 'mezanino') || { h: 2.4 }).h;
    const P = cam ? dedupe(ccw(cam.poly)) : [], n = P.length;
    // aresta do fundo = a que encosta no mezanino (polígono anti-horário: o lado de fora fica à direita do percurso)
    const back = P.map((a, i) => {
      const b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) return false;
      return arch.platAt((a[0] + b[0]) / 2 + ((b[1] - a[1]) / L) * 0.3, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / L) * 0.3) >= hMez - 0.01;
    });
    let run = null; // maior sequência contínua de arestas do fundo
    for (let s = 0; s < n; s++) {
      if (!back[s] || back[(s + n - 1) % n]) continue;
      let len = 1; while (len < n && back[(s + len) % n]) len++;
      if (!run || len > run.len) run = { s, len };
    }
    if (run) {
      const F = inset(P, 0.01), G = inset(P, 0.008), Q = inset(P, 0.2), HO = inset(P, 0.012), HI = inset(P, TETO.CAM_HALO_D);
      // halo: no tampo da base onde há lounge, no piso do patamar no resto
      const lounges = venue.places.filter((q) => q.level === cam.level && q.poly).map((q) => { const poly = dedupe(ccw(q.poly)), c = centroid(poly); return { poly, y: arch.platAt(c[0], c[1]) + BASE_H }; });
      const yAt = (x, z) => { for (const q of lounges) if (pointInPoly(x, z, q.poly)) return q.y; return arch.platAt(x, z); };
      const RED = rgb(0xff4a2a), col = mul(RED, TETO.CAM_K), hc = mul(RED, TETO.CAM_HALO), z0 = [0, 0, 0], E = arch.G.emis;
      const Y0 = TETO.CAM_Y0, Y1 = TETO.CAM_Y1, uvF = [MAP_FADE_UV, MAP_FADE_UV, MAP_FADE_UV, MAP_FADE_UV];
      const at = (A, i, j, t) => [A[i][0] + (A[j][0] - A[i][0]) * t, A[i][1] + (A[j][1] - A[i][1]) * t];
      const strip = (a, b, ya, yb) => E.quad([a[0], ya, a[1]], [b[0], ya, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]], col, uvF);
      const halo = (a, b, c, d, y) => { // a, b: junto da face (claro); c, d: longe (apagado)
        H._v(a[0], y, a[1], 0, 1, 0, 0, 0, hc); H._v(b[0], y, b[1], 0, 1, 0, 0, 0, hc); H._v(c[0], y, c[1], 0, 1, 0, 0, 0, z0);
        H._v(a[0], y, a[1], 0, 1, 0, 0, 0, hc); H._v(c[0], y, c[1], 0, 1, 0, 0, 0, z0); H._v(d[0], y, d[1], 0, 1, 0, 0, 0, z0);
      };
      let yPrev = null;
      for (let k = 0; k < run.len; k++) {
        const i = (run.s + k) % n, j = (i + 1) % n, steps = Math.max(1, Math.ceil(Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]) / 0.05));
        // piso do patamar (sem a base dos lounges) e altura do halo, amostrados a cada 5 cm
        const fl = [], hy = [];
        for (let s = 0; s < steps; s++) { const t = (s + 0.5) / steps, q = at(Q, i, j, t), h = at(HI, i, j, t); fl.push(arch.platAt(q[0], q[1])); hy.push(yAt((q[0] + h[0]) / 2, (q[1] + h[1]) / 2)); }
        for (let s0 = 0, s = 1; s <= steps; s++) { // trechos de piso e halo constantes
          if (s < steps && Math.abs(fl[s] - fl[s0]) < 1e-4 && Math.abs(hy[s] - hy[s0]) < 1e-4) continue;
          const ta = s0 / steps, tb = s / steps, y = fl[s0], fa = at(F, i, j, ta), fb = at(F, i, j, tb);
          if (yPrev !== null && Math.abs(yPrev - y) > 1e-4) { // degrau: o rodapé sobe (ou desce) na face
            const dx = fb[0] - fa[0], dz = fb[1] - fa[1], l = Math.hypot(dx, dz) || 1, w = (TETO.CAM_Y1 - TETO.CAM_Y0) / 2;
            strip([fa[0] - (dx / l) * w, fa[1] - (dz / l) * w], [fa[0] + (dx / l) * w, fa[1] + (dz / l) * w], Math.min(yPrev, y) + Y0, Math.max(yPrev, y) + Y1);
          }
          strip(fa, fb, y + Y0, y + Y1);
          halo(at(HO, i, j, ta), at(HO, i, j, tb), at(HI, i, j, tb), at(HI, i, j, ta), hy[s0] + 0.004);
          { // brilho na face, acima do filete
            const ga = at(G, i, j, ta), gb = at(G, i, j, tb), y1 = y + Y1, y2 = y1 + 0.3, h2 = mul(hc, 0.7);
            H._v(ga[0], y1, ga[1], 0, 0, 0, 0, 0, h2); H._v(gb[0], y1, gb[1], 0, 0, 0, 0, 0, h2); H._v(gb[0], y2, gb[1], 0, 0, 0, 0, 0, z0);
            H._v(ga[0], y1, ga[1], 0, 0, 0, 0, 0, h2); H._v(gb[0], y2, gb[1], 0, 0, 0, 0, 0, z0); H._v(ga[0], y2, ga[1], 0, 0, 0, 0, 0, z0);
          }
          yPrev = y; s0 = s;
        }
      }
    }
  }

  // ---- bordas do camarote/mezanino: a fita âmbar sob o lábio (arch.js) banha a testeira e um pouco do piso embaixo
  for (const [p0, p1, ox, oz, low, top] of arch.edgeRuns || []) {
    const hgt = top - low; if (hgt < 0.08) continue;
    const yA0 = top - 0.075, yA1 = top - Math.min(0.75, hgt - 0.02), wc = mul(AMBER, TETO.EDGE_WASH), fc = mul(AMBER, TETO.EDGE_FLOOR * Math.min(1, hgt / 0.8)), z0 = [0, 0, 0];
    const o = 0.022, a = [p0[0] + ox * o, p0[1] + oz * o], b = [p1[0] + ox * o, p1[1] + oz * o];
    H._v(a[0], yA0, a[1], ox, 0, oz, 0, 0, wc); H._v(b[0], yA0, b[1], ox, 0, oz, 0, 0, wc); H._v(b[0], yA1, b[1], ox, 0, oz, 0, 0, z0);
    H._v(a[0], yA0, a[1], ox, 0, oz, 0, 0, wc); H._v(b[0], yA1, b[1], ox, 0, oz, 0, 0, z0); H._v(a[0], yA1, a[1], ox, 0, oz, 0, 0, z0);
    const fo = 0.6, yf = low + 0.008, c = [p0[0] + ox * fo, p0[1] + oz * fo], d = [p1[0] + ox * fo, p1[1] + oz * fo];
    H._v(p0[0], yf, p0[1], 0, 1, 0, 0, 0, fc); H._v(c[0], yf, c[1], 0, 1, 0, 0, 0, z0); H._v(d[0], yf, d[1], 0, 1, 0, 0, 0, z0);
    H._v(p0[0], yf, p0[1], 0, 1, 0, 0, 0, fc); H._v(d[0], yf, d[1], 0, 1, 0, 0, 0, z0); H._v(p1[0], yf, p1[1], 0, 1, 0, 0, 0, fc);
  }

  // ---- malhas (dentro de arch.rig: somem na vista de cima)
  const atlas = makeAtlas();
  const mLed = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, side: THREE.DoubleSide });
  ledPatch(mLed, U, 0.12, 0.6);
  const mHalo = haloMaterial(U);
  const mk = (geo, mat, reflect, order = 0) => {
    const m = new THREE.Mesh(geo.build(), mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order;
    if (reflect) m.layers.enable(REFLECT_LAYER);
    arch.rig.add(m); return m;
  };
  const led = mk(L, mLed, true), halo = mk(H, mHalo, false, 4);
  acousticGrid(M);
  aroPatch(M.ceil, U, R, CEIL); // tambor vermelho do aro do teto retrátil (roof.js)
  return { led, halo };
}
