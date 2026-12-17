// Teto e salão (como no vídeo da casa funcionando): forro escuro e liso de placas acústicas com degraus de forro
// rebaixado contornados por LED magenta/roxo em zigue-zague, linhas diagonais longas, caixas de som de delay
// penduradas e plaquinhas vermelhas iluminadas nas paredes. Tudo que fica no alto vai para arch.rig / arch.ceilG
// (somem na vista de cima). Custo: 3 draw calls (LED + placas numa malha só, reflexo dela, halo aditivo).
import * as THREE from 'three';
import { Geo, rgb, chamferBox, pointInPoly, inset, ccw, dedupe } from './util.js';
import { CEIL, REFLECT_LAYER } from './arch.js';

const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const PINK = rgb(0xff3cd2), PURPLE = rgb(0xc040ff);
export const TETO = {
  LED_K: 2.0,        // brilho das linhas de LED (acima de ~0,85 entra no bloom)
  HALO_K: 0.1,       // brilho do halo que a fita joga no forro
  LED_W: 0.035,      // largura da fita (m): traço fino, como no vídeo
  SIGN_K: 1.55,      // brilho das placas vermelhas
  STEP1: 0.35,       // 1º degrau do forro rebaixado (m abaixo do teto)
  STEP2: 0.7,        // 2º degrau
  KEEP: 0.8,         // folga além do aro do teto retrátil (nada de LED por dentro do círculo)
};
// atlas 512×128: placa (u 0..0,75) e um quadrado branco (u ≈ 0,94) para as fitas de LED
const UV_W = [0.94, 0.5], UV_RED = [0.012, 0.5];
const SIGN_U1 = 0.75;

function makeAtlas() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#fff'; g.fillRect(416, 0, 96, 128);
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

