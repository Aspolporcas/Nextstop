// Teto retrátil sobre o palco: teto fixo com furo circular, aro de aço com LED indireto, cobertura móvel em folhas
// que deslizam por cima do teto fixo e o céu noturno visto pelo furo. O mecanismo real não é conhecido: curso, eixo e
// número de folhas ficam nas constantes abaixo para trocar fácil.
import * as THREE from 'three';
import { Geo, rgb } from './util.js';

export const ROOF = {
  LEAVES: 2,            // 2 = duas meias-luas que se afastam (uma para cada lado); 1 = folha única que corre para um lado só
  SPLIT_DEG: 0,         // direção da linha de divisão no plano x–z (0 = eixo x, o eixo do palco) — as folhas correm na perpendicular (±z)
  TRAVEL_K: 1.0,        // curso de cada folha, em múltiplos de ring.rOut
  DURATION_MS: 7000,    // tempo do curso completo
  OVERLAP: 0.35,        // quanto a folha passa do raio externo do aro (m)
  LEAF_Y: 0.34,         // altura do painel da folha acima do teto fixo (m)
  COLLAR_DROP: 0.5,     // quanto o aro desce abaixo do teto (m)
  RIB_STEP: 1.85,       // distância entre nervuras (m)
  LED_K: 0.6,           // intensidade da fita quente na borda de ataque das folhas
  COLLAR_LED_K: 1.0,   // intensidade da linha de LED indireto do aro
  MOON_AZ_DEG: 160,     // azimute da lua (atan2(z, x)): para o lado do palco
  MOON_EL_DEG: 23,      // elevação da lua
};
const WARM = rgb(0xffa458);
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const BOX = new THREE.BoxGeometry(1, 1, 1);
const _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0);

// Eixos locais do anel: u ao longo da linha de divisão, v na direção em que as folhas correm.
export function roofFrame(ring) {
  const a = (ROOF.SPLIT_DEG * Math.PI) / 180, eu = [Math.cos(a), Math.sin(a)], ev = [-Math.sin(a), Math.cos(a)];
  const RL = ring.rOut + ROOF.OVERLAP, single = ROOF.LEAVES === 1;
  const travel = ROOF.TRAVEL_K * ring.rOut * (single ? 2 : 1) + (single ? ROOF.OVERLAP : 0);
  return { eu, ev, RL, single, travel, W: (u, v) => [ring.x + eu[0] * u + ev[0] * v, ring.z + eu[1] * u + ev[1] * v] };
}
// Faixa livre (em v, metros a partir do centro) para uma abertura 0..1 — usada pela poça de luar no piso.
export function roofGap(ring, open) {
  const F = roofFrame(ring);
  return F.single ? [-F.RL, -F.RL + F.travel * open] : [-F.travel * open, F.travel * open];
}

