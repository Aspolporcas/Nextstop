// Pessoa do público (e bartenders): corpo com proporção de gente — camiseta de manga curta da casa, calça, tênis,
// pescoço, cabeça com traços leves e cabelo (curto, raspado, comprido ou coque). Uma malha indexada só, instanciada
// em publico.js (~1,5 mil triângulos, dos quais ~1,1 mil à vista: as variações escondidas saem do recorte);
// pés em y = 0, frente para +z, ~1,77 m antes da escala por instância.
//
// Atributos por vértice:
//   aPart  material: 0 camiseta, 1 pele, 3 tela do celular, 4 cabelo, 5 calça, 7 tênis, 8 copo
//   aGrp   peça que liga/desliga por instância (aInfo / aLook em publico.js): 0 sempre, 1 braço direito abaixado,
//          2 braço levantado, 3 celular, 4 braço com copo, 5 copo, 6 cabelo comprido, 7 coque
//   aUv    camiseta: (u, v) dentro do quadro da estampa; v ≥ 2 marca a frente (v − 2 é a altura). Copo: v = altura 0..1.
//
// Camisetas: as quatro da casa (foto do cliente). Costas = recorte da foto (camisetas.jpg, gerado por
// tools/digitize/camisetas.py); frente = tecido liso com o logo no meio do peito, desenhada aqui num canvas.
import * as THREE from 'three';
import camisetasJpg from './camisetas.jpg';
import logos from '../brand/logo.json';

const V3 = THREE.Vector3;
// quadros do atlas: 4 camisetas × (costas em cima, frente embaixo); GUT = margem lisa contra o vazamento do mipmap
// A estampa vai projetada de trás (como tecido plano): 90% do quadro cobrem a largura do tronco (2·rx) e a altura
// mantém a proporção da foto — y0..top; abaixo de y0 é tecido liso até a barra. Fica ~80% do tamanho real, inteira à vista.
export const SHIRT = { n: 4, tw: 256, th: 336, gut: 8, hem: 0.84, y0: 0.925, top: 1.47, span: 0.9, chest: 0.19 };
const P = { SHIRT: 0, SKIN: 1, PHONE: 3, HAIR: 4, PANTS: 5, SHOE: 7, CUP: 8 };
const GR = { ALL: 0, R_DOWN: 1, R_UP: 2, PHONE: 3, R_CUP: 4, CUP: 5, LONG: 6, BUN: 7 };

// ------------------------------------------------------------------ montagem da malha
class Mesh {
  constructor() { this.p = []; this.n = []; this.part = []; this.grp = []; this.uv = []; this.idx = []; }
  v(p, n, part, grp, u = 0, w = 0) { this.p.push(p); this.n.push(n); this.part.push(part); this.grp.push(grp); this.uv.push(u, w); return this.p.length - 1; }
  tri(a, b, c) {
    const P = this.p, f = new V3().subVectors(P[b], P[a]).cross(new V3().subVectors(P[c], P[a]));
    if (f.lengthSq() < 1e-14) return; // polo da esfera: triângulo degenerado
    const s = new V3().add(this.n[a]).add(this.n[b]).add(this.n[c]);
    if (f.dot(s) >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b); // face para fora, do lado das normais
  }
  grid(cols, rows, base) {
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = base + i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      this.tri(a, c, b); this.tri(b, c, d);
    }
  }
  geometry() {
    const n = this.p.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    this.p.forEach((p, i) => pos.set([p.x, p.y, p.z], i * 3));
    this.n.forEach((v, i) => nor.set([v.x, v.y, v.z], i * 3));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(this.part), 1));
    g.setAttribute('aGrp', new THREE.BufferAttribute(new Float32Array(this.grp), 1));
    g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    return g;
  }
}

// tubo de anéis elípticos ao longo de uma linha: rx no eixo lateral (x), rz no eixo frente/trás
function tube(M, rings, { seg = 8, a0 = 0, a1 = Math.PI * 2, part, grp = GR.ALL, uv = null }) {
  const base = M.p.length;
  rings.forEach((r, i) => {
    const t = new V3().subVectors(rings[Math.min(i + 1, rings.length - 1)].c, rings[Math.max(i - 1, 0)].c).normalize();
    const b = new V3(1, 0, 0).addScaledVector(t, -t.x);
    if (b.lengthSq() < 1e-6) b.set(0, 0, 1).addScaledVector(t, -t.z);
    b.normalize();
    const f = new V3().crossVectors(b, t);
    for (let j = 0; j <= seg; j++) {
      const a = a0 + (a1 - a0) * j / seg, s = Math.sin(a), c = Math.cos(a);
      const p = r.c.clone().addScaledVector(b, s * r.rx).addScaledVector(f, c * r.rz);
      const n = new V3().addScaledVector(b, s / r.rx).addScaledVector(f, c / r.rz).normalize();
      const [u, w] = uv ? uv(j / seg, r, a) : [0, 0];
      M.v(p, n, part, grp, u, w);
    }
  });
  M.grid(seg, rings.length - 1, base);
}
const R = (x, y, z, rx, rz = rx) => ({ c: new V3(x, y, z), rx, rz });