// escurece de dia (uDay) no fragmento: LED quase apaga, placas ficam acesas mais fracas
function dayDim(mat, U, key, ledK, signK) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uDay = U.day;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${mat.map ? `diffuseColor.rgb *= mix(1.0, vMapUv.x < ${SIGN_U1 + 0.01} ? ${signK.toFixed(2)} : ${ledK.toFixed(2)}, uDay);` : `diffuseColor.rgb *= mix(1.0, ${ledK.toFixed(2)}, uDay);`}`);
  };
  mat.customProgramCacheKey = () => key;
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
  // fita de LED: perfil de 3,5 cm × 3,5 cm encostado em yTop (fundo + duas laterais), pontas estendidas para fechar as quinas
  const rail = (a, b, yTop, col, haloY = yTop, haloK = 1) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 0.05) return;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux, w = TETO.LED_W / 2, e = w;
    const A = [a[0] - ux * e, a[1] - uz * e], B = [b[0] + ux * e, b[1] + uz * e], y0 = yTop - 0.035;
    const P = (p, s, y) => [p[0] + nx * w * s, y, p[1] + nz * w * s];
    const uv = [UV_W, UV_W, UV_W, UV_W];
    L.quad(P(A, -1, y0), P(B, -1, y0), P(B, 1, y0), P(A, 1, y0), col, uv);
    L.quad(P(A, 1, y0), P(B, 1, y0), P(B, 1, yTop), P(A, 1, yTop), col, uv);
    L.quad(P(A, -1, y0), P(B, -1, y0), P(B, -1, yTop), P(A, -1, yTop), col, uv);
    if (haloK > 0) { // halo: faixa de 1,8 m, clara no meio e apagada nas bordas (interpolação da cor do vértice)
      const hw = 0.9, hc = mul(col, (TETO.HALO_K / TETO.LED_K) * haloK), z0 = [0, 0, 0], yh = haloY - 0.006;
      const Q = (p, s) => [p[0] + nx * hw * s, yh, p[1] + nz * hw * s], C = (p) => [p[0], yh, p[1]];
      H._v(...Q(a, -1), 0, -1, 0, 0, 0, z0); H._v(...Q(b, -1), 0, -1, 0, 0, 0, z0); H._v(...C(b), 0, -1, 0, 0, 0, hc);
      H._v(...Q(a, -1), 0, -1, 0, 0, 0, z0); H._v(...C(b), 0, -1, 0, 0, 0, hc); H._v(...C(a), 0, -1, 0, 0, 0, hc);
      H._v(...C(a), 0, -1, 0, 0, 0, hc); H._v(...C(b), 0, -1, 0, 0, 0, hc); H._v(...Q(b, 1), 0, -1, 0, 0, 0, z0);
      H._v(...C(a), 0, -1, 0, 0, 0, hc); H._v(...Q(b, 1), 0, -1, 0, 0, 0, z0); H._v(...Q(a, 1), 0, -1, 0, 0, 0, z0);
    }
  };
  const line = (pts, yTop, col, { closed = false, haloY = yTop, haloK = 1 } = {}) => {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) for (const [p, q] of pieces(pts[i], pts[(i + 1) % n])) rail(p, q, yTop, col, haloY, haloK);
  };
  const scale = (poly, c, k) => poly.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);
  // desloca cada vértice para fora (k > 0) pela bissetriz
  const grow = (poly, d) => inset(poly, -d);

  // degrau de forro rebaixado: fundo em ySoffit, testeira até yAbove; fita de LED no lábio de fora; halo no forro de cima
  const C_TILE = [0.35, 0.35, 0.4], C_FASCIA = [0.28, 0.28, 0.32];
  const soffit = (polyIn, ySoffit, yAbove, col) => {
    const poly = dedupe(ccw(polyIn));
    Gc.flat(poly, ySoffit, false, C_TILE);
    for (let i = 0; i < poly.length; i++) Gc.wall(poly[i], poly[(i + 1) % poly.length], ySoffit, yAbove, false, C_FASCIA);
    line(grow(poly, 0.03), ySoffit + 0.03, col, { closed: true, haloY: yAbove });
    return poly;
  };
  const ceilAt = []; // [{poly, y}] do mais baixo para o mais alto (para pendurar as caixas)
  const yA = CEIL - TETO.STEP1, yB = CEIL - TETO.STEP2;
  const cPink = mul(PINK, TETO.LED_K), cPurple = mul(PURPLE, TETO.LED_K), cMid = mul(mix(PINK, PURPLE, 0.5), TETO.LED_K);

  // ---- pista: ilha de forro em zigue-zague, dois degraus, contornos concêntricos
  const CI = [14.7, 5.08]; // centro do telão de 4 faces (sobre o bar central): o rebaixo e os LEDs ficam em volta dele
  const A = [[-1.5, -5.5], [6, -3.2], [12.5, -6.6], [20, -4.2], [29, -6.6], [29.8, 2.5], [26.5, 7.5], [29.8, 16.8], [19.5, 14.2], [11, 17.2], [3.5, 13.8], [-2, 16.5], [-1.2, 10.5], [-3.6, 5], [0.2, 0.5]];
  const B = scale(A, CI, 0.62);
  soffit(A, yA, CEIL, cPink);
  soffit(B, yB, yA, cMid);
  // (o contorno mais de dentro, em escala 0,32, foi retirado: com ele as linhas ficavam juntas demais)
  line(scale(A, CI, 1.13), CEIL, cPurple, { closed: true, haloK: 0.8 }); // contorno de fora, no forro liso (cortado no aro)
  ceilAt.push({ poly: B, y: yB }, { poly: A, y: yA });

  // ---- mezanino / camarote: faixa rebaixada que acompanha a parede curva, borda de dentro em dentes
  const D = [[-27, -9.6], [-22.5, -14.5], [-17, -18], [-11, -19.6], [0, -19.4], [10.8, -19.8], [10.5, -15.8], [4, -17], [-3, -15.2], [-9, -16.8], [-13.5, -12.2], [-19.5, -11.3], [-24, -9.8]];
  soffit(D, yA, CEIL, cPink);
  ceilAt.push({ poly: D, y: yA });
  line([[-24.5, -7.6], [-14.5, -10.6], [-9.5, -14.3], [7.5, -9.0], [12.3, -11.8]], CEIL, cMid);  // diagonais longas sobre o camarote
  line([[23.5, -11.6], [20, -4.2]], CEIL, cPurple);                                                    // da ilha até o canto do camarote 10
  line([[24.6, 19.4], [29.8, 16.8]], CEIL, cPurple);
  line([[-4.2, 18.3], [-2, 16.5]], CEIL, cPurple);
  line([[-4.4, -8.1], [-1.5, -5.5]], CEIL, cPurple);

  // ---- caixas de som de delay penduradas (0,6 × 0,9 × 0,5 m), apontadas para longe do palco e inclinadas para baixo
  const C_SPK = [0.014, 0.014, 0.016], C_GRILL = [0.05, 0.05, 0.055], C_HW = [0.03, 0.03, 0.034];
  const box = chamferBox(0.05), cube = new THREE.BoxGeometry(1, 1, 1);
  const fz = venue.stage.focus, yAxis = new THREE.Vector3(0, 1, 0), xAxis = new THREE.Vector3(1, 0, 0);
  const underside = (x, z) => { for (const c of ceilAt) if (pointInPoly(x, z, c.poly)) return c.y; return CEIL; };
  for (const [x, z, y] of [[1.2, -2.2, 7.0], [1.0, 12.6, 7.0], [21.5, -2.4, 7.1], [21.5, 13.4, 7.1], [-5.5, -17.6, 7.3], [-17.5, -15.0, 7.3]]) {
    const yaw = Math.atan2(x - fz[0], z - fz[1]);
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
    L.quad(P(1, -1, 0.081), P(-1, -1, 0.081), P(-1, 1, 0.081), P(1, 1, 0.081), signCol, [[0, 0], [SIGN_U1, 0], [SIGN_U1, 1], [0, 1]]);
  };
  // [x, z, normal para dentro]
  for (const [x, z, nx, nz] of [
    [32.04, -2.5, -1, 0], [32.04, 11.5, -1, 0],      // parede leste da pista
    [9.5, 18.59, 0, -1], [20.5, 18.59, 0, -1],       // parede sul
    [28.2, -8.34, 0, 1],                             // canto nordeste
    [17.2, -11.99, 0, 1],                            // fundo do camarote 10
    [-32.04, 17.6, 1, 0],                            // sobre a saída do fumódromo (pista)
    [-12.5, 21.89, 0, -1],                           // parede sudoeste
    [8.12, -21.89, 0, 1],                            // sobre a saída do fumódromo (mezanino)
    [-20.15, -17.2, 0.61, 0.79],                     // parede curva do mezanino
  ]) sign(x, z, nx, nz);

  // ---- malhas (dentro de arch.rig: somem na vista de cima)
  const atlas = makeAtlas();
  const mLed = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, side: THREE.DoubleSide });
  dayDim(mLed, U, 'teto-led', 0.12, 0.6);
  const mHalo = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  dayDim(mHalo, U, 'teto-halo', 0.0, 0.0);
  const mk = (geo, mat, reflect, order = 0) => {
    const m = new THREE.Mesh(geo.build(), mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order;
    if (reflect) m.layers.enable(REFLECT_LAYER);
    arch.rig.add(m); return m;
  };
  const led = mk(L, mLed, true), halo = mk(H, mHalo, false, 4);
  acousticGrid(M);
  return { led, halo };
}