// Teto fixo com furo + aro. Tudo vai para G.ceil (material fosco com cor por vértice) e a linha de LED para G.rigEmis.
export function buildFixedRoof(G, ring, bbox, CEIL) {
  const N = 120, da = (Math.PI * 2) / N, C_CEIL = [0.35, 0.35, 0.4], C_STEEL = [3.4, 3.6, 4.1], C_LIP = [5.2, 5.2, 5.6];
  const x0 = bbox.x0 - 6, x1 = bbox.x1 + 6, z0 = bbox.z0 - 6, z1 = bbox.z1 + 6;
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

// Folhas móveis: uma malha só. aExtra.x = lado (±1) → o vértice é deslocado por uRoofShift * lado; aExtra.y = 1 nas fitas de LED.
export function buildLeaves(ring, CEIL) {
  const F = roofFrame(ring), { RL, W } = F, G = new Geo(true), y = CEIL + ROOF.LEAF_Y;
  const C_PANEL = rgb(0x1a212b), C_RIB = rgb(0x4a505a), C_BEAM = rgb(0x5a6068);
  const bar = (p0, p1, yc, h, w, col) => {
    const dx = p1[0] - p0[0], dz = p1[1] - p0[1], L = Math.hypot(dx, dz); if (L < 0.05) return;
    _q.setFromAxisAngle(_y, Math.atan2(-dz, dx));
    G.add(BOX, new THREE.Matrix4().compose(new THREE.Vector3((p0[0] + p1[0]) / 2, yc, (p0[1] + p1[1]) / 2), _q, new THREE.Vector3(L, h, w)), col);
  };
  const leaf = (side) => { // side = ±1 (meia-lua do lado v·side ≥ 0) ou 0 (disco inteiro)
    const s = side || 1, full = side === 0, K = 40, arc = [];
    for (let i = 0; i <= K * (full ? 2 : 1); i++) { const a = (i / K) * Math.PI; if (full && i === 2 * K) break; arc.push(W(Math.cos(a) * RL, Math.sin(a) * RL * s)); }
    G.ex = [s, 0];
    G.flat(arc, y, false, C_PANEL);
    const v0 = full ? -1 : 0; // início das nervuras em múltiplos da corda
    for (let u = -Math.floor((RL - 0.5) / ROOF.RIB_STEP) * ROOF.RIB_STEP; u < RL - 0.4; u += ROOF.RIB_STEP) {
      const c = Math.sqrt(RL * RL - u * u);
      bar(W(u, v0 * c * s), W(u, c * s), y - 0.12, 0.24, 0.13, C_RIB);
    }
    for (const k of full ? [-0.68, -0.35, 0.35, 0.68] : [0.36, 0.69]) { const v = k * RL, c = Math.sqrt(RL * RL - v * v); bar(W(-c, v * s), W(c, v * s), y - 0.06, 0.12, 0.09, C_RIB); }
    for (let i = 0; i < arc.length - 1; i++) bar(arc[i], arc[i + 1], y - 0.1, 0.2, 0.12, C_RIB); // cinta da borda curva
    // viga da borda de ataque + fita de LED quente por baixo
    const lead = full ? [[-RL]] : [[0.11 * s]];
    for (const [v] of lead) {
      if (full) { for (let i = 0; i < K; i++) { /* borda de ataque curva: a própria cinta leva a fita */ G.ex = [s, 1]; const a0 = Math.PI + (i / K) * Math.PI, a1 = Math.PI + ((i + 1) / K) * Math.PI; bar(W(Math.cos(a0) * (RL - 0.1), Math.sin(a0) * (RL - 0.1)), W(Math.cos(a1) * (RL - 0.1), Math.sin(a1) * (RL - 0.1)), y - 0.215, 0.025, 0.07, mul(WARM, ROOF.LED_K)); } G.ex = [s, 0]; continue; }
      bar(W(-RL, v), W(RL, v), y - 0.19, 0.38, 0.22, C_BEAM);
      G.ex = [s, 1]; bar(W(-RL + 0.3, v), W(RL - 0.3, v), y - 0.392, 0.025, 0.07, mul(WARM, ROOF.LED_K)); G.ex = [s, 0];
    }
  };
  if (F.single) leaf(0); else { leaf(1); leaf(-1); }
  return G.build();
}

// Céu noturno de São Paulo: cúpula enorme sombreada pela direção do olhar (só aparece pelo furo, o resto é tapado
// pelo teto e pelas paredes). Estrelas poucas e finas, lua pequena, brilho quente de cidade perto do horizonte.
export function makeSky(U, CEIL) {
  const az = (ROOF.MOON_AZ_DEG * Math.PI) / 180, el = (ROOF.MOON_EL_DEG * Math.PI) / 180;
  const moon = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uMoon: { value: moon }, uGain: U.skyK, uDay: U.day },
    vertexShader: 'varying vec3 vDir; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: `varying vec3 vDir; uniform float uTime; uniform vec3 uMoon; uniform float uGain; uniform float uDay;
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
          float dc = noise(sp * 3.2 + vec2(uTime * 0.006, 0.0)) * 0.55 + noise(sp * 7.5 - vec2(0.0, uTime * 0.009)) * 0.3 + noise(sp * 17.0) * 0.15;
          dcol = mix(dcol, vec3(1.0, 1.0, 0.98), smoothstep(0.52, 0.78, dc) * 0.85);
          float sun = smoothstep(0.03, 0.022, ang);
          dcol = mix(dcol, vec3(1.9, 1.75, 1.4), sun);
          dcol += vec3(1.0, 0.9, 0.7) * (0.22 * exp(-ang * 9.0) + 0.5 * exp(-ang * 40.0)) * (1.0 - sun);
          col = mix(col, dcol * 0.9, uDay);
        }
        gl_FragColor = vec4(clamp(col * uGain, 0.0, 16.0), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  m.position.set(0, CEIL - 2, 0); m.frustumCulled = false; m.matrixAutoUpdate = false; m.updateMatrix(); m.renderOrder = -1; m.layers.enable(1);
  return m;
}

// GLSL da poça de luar no piso (usado nos materiais de piso). Precisa de vWp, uRoofA = (cx, cz, rIn, abertura) e
// uRoofB = (ev.x, ev.z, v0, v1) com [v0, v1] = faixa livre entre as folhas.
export const MOON_GLSL = `
  float moonPool(vec3 wp, vec4 A, vec4 B){
    vec2 q = wp.xz - A.xy; float r = length(q), v = dot(q, B.xy);
    float circ = smoothstep(A.z * 1.03, A.z * 0.45, r);
    float slot = smoothstep(B.z - 1.6, B.z + 2.2, v) * (1.0 - smoothstep(B.w - 2.2, B.w + 1.6, v));
    return circ * slot * smoothstep(0.0, 0.1, A.w);
  }`;