// elipsoide em latitude/longitude; cut(az) corta a calota (cabelo: linha do cabelo mais alta na testa)
function ellipsoid(M, c, rx, ry, rz, { w = 10, h = 8, part, grp = GR.ALL, cut = null, deform = null, uv = null }) {
  const base = M.p.length;
  for (let i = 0; i <= h; i++) for (let j = 0; j <= w; j++) {
    const az = Math.PI * 2 * j / w, lat = (cut ? cut(az) : Math.PI) * i / h;
    const sx = Math.sin(lat) * Math.sin(az), sy = Math.cos(lat), sz = Math.sin(lat) * Math.cos(az);
    const p = new V3(sx * rx, sy * ry, sz * rz), n = new V3(sx / rx, sy / ry, sz / rz).normalize();
    if (deform) deform(p, n, az, lat);
    const [u, wv] = uv ? uv(p) : [0, 0];
    M.v(p.add(c), n, part, grp, u, wv);
  }
  M.grid(w, h, base);
}

function box(M, c, sx, sy, sz, rx, part, grp) {
  const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), rx), new V3(sx, sy, sz));
  const g = new THREE.BoxGeometry(1, 1, 1), pos = g.attributes.position, nor = g.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m);
  const base = M.p.length;
  for (let i = 0; i < pos.count; i++) M.v(new V3().fromBufferAttribute(pos, i).applyMatrix4(m), new V3().fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(), part, grp);
  for (let i = 0; i < g.index.count; i += 3) M.tri(base + g.index.getX(i), base + g.index.getX(i + 1), base + g.index.getX(i + 2));
}

