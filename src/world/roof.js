// Teto retrátil sobre o palco: teto fixo com furo circular, aro de aço com LED indireto e, por cima, uma CÚPULA curva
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
  RISE: 4.2,            // flecha da cúpula: do apoio até o topo (m)
  NEST: 0.32,           // folga entre a casca fixa e a móvel, que passa por fora dela (m)
  MERIDIANS: 7,         // nervuras do apoio até o topo, em cada metade
  RINGS: [0.45, 0.78],  // anéis de nervura, em fração do raio do apoio
  COLLAR_DROP: 0.5,     // quanto o aro desce abaixo do teto (m)
  LED_K: 0.6,           // intensidade da fita quente na borda da metade móvel
  COLLAR_LED_K: 1.0,    // intensidade da linha de LED indireto do aro
  MOON_AZ_DEG: 128,     // azimute da lua (atan2(z, x)): aparece pela metade aberta (pista), à esquerda, vista do hero
  MOON_EL_DEG: 17,      // elevação da lua
  CEIL_MARGIN: 0.3,     // quanto o teto fixo passa da caixa do prédio (nichos inclusive); a fachada fica a 0,45 m dela
};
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

// Teto fixo com furo + aro. Tudo vai para G.ceil (material fosco com cor por vértice) e a linha de LED para G.rigEmis.
export function buildFixedRoof(G, ring, bbox, CEIL) {
  const N = 120, da = (Math.PI * 2) / N, C_CEIL = [0.35, 0.35, 0.4], C_STEEL = [3.4, 3.6, 4.1], C_LIP = [5.2, 5.2, 5.6];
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
  for (let i = 0; i < N; i++) {
    const a0 = i * da, a1 = a0 + da;
    G.ceil.wall(P(ring.rIn, a0), P(ring.rIn, a1), yB, CEIL + ROOF.LEAF_Y, true, C_LIP);       // face interna do aro (olha para o centro)
    G.ceil.flat([P(ring.rIn, a0), P(ring.rIn, a1), P(ring.rOut, a1), P(ring.rOut, a0)], yB, false, C_STEEL); // fundo do aro
    G.ceil.wall(P(ring.rOut, a0), P(ring.rOut, a1), yB, CEIL, false, C_STEEL);        // face externa
    // LED indireto: linha fina e quente no pé da face interna
    G.rigEmis.wall(P(ring.rIn - 0.012, a0), P(ring.rIn - 0.012, a1), yB + 0.06, yB + 0.1, true, mul(WARM, ROOF.COLLAR_LED_K));
  }
}

// Cúpula em duas metades: uma malha só. aExtra.x = 1 na metade móvel (o shader gira esses vértices em torno do eixo
// vertical do círculo, ver uRoofRot); aExtra.y = 1 na fita de LED. As faces olham para dentro (para quem está embaixo).
export function buildDome(ring, CEIL) {
  const F = roofFrame(ring), { s } = F, G = new Geo(true);
  const a = F.RL, yB = CEIL + ROOF.LEAF_Y, h = ROOF.RISE;
  const Rs = (a * a + h * h) / (2 * h), cy = yB + h - Rs;               // esfera da casca fixa (centro abaixo do salão)
  const R2 = Rs + ROOF.NEST, a2 = Math.sqrt(R2 * R2 - (yB - cy) ** 2);  // casca móvel: concêntrica, por fora
  const C_PANEL = rgb(0x1a212b), C_RIB = rgb(0x4a505a), C_BEAM = rgb(0x5a6068), C_RAIL = rgb(0x3a3f47);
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
    G.add(BOX, _m, col);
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
    // nervuras do apoio ao topo
    for (let m = 1; m <= ROOF.MERIDIANS; m++) {
      const phi = (m / (ROOF.MERIDIANS + 1)) * Math.PI;
      for (let k = 0; k < NR; k++) {
        const A = P(R, sd, phi, (k / NR) * rMax), B = P(R, sd, phi, ((k + 1) / NR) * rMax);
        bar3(A, B, avg(inward(A), inward(B)), 0.2, 0.12, C_RIB);
      }
    }
    // anéis de nervura e a cinta da borda
    for (const f of [...ROOF.RINGS, 0.985]) {
      const r = f * rMax, K = Math.max(8, Math.round(24 * f));
      for (let i = 0; i < K; i++) {
        const A = P(R, sd, (i / K) * Math.PI, r), B = P(R, sd, ((i + 1) / K) * Math.PI, r);
        bar3(A, B, avg(inward(A), inward(B)), f > 0.9 ? 0.26 : 0.16, f > 0.9 ? 0.16 : 0.1, C_RIB);
      }
    }
    // viga em arco na borda reta (o diâmetro)
    for (let i = 0; i < NE; i++) {
      const u0 = -rMax + (2 * rMax * i) / NE, u1 = -rMax + (2 * rMax * (i + 1)) / NE;
      const w0 = F.W(u0, 0), w1 = F.W(u1, 0), A = [w0[0], yAt(R, Math.abs(u0)), w0[1]], B = [w1[0], yAt(R, Math.abs(u1)), w1[1]];
      bar3(A, B, avg(inward(A), inward(B)), moving ? 0.22 : 0.34, 0.2, C_BEAM);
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
    for (const sg of [1, -1]) { const n = [F.ev[0] * sg, 0, F.ev[1] * sg]; tri(A0, B0, B1, n, n, n, C_BEAM); tri(A0, B1, A1, n, n, n, C_BEAM); }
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
