// Utilitários de matemática 2D (planta x–z) e um acumulador de geometria para juntar malhas estáticas.
import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const damp = (cur, goal, k, dt) => cur + (goal - cur) * (1 - Math.exp(-k * dt));

// Gerador pseudoaleatório determinístico (as telas precisam ser reprodutíveis).
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function pointInPoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export function signedArea(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return s / 2;
}
// Normaliza para área positiva (anti-horário no plano x–z "matemático").
export function ccw(poly) { return signedArea(poly) < 0 ? poly.slice().reverse() : poly.slice(); }
export function centroid(poly) {
  let x = 0, z = 0, a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    x += (poly[j][0] + poly[i][0]) * f; z += (poly[j][1] + poly[i][1]) * f; a += f;
  }
  return a ? [x / (3 * a), z / (3 * a)] : poly[0];
}
export function bounds(poly) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, z0, x1, z1 };
}
// Desloca um polígono (ccw) para dentro (d > 0) ou para fora (d < 0), com junta em esquadria limitada.
export function inset(polyIn, d) {
  const poly = dedupe(ccw(polyIn)); const n = poly.length; const out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i + n - 1) % n], c = poly[i], q = poly[(i + 1) % n];
    let ax = c[0] - p[0], az = c[1] - p[1], bx = q[0] - c[0], bz = q[1] - c[1];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
    const n0x = -az, n0z = ax, n1x = -bz, n1z = bx; // normais para dentro (esquerda do sentido de percurso)
    let mx = n0x + n1x, mz = n0z + n1z; const lm = Math.hypot(mx, mz);
    if (lm < 1e-5) { mx = n0x; mz = n0z; } else { mx /= lm; mz /= lm; }
    const k = d / Math.max(0.45, mx * n0x + mz * n0z);
    out.push([c[0] + mx * k, c[1] + mz * k]);
  }
  return out;
}
export function dedupe(poly, eps = 0.02) {
  const out = [];
  for (const p of poly) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > eps) out.push(p); }
  if (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return out;
}
export function rectPoly(x, z, w, d, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [x + u * c - v * s, z + u * s + v * c]);
}
export function circlePoly(x, z, r, n = 28) {
  const out = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); } return out;
}
export function triangulate(poly) {
  const pts = poly.map((p) => new THREE.Vector2(p[0], p[1]));
  return THREE.ShapeUtils.triangulateShape(pts, []);
}

const _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _n = new THREE.Vector3();
const _m3 = new THREE.Matrix3(), _col = new THREE.Color();
export const rgb = (hex, mul = 1) => { _col.set(hex); return [_col.r * mul, _col.g * mul, _col.b * mul]; }; // linear