// ------------------------------------------------------------------ corpo
export function personGeometry() {
  const M = new Mesh(), PI = Math.PI;
  const { y0, top, span } = SHIRT, sv = (y) => Math.min(1, Math.max(0, (y - y0) / (top - y0)));

  // camiseta: tronco em duas metades (frente / costas), cada uma com o seu quadro da estampa
  const shirt = [
    [0.84, 0.184, 0.126, 0.0], [0.92, 0.175, 0.117, 0.0], [1.02, 0.168, 0.112, 0.004], [1.13, 0.175, 0.117, 0.01],
    [1.24, 0.186, 0.124, 0.012], [1.32, 0.196, 0.123, 0.008], [1.385, 0.206, 0.113, 0.0], [1.435, 0.18, 0.1, -0.004],
    [1.47, 0.128, 0.083, -0.006], [1.497, 0.07, 0.068, -0.002],
  ].map(([y, rx, rz, z]) => R(0, y, z, rx, rz));
  tube(M, shirt, { seg: 8, a0: -PI / 2, a1: PI / 2, part: P.SHIRT, uv: (u, r, a) => [0.5 + 0.5 * span * Math.sin(a), 2 + sv(r.c.y)] }); // frente: logo no peito
  tube(M, shirt, { seg: 8, a0: PI / 2, a1: PI * 1.5, part: P.SHIRT, uv: (u, r, a) => [0.5 - 0.5 * span * Math.sin(a), sv(r.c.y)] });    // costas: estampa
  const FAB = (u, r) => [0.02, 0.5]; // mangas: tecido liso (borda do quadro das costas)

  // calça: quadril e pernas (jeans reto), tênis
  tube(M, [R(0, 0.76, 0, 0.12, 0.085), R(0, 0.82, 0, 0.158, 0.103), R(0, 0.9, -0.004, 0.168, 0.11), R(0, 0.97, 0, 0.162, 0.106)], { seg: 12, part: P.PANTS });
  for (const sx of [-1, 1]) {
    tube(M, [R(sx * 0.088, 0.88, 0, 0.08, 0.09), R(sx * 0.094, 0.74, 0.004, 0.074, 0.08), R(sx * 0.098, 0.5, 0.012, 0.058, 0.062),
      R(sx * 0.106, 0.11, -0.012, 0.052, 0.053), R(sx * 0.106, 0.06, -0.012, 0.05, 0.05)], { seg: 8, part: P.PANTS });
    ellipsoid(M, new V3(sx * 0.106, 0.044, 0.036), 0.05, 0.048, 0.132, { w: 6, h: 4, part: P.SHOE, deform: (p) => { p.y = Math.max(p.y, -0.044); } });
  }

  // pescoço e cabeça (queixo afinando, nariz)
  tube(M, [R(0, 1.45, 0, 0.056, 0.058), R(0, 1.6, 0.008, 0.05, 0.054)], { seg: 8, part: P.SKIN });
  const HC = new V3(0, 1.66, 0.01);
  ellipsoid(M, HC, 0.077, 0.113, 0.096, {
    w: 12, h: 9, part: P.SKIN, deform: (p, n, az) => {
      const t = Math.min(1, Math.max(0, (-0.02 - p.y) / 0.08));
      p.x *= 1 - 0.28 * t; p.z *= p.z > 0 ? 1 - 0.08 * t : 1 - 0.3 * t;
      const a = Math.atan2(Math.sin(az), Math.cos(az));
      p.z += 0.017 * Math.exp(-(a * a) / 0.05) * Math.exp(-((p.y + 0.012) ** 2) / 0.0004);
    },
  });
  // cabelo: calota (sempre), comprido (até as escápulas) e coque
  // linha do cabelo: ~5 cm acima das sobrancelhas na testa, na altura das orelhas dos lados, até a nuca atrás
  ellipsoid(M, new V3(0, 1.672, 0.004), 0.083, 0.12, 0.102, { w: 12, h: 6, part: P.HAIR, cut: (az) => PI * (0.5 - 0.2 * Math.cos(az)) });
  for (const sx of [-1, 1]) ellipsoid(M, new V3(sx * 0.076, 1.655, -0.004), 0.012, 0.03, 0.02, { w: 5, h: 3, part: P.SKIN }); // orelhas
  tube(M, [R(0, 1.68, -0.03, 0.085, 0.08), R(0, 1.58, -0.06, 0.095, 0.055), R(0, 1.49, -0.095, 0.102, 0.035), R(0, 1.41, -0.122, 0.095, 0.02), R(0, 1.355, -0.13, 0.06, 0.008)],
    { seg: 8, part: P.HAIR, grp: GR.LONG });
  ellipsoid(M, new V3(0, 1.748, -0.086), 0.045, 0.04, 0.042, { w: 6, h: 4, part: P.HAIR, grp: GR.BUN });

  // braços: manga curta (camiseta) + braço de pele + mão. sx = −1 é o braço direito (de frente para +z).
  const arm = (sx, grp, sleeve, skin, hand) => {
    tube(M, sleeve.map(([x, y, z, r]) => R(sx * x, y, z, r, r * 1.02)), { seg: 8, part: P.SHIRT, grp, uv: FAB });
    tube(M, skin.map(([x, y, z, r]) => R(sx * x, y, z, r, r * 1.04)), { seg: 6, part: P.SKIN, grp });
    ellipsoid(M, new V3(sx * hand[0], hand[1], hand[2]), hand[3], hand[4], hand[5], { w: 6, h: 4, part: P.SKIN, grp });
  };
  const SLEEVE_DOWN = [[0.188, 1.405, -0.004, 0.069], [0.212, 1.31, -0.006, 0.066], [0.222, 1.245, -0.008, 0.063]];
  const ARM_DOWN = [[0.205, 1.36, -0.006, 0.05], [0.224, 1.2, -0.008, 0.044], [0.232, 1.1, -0.01, 0.039], [0.236, 0.98, 0.002, 0.036], [0.238, 0.86, 0.016, 0.025]];
  const HAND_DOWN = [0.238, 0.8, 0.02, 0.022, 0.064, 0.04];
  arm(1, GR.ALL, SLEEVE_DOWN, ARM_DOWN, HAND_DOWN);       // esquerdo: sempre abaixado
  arm(-1, GR.R_DOWN, SLEEVE_DOWN, ARM_DOWN, HAND_DOWN);   // direito abaixado
  // direito levantado (com ou sem celular filmando o palco)
  arm(-1, GR.R_UP, [[0.19, 1.41, 0, 0.069], [0.218, 1.5, 0.012, 0.066], [0.232, 1.55, 0.02, 0.063]],
    [[0.205, 1.45, 0.006, 0.05], [0.235, 1.56, 0.022, 0.044], [0.262, 1.7, 0.05, 0.039], [0.275, 1.82, 0.068, 0.036], [0.285, 1.93, 0.085, 0.025]],
    [0.288, 1.985, 0.09, 0.022, 0.06, 0.04]);
  box(M, new V3(-0.29, 2.035, 0.112), 0.07, 0.14, 0.009, -0.3, P.PHONE, GR.PHONE);
  // direito dobrado segurando um copo
  arm(-1, GR.R_CUP, SLEEVE_DOWN,
    [[0.205, 1.36, -0.006, 0.05], [0.226, 1.2, -0.012, 0.044], [0.236, 1.105, -0.03, 0.039], [0.228, 1.12, 0.07, 0.036], [0.215, 1.145, 0.19, 0.025]],
    [0.212, 1.15, 0.232, 0.03, 0.04, 0.046]);
  tube(M, [R(-0.19, 1.115, 0.27, 0.031), R(-0.19, 1.25, 0.27, 0.041)], { seg: 8, part: P.CUP, grp: GR.CUP, uv: (u, r) => [u, r.c.y > 1.2 ? 1 : 0] });
  ellipsoid(M, new V3(-0.19, 1.25, 0.27), 0.041, 0.004, 0.041, { w: 8, h: 2, part: P.CUP, grp: GR.CUP, uv: () => [0, 1] }); // espuma

  return M.geometry();
}