// Acumulador: tudo vira triângulos soltos com posição, normal, uv, cor (e 2 extras opcionais por vértice).
export class Geo {
  constructor(withExtra = false) { this.p = []; this.n = []; this.uv = []; this.c = []; this.e = withExtra ? [] : null; this.col = [1, 1, 1]; this.ex = [0, 0]; }
  get count() { return this.p.length / 3; }
  _v(x, y, z, nx, ny, nz, u = 0, v = 0, col = this.col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.c.push(col[0], col[1], col[2]);
    if (this.e) this.e.push(this.ex[0], this.ex[1]);
  }
  tri(a, b, c, col, uva, uvb, uvc) {
    _v0.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _v1.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); _n.crossVectors(_v0, _v1).normalize();
    this._v(a[0], a[1], a[2], _n.x, _n.y, _n.z, uva?.[0], uva?.[1], col);
    this._v(b[0], b[1], b[2], _n.x, _n.y, _n.z, uvb?.[0], uvb?.[1], col);
    this._v(c[0], c[1], c[2], _n.x, _n.y, _n.z, uvc?.[0], uvc?.[1], col);
  }
  // a,b,c,d em sentido anti-horário vistos de frente; uv: [[u,v] x4] opcional
  quad(a, b, c, d, col, uv) {
    this.tri(a, b, c, col, uv?.[0], uv?.[1], uv?.[2]); this.tri(a, c, d, col, uv?.[0], uv?.[2], uv?.[3]);
  }
  // Polígono horizontal (planta) na altura y; up=true olha para cima. uvFn(x,z) opcional.
  flat(polyIn, y, up = true, col, uvFn) {
    const poly = dedupe(ccw(polyIn)); if (poly.length < 3) return;
    for (const [i, j, k] of triangulate(poly)) {
      const A = poly[i], B = poly[j], C = poly[k];
      const a = [A[0], y, A[1]], b = [B[0], y, B[1]], c = [C[0], y, C[1]];
      const ua = uvFn ? uvFn(A[0], A[1]) : undefined, ub = uvFn ? uvFn(B[0], B[1]) : undefined, uc = uvFn ? uvFn(C[0], C[1]) : undefined;
      // garante a orientação pedida independentemente do sentido devolvido pelo triangulador
      const cross = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]); // componente y de (b-a)x(c-a)
      if ((cross > 0) === up) this.tri(a, b, c, col, ua, ub, uc); else this.tri(a, c, b, col, ua, uc, ub);
    }
  }
  // Parede vertical entre dois pontos da planta; a face olha para a esquerda de a→b quando left=true.
  wall(a, b, y0, y1, left = true, col, u0 = 0, u1 = 1, v0 = 0, v1 = 1) {
    const A0 = [a[0], y0, a[1]], B0 = [b[0], y0, b[1]], A1 = [a[0], y1, a[1]], B1 = [b[0], y1, b[1]];
    // (b-a) x up = (−dz... ) → conferimos pelo produto vetorial na hora
    const dx = b[0] - a[0], dz = b[1] - a[1];
    // normal de A0,B0,B1 = (B0−A0) x (B1−A0) = (dx,0,dz) x (dx,h,dz) = (−dz·h, 0, dx·h) → (−dz, dx) = esquerda de a→b
    if (left) this.quad(A0, B0, B1, A1, col, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    else this.quad(B0, A0, A1, B1, col, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); // u cresce da esquerda para a direita de quem olha
    void dx; void dz;
  }
  // Prisma: tampa em y1 + laterais para fora, de y0 a y1.
  prism(polyIn, y0, y1, col, { top = true, sides = true, bottom = false, uvFn } = {}) {
    const poly = dedupe(ccw(polyIn));
    if (top) this.flat(poly, y1, true, col, uvFn);
    if (bottom) this.flat(poly, y0, false, col, uvFn);
    if (sides) for (let i = 0; i < poly.length; i++) this.wall(poly[i], poly[(i + 1) % poly.length], y0, y1, false, col);
  }
  box(cx, cy, cz, sx, sy, sz, col, rotY = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(sx, sy, sz));
    this.add(UNIT_BOX, m, col);
  }
  // Junta uma BufferGeometry qualquer (indexada ou não) aplicando a matriz.
  add(geom, matrix, col = this.col) {
    const pos = geom.attributes.position, nor = geom.attributes.normal, uv = geom.attributes.uv, idx = geom.index;
    const cnt = idx ? idx.count : pos.count;
    if (matrix) _m3.getNormalMatrix(matrix);
    for (let i = 0; i < cnt; i++) {
      const k = idx ? idx.getX(i) : i;
      _v0.fromBufferAttribute(pos, k); if (matrix) _v0.applyMatrix4(matrix);
      if (nor) { _v1.fromBufferAttribute(nor, k); if (matrix) _v1.applyMatrix3(_m3).normalize(); } else _v1.set(0, 1, 0);
      this._v(_v0.x, _v0.y, _v0.z, _v1.x, _v1.y, _v1.z, uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0, col);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.e) g.setAttribute('aExtra', new THREE.Float32BufferAttribute(this.e, 2));
    g.computeBoundingSphere();
    return g;
  }
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

// Caixa unitária chanfrada com normais suaves nas quinas (44 triângulos) — almofadas, tampos, caixas de som.
export function chamferBox(c = 0.09) {
  const pos = [], nor = [], idx = [];
  const vid = (a, s, su, sv) => a * 8 + (s > 0 ? 4 : 0) + (su > 0 ? 2 : 0) + (sv > 0 ? 1 : 0);
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const u = (a + 1) % 3, v = (a + 2) % 3, p = [0, 0, 0], n = [0, 0, 0];
    p[a] = s * 0.5; p[u] = su * (0.5 - c); p[v] = sv * (0.5 - c); n[a] = s;
    const i = vid(a, s, su, sv); pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2]; nor[i * 3] = n[0]; nor[i * 3 + 1] = n[1]; nor[i * 3 + 2] = n[2];
  }
  const tri = (i, j, k) => {
    const a = P(i), b = P(j), cc = P(k);
    _v0.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _v1.set(cc[0] - a[0], cc[1] - a[1], cc[2] - a[2]); _n.crossVectors(_v0, _v1);
    _v2.set(a[0] + b[0] + cc[0], a[1] + b[1] + cc[1], a[2] + b[2] + cc[2]);
    if (_n.dot(_v2) >= 0) idx.push(i, j, k); else idx.push(i, k, j);
  };
  const quad = (i, j, k, l) => { tri(i, j, k); tri(i, k, l); };
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) quad(vid(a, s, -1, -1), vid(a, s, 1, -1), vid(a, s, 1, 1), vid(a, s, -1, 1));
  // arestas: entre a face (a,s) e a face (b,t), b = (a+1)%3; o terceiro eixo w = (a+2)%3 percorre a aresta
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const b = (a + 1) % 3;
    // na face a: u=(a+1)=b, v=(a+2)=w → vid(a,s,t,sw);  na face b: u=(b+1)=w, v=(b+2)=a → vid(b,t,sw,s)
    quad(vid(a, s, t, -1), vid(a, s, t, 1), vid(b, t, 1, s), vid(b, t, -1, s));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    // face x: u=y, v=z; face y: u=z, v=x; face z: u=x, v=y
    tri(vid(0, sx, sy, sz), vid(1, sy, sz, sx), vid(2, sz, sx, sy));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(48), 2));
  g.setIndex(idx);
  return g;
}

// Converte uma cor de categoria (escura no impresso) numa versão luminosa de mesmo matiz, para LED/emissivo.
export function ledColor(hex, light = 0.6, sat = 1) {
  const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, Math.min(1, hsl.s * sat + 0.1), light, THREE.SRGBColorSpace);
  return c;
}