// ------------------------------------------------------------------ atlas das camisetas (canvas 1024 × 672)
// Linha de cima: costas (foto). Linha de baixo: frente lisa da mesma cor com o logo no meio do peito.
export function shirtAtlas() {
  const { n, tw, th, gut, y0, top, span, chest } = SHIRT;
  const cv = document.createElement('canvas'); cv.width = tw * n; cv.height = th * 2;
  const g = cv.getContext('2d');
  g.fillStyle = '#161616'; g.fillRect(0, 0, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    const wm = logos.wordmark, path = wm && new Path2D(wm.d), iw = img.width / n;
    for (let k = 0; k < n; k++) g.drawImage(img, k * iw, 0, iw, img.height, k * tw + gut, 0, tw - 2 * gut, th);
    // cor do tecido: média de um canto liso das costas (fora de qualquer estampa), numa leitura só do canvas
    const SY = th - 64, SH = 56, strip = g.getImageData(0, SY, tw * n, SH).data;
    for (let k = 0; k < n; k++) {
      const x0 = k * tw;
      let r = 0, gg = 0, b = 0, cnt = 0;
      for (let y = 0; y < SH; y++) for (let x = x0 + gut + 3; x < x0 + gut + 19; x++) { const o = (y * tw * n + x) * 4; r += strip[o]; gg += strip[o + 1]; b += strip[o + 2]; cnt++; }
      r = Math.round(r / cnt); gg = Math.round(gg / cnt); b = Math.round(b / cnt);
      const fab = `rgb(${r},${gg},${b})`;
      g.fillStyle = fab; g.fillRect(x0, 0, gut, th); g.fillRect(x0 + tw - gut, 0, gut, th); g.fillRect(x0, th, tw, th);
      // frente: laterais levemente mais escuras (o tecido dobra para o lado), como na foto das costas
      const lg = g.createLinearGradient(x0, 0, x0 + tw, 0);
      lg.addColorStop(0, 'rgba(0,0,0,0.12)'); lg.addColorStop(0.22, 'rgba(0,0,0,0)'); lg.addColorStop(0.78, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.12)');
      g.fillStyle = lg; g.fillRect(x0 + gut, th, tw - 2 * gut, th);
      // logo no meio do peito: ~13 cm de largura, centro a 1,31 m. Escala: span do quadro cobre a largura do peito
      // (2·chest) e o quadro inteiro cobre y0..top na altura.
      if (path) {
        const lum = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255, ink = lum > 0.5 ? '#141414' : '#f2f2f2';
        const pxm = (span * (tw - 2 * gut)) / (2 * chest), pym = th / (top - y0), lw = 0.13;
        const sx = (lw * pxm) / wm.w, sy = (lw * (wm.h / wm.w) * pym) / wm.h;
        const cy = th + th * (1 - (1.31 - y0) / (top - y0));
        g.save(); g.translate(x0 + tw / 2 - (wm.w * sx) / 2, cy - (wm.h * sy) / 2); g.scale(sx, sy);
        g.fillStyle = ink; g.fill(path, 'evenodd'); g.restore();
        // "SOCIAL CLUB" miúdo embaixo, como na assinatura das costas
        g.fillStyle = ink; g.font = `600 ${Math.round(0.011 * pym)}px Inter, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top';
        const txt = 'SOCIAL CLUB', step = 0.0072 * pxm, y = cy + (wm.h * sy) / 2 + 0.012 * pym;
        [...txt].forEach((ch, i) => g.fillText(ch, x0 + tw / 2 + (i - (txt.length - 1) / 2) * step, y));
      }
    }
    tex.needsUpdate = true;
  };
  img.src = camisetasJpg;
  return tex;
}
