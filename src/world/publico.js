// A casa funcionando: público em pé na pista, bartenders de jaleco branco (bar central e bar do mezanino) e a parede de
// TVs ao lado do bar central (vídeo de referência do cliente). Geladeiras, copos e água dos bares: bares.js.
// Custo: 2 draw calls — público + bartenders (um InstancedMesh com o corpo de pessoa.js, vestindo as camisetas da
// casa) e a parede de TVs (uma malha com atlas em canvas).
// Sem luzes reais: tudo é emissivo + bloom. O público some no modo mapa e abre um corredor até o palco na vista do lugar.
import * as THREE from 'three';
import { Geo, pointInPoly, rng, rgb } from './util.js';
import { PILARES } from './arch.js';
import { TELAO } from './palco.js';
import { personGeometry, shirtAtlas, SHIRT } from './pessoa.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0);
const mat4 = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new Q().setFromAxisAngle(UP, ry), new V3(sx, sy, sz));

// ------------------------------------------------------------------ geometria
// distância de um ponto ao contorno de um polígono (0 dentro)
function distPoly(x, z, poly) {
  if (pointInPoly(x, z, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}
const rectP = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

// ------------------------------------------------------------------ onde as pessoas ficam
// Amostragem por disco de Poisson na pista livre: ~1 m de folga de lugares, bares, escadas, palco e plataformas.
function placeCrowd(venue, arch, target, seed = 11) {
  const rnd = rng(seed);
  const pista = venue.places.filter((p) => p.level === 'pista');
  const obst = [];
  for (const p of pista) obst.push(p.shape === 'circle' ? { c: [p.x, p.z], r: p.r + 1.0 } : { poly: p.poly, m: 1.0 });
  for (const b of venue.bars) if (b.level === 'pista') obst.push({ poly: rectP(b.x, b.z, b.w, b.d), m: 1.1 });
  for (const s of venue.stairs) obst.push({ poly: rectP(s.x, s.z, s.w, s.d), m: 1.1 });
  for (const b of venue.blocks || []) obst.push({ poly: rectP(b.x, b.z, b.w, b.d), m: 1.0 });
  obst.push({ poly: arch.stage.poly, m: 1.0 });
  for (const pl of arch.plats) obst.push({ poly: pl.poly, m: 0.9 });
  const blocked = (x, z) => obst.some((o) => (o.c ? Math.hypot(x - o.c[0], z - o.c[1]) < o.r : distPoly(x, z, o.poly) < o.m));
  const fx = venue.stage.focus[0], fz = venue.stage.focus[1];
  const bar = venue.bars.find((b) => b.id === 'bar-central');
  // densidade: mais gente perto do palco e em volta do bar central, menos no fundo
  const weight = (x, z) => {
    const ds = Math.hypot(x - fx, z - fz);
    let w = 0.28 + 0.72 * Math.max(0, 1 - ds / 22);
    if (bar) { const db = distPoly(x, z, rectP(bar.x, bar.z, bar.w, bar.d)); w = Math.max(w, 0.85 * Math.max(0, 1 - db / 3.5)); }
    return w;
  };
  const xs = arch.outline.map((p) => p[0]), zs = arch.outline.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const pts = [], R = 0.62, cell = R, grid = new Map(), key = (i, j) => i * 4096 + j;
  const near = (x, z) => {
    const i = Math.floor(x / cell), j = Math.floor(z / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of grid.get(key(i + a, j + b)) || []) if (Math.hypot(q.x - x, q.z - z) < R) return true;
    return false;
  };
  for (let tries = 0; tries < 60000 && pts.length < target; tries++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    if (rnd() > weight(x, z)) continue;
    if (!arch.inside(x, z) || distPoly(x, z, arch.outline) !== 0) continue;
    if (distEdge(x, z, arch.outline) < 0.7 || blocked(x, z) || near(x, z)) continue;
    if (PILARES.some((pl) => Math.hypot(pl.x - x, pl.z - z) < 0.9)) continue; // ninguém dentro dos pilares
    const q = { x, z, y: 0 }; pts.push(q);
    const k = key(Math.floor(x / cell), Math.floor(z / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q);
  }
  return pts;
}
function distEdge(x, z, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}
// pouca gente nas plataformas (camarote / mezanino), só onde não há lugar. Patamares da pista (o do Lounge 17) ficam
// de fora: lá só cabe o lounge e a faixa de chegada da escada.
function placeUpstairs(venue, arch, n, seed = 5) {
  const rnd = rng(seed), out = [];
  const ups = venue.places.filter((p) => p.level !== 'pista');
  const plats = arch.plats.filter((pl) => pl.level !== 'pista');
  for (let tries = 0; tries < 8000 && out.length < n; tries++) {
    const pl = plats[Math.floor(rnd() * plats.length)];
    const xs = pl.poly.map((p) => p[0]), zs = pl.poly.map((p) => p[1]);
    const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)), z = Math.min(...zs) + rnd() * (Math.max(...zs) - Math.min(...zs));
    if (!pointInPoly(x, z, pl.poly) || distEdge(x, z, pl.poly) < 0.6) continue;
    if (ups.some((p) => (p.shape === 'circle' ? Math.hypot(x - p.x, z - p.z) < p.r + 0.8 : distPoly(x, z, p.poly) < 0.8))) continue;
    if (venue.exits.some((e) => distPoly(x, z, rectP(e.x, e.z, e.w, e.d)) < 0.8) || venue.bars.some((b) => distPoly(x, z, rectP(b.x, b.z, b.w, b.d)) < 0.9)) continue;
    if (venue.stairs.some((s) => distPoly(x, z, rectP(s.x, s.z, s.w, s.d)) < 0.8)) continue;
    if (out.some((q) => Math.hypot(q.x - x, q.z - z) < 1.1)) continue;
    out.push({ x, z, y: arch.floorAt(x, z) });
  }
  return out;
}

// ------------------------------------------------------------------ atlas (1024²): 16 quadros de "vídeo" das TVs
const TV = { cols: 4, rows: 4, w: 256, h: 144 };          // quadros 256×144 nos 576 px de cima
const WHITE = { x: 200, y: 620 };                          // pixel branco (moldura e caixa das TVs)
function makeAtlas() {
  const S = 1024, cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d'), rnd = rng(31);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const PAL = [['#ff2bd6', '#3a0bd8'], ['#00d0ff', '#2a0060'], ['#ff6a00', '#8a0040'], ['#7d3cff', '#00e0c0'], ['#ff1e56', '#1b1464'], ['#ffd400', '#c2006e'], ['#00ffa3', '#0a2a8a'], ['#ff00a0', '#ff9a00']];
  for (let k = 0; k < TV.cols * TV.rows; k++) {
    const x = (k % TV.cols) * TV.w, y = Math.floor(k / TV.cols) * TV.h, [c1, c2] = PAL[k % PAL.length];
    g.save(); g.beginPath(); g.rect(x, y, TV.w, TV.h); g.clip();
    const lg = g.createLinearGradient(x, y, x + TV.w * (0.3 + rnd() * 0.7), y + TV.h); lg.addColorStop(0, c2); lg.addColorStop(1, '#05030c'); g.fillStyle = lg; g.fillRect(x, y, TV.w, TV.h);
    const kind = k % 4;
    // manchas de luz / holofotes
    for (let i = 0; i < 5; i++) {
      const bx = x + rnd() * TV.w, by = y + rnd() * TV.h * 0.7, br = 20 + rnd() * 70, rg = g.createRadialGradient(bx, by, 0, bx, by, br);
      rg.addColorStop(0, i % 2 ? c1 : '#ffffff'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = 0.75; g.fillStyle = rg; g.fillRect(x, y, TV.w, TV.h);
    }
    g.globalAlpha = 1;
    if (kind === 0 || kind === 2) { // público em silhueta contra o palco
      g.fillStyle = '#05030a';
      for (let i = 0; i < 16; i++) { const hx = x + i * 17 + rnd() * 8, hy = y + TV.h - 26 - rnd() * 18; g.beginPath(); g.arc(hx, hy, 8 + rnd() * 3, 0, Math.PI * 2); g.fill(); g.fillRect(hx - 12, hy + 6, 24, 60); }
      if (kind === 2) for (let i = 0; i < 3; i++) { const hx = x + 30 + rnd() * 200; g.fillRect(hx, y + 40 + rnd() * 20, 6, 60); }
    } else if (kind === 1) { // feixes de luz em leque
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? c1 : 'rgba(255,255,255,0.5)'; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(x + TV.w / 2, y + TV.h * 0.1); g.lineTo(x + i * 42 - 10, y + TV.h); g.lineTo(x + i * 42 + 12, y + TV.h); g.fill(); }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    } else { // retrato de artista: figura central em contraluz
      const cx = x + TV.w * (0.35 + rnd() * 0.3);
      const rg = g.createRadialGradient(cx, y + 50, 4, cx, y + 60, 110); rg.addColorStop(0, '#fff'); rg.addColorStop(0.3, c1); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(x, y, TV.w, TV.h);
      g.fillStyle = '#0a0610'; g.beginPath(); g.arc(cx, y + 58, 22, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(cx, y + TV.h + 10, 62, 70, 0, 0, Math.PI * 2); g.fill();
    }
    // linhas de varredura discretas (tela de LED)
    g.fillStyle = 'rgba(0,0,0,0.18)'; for (let yy = y; yy < y + TV.h; yy += 3) g.fillRect(x, yy, TV.w, 1);
    g.restore();
  }
  g.fillStyle = '#fff'; g.fillRect(WHITE.x - 8, WHITE.y - 8, 16, 16);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}
const auv = (px, py) => [px / 1024, 1 - py / 1024]; // pixel do canvas → uv (flipY)

// ------------------------------------------------------------------ montagem
export function buildPublico(venue, arch, U) {
  if (arch.bares) arch.bares.bind(U); // balcões e geladeiras (bares.js): modo dia e cor da cena
  const group = new THREE.Group();
  const bar = venue.bars.find((b) => b.id === 'bar-central' && b.island);
  const h0 = bar ? arch.LH[bar.level] || 0 : 0;

  // ---------- público + bartenders: um InstancedMesh ----------
  const crowdPts = placeCrowd(venue, arch, 330).concat(placeUpstairs(venue, arch, 14));
  const staff = [];
  if (bar) {
    const hw = bar.w / 2, hd = bar.d / 2, xi = 0.45 + 1.0; // logo atrás do balcão (lado de dentro do anel)
    for (const sx of [-1, 1]) for (const t of [-0.36, -0.12, 0.1, 0.33]) staff.push({ x: bar.x + sx * (hw - xi), z: bar.z + t * bar.d + sx * 0.4, y: h0, face: Math.atan2(sx, 0) });
    for (const sz of [-1, 1]) staff.push({ x: bar.x + sz * 0.9, z: bar.z + sz * (hd - xi), y: h0, face: Math.atan2(0, sz) });
  }
  const topo = venue.bars.find((b) => b.id === 'bar-topo');
  if (topo) { // corredor entre o balcão e a bancada do fundo (o balcão olha para +z, para o salão)
    const zc = topo.z - topo.d / 2 + 0.95;
    for (const t of [-0.3, 0.12]) staff.push({ x: topo.x + t * topo.w, z: zc, y: arch.LH[topo.level] || 0, face: 0 });
  }
  const N = crowdPts.length + staff.length;
  const geo = personGeometry();
  // por instância: aInfo = (braço direito: 0 abaixado / 1 levantado / 2 copo, celular, tom de pele (+2 = equipe), fase)
  //                aLook = (camiseta 0..3 (4 = jaleco), cabelo: 0 curto / 1 comprido / 2 raspado / 3 coque, mulher, sorteio de cores)
  const info = new Float32Array(N * 4), look = new Float32Array(N * 4);
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
  const shirts = shirtAtlas();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.0, color: 0xffffff });
  const RU = { uHide: { value: new THREE.Vector4() }, uHideOn: { value: 0 }, uCam: { value: new V3() }, uHideNear: { value: 3 }, uShirt: { value: shirts } };
  const { n: SN, tw: STW, gut: SG } = SHIRT;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, RU, { uTime: U.time, uDay: U.day, uPal: U.palette });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPart; attribute float aGrp; attribute vec2 aUv; attribute vec4 aInfo; attribute vec4 aLook;
        uniform float uTime; uniform vec4 uHide; uniform float uHideOn; uniform vec3 uCam; uniform float uHideNear;
        varying float vPart; varying vec4 vInfo; varying vec4 vLook; varying vec2 vSUv; varying vec3 vLp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPart = aPart; vInfo = aInfo; vLook = aLook; vSUv = aUv; vLp = position;
        float hide = 0.0, pose = aInfo.x;
        if (aGrp > 0.5 && aGrp < 1.5 && pose > 0.5) hide = 1.0;                                   // braço direito abaixado
        if (aGrp > 1.5 && aGrp < 2.5 && abs(pose - 1.0) > 0.5) hide = 1.0;                       // braço levantado
        if (aGrp > 2.5 && aGrp < 3.5 && (abs(pose - 1.0) > 0.5 || aInfo.y < 0.5)) hide = 1.0;    // celular aceso
        if (aGrp > 3.5 && aGrp < 5.5 && pose < 1.5) hide = 1.0;                                   // braço com copo + copo
        if (aGrp > 5.5 && aGrp < 6.5 && abs(aLook.y - 1.0) > 0.5) hide = 1.0;                     // cabelo comprido
        if (aGrp > 6.5 && aGrp < 7.5 && abs(aLook.y - 3.0) > 0.5) hide = 1.0;                     // coque
        // corpo feminino: ombros e cintura mais estreitos, quadril um pouco mais largo
        float yy = position.y;
        transformed.x *= 1.0 + aLook.z * (0.07 * exp(-pow((yy - 0.9) / 0.09, 2.0)) - 0.085 * smoothstep(1.02, 1.2, yy) * (1.0 - smoothstep(1.5, 1.58, yy)));
        // balanço de pista: sobe e desce de leve, braço no ar acompanha
        float ph = uTime * (2.0 + 0.6 * fract(aInfo.w * 7.1)) + aInfo.w;
        transformed.y += 0.022 * sin(ph) * smoothstep(0.2, 1.0, yy) * step(aInfo.z, 1.5);
        if (aGrp > 1.5 && aGrp < 3.5) transformed.x -= 0.07 * sin(ph * 0.5) * max(0.0, yy - 1.4);
        #ifdef USE_INSTANCING
          // vista do lugar: abre um corredor até o palco e tira quem está colado na câmera
          if (uHideOn > 0.5) {
            vec2 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
            vec2 a = uHide.xy, ab = uHide.zw - uHide.xy;
            float t = clamp(dot(ip - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
            float d = length(ip - a - ab * t), r = mix(1.3, 2.4, t);
            if (d < r) hide = 1.0;
          }
          // ninguém colado na câmera (em qualquer vista): some quem estiver a menos de uHideNear metros
          if (length((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz - uCam.xz) < uHideNear) hide = 1.0;
        #endif
        transformed *= 1.0 - hide;`)
      // quem está escondido sai do volume de recorte (mais robusto que só colapsar o vértice: em alguns
      // compiladores de shader o colapso sozinho deixava a vista 360° inteira escura)
      .replace('#include <project_vertex>', `#include <project_vertex>
        if (hide > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uDay; uniform vec3 uPal[3]; uniform sampler2D uShirt;
        varying float vPart; varying vec4 vInfo; varying vec4 vLook; varying vec2 vSUv; varying vec3 vLp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float tone = fract(vInfo.z), hh = fract(vLook.w * 3.7), staff = step(1.5, vInfo.z);
          vec3 skin = mix(vec3(0.10, 0.055, 0.035), vec3(0.62, 0.40, 0.30), tone) * mix(0.3, 1.0, uDay); // à noite a pele fica bem mais escura: no vídeo o público é uma massa escura em contraluz
          vec3 hair = hh < 0.55 ? vec3(0.012, 0.009, 0.007) : hh < 0.8 ? vec3(0.06, 0.035, 0.018) : vec3(0.42, 0.30, 0.15);
          if (abs(vLook.y - 2.0) < 0.5) hair = mix(hair, skin, 0.45); // raspado: o couro aparece
          vec3 c = skin;
          if (vPart < 0.5) {
            if (vLook.x > 3.5) c = vec3(0.78, 0.78, 0.76); // jaleco da equipe
            else {
              // camiseta da casa: quadro (vLook.x) do atlas; v ≥ 2 = frente (linha de baixo), senão costas (linha de cima)
              float front = step(1.5, vSUv.y), v = clamp(vSUv.y - 2.0 * front, 0.0, 1.0);
              vec2 st = vec2((vLook.x * ${STW}.0 + ${SG}.0 + clamp(vSUv.x, 0.0, 1.0) * ${STW - 2 * SG}.0) / ${SN * STW}.0, 0.5 * v + 0.5 * (1.0 - front));
              c = texture2D(uShirt, st).rgb;
            }
          } else if (vPart < 1.5) {
            // rosto: olhos, sobrancelhas e boca só de leve (sem cara de manequim, sem caricatura)
            if (vLp.y > 1.56 && abs(vLp.x) < 0.1 && vLp.z > 0.03) {
              float e = length(vec2(abs(vLp.x) - 0.03, (vLp.y - 1.668) * 1.8));
              c *= mix(0.4, 1.0, smoothstep(0.006, 0.013, e));
              float br = length(vec2((abs(vLp.x) - 0.03) * 0.5, (vLp.y - 1.694) * 2.4));
              c = mix(hair, c, smoothstep(0.006, 0.011, br));
              float m = length(vec2(vLp.x * 0.5, (vLp.y - 1.607) * 3.0));
              c *= mix(0.62, 1.0, smoothstep(0.005, 0.011, m));
            }
          } else if (vPart < 3.5) c = vec3(0.02);                                      // celular (a tela acende no emissivo)
          else if (vPart < 4.5) c = hair;
          else if (vPart < 5.5) c = vColor.rgb;                                        // calça (cor por instância)
          else if (vPart < 7.5) c = fract(vLook.w * 5.3) < 0.4 && staff < 0.5 ? vec3(0.72, 0.72, 0.7) : vec3(0.025); // tênis branco ou preto
          else c = vSUv.y > 0.5 ? vec3(0.85, 0.82, 0.72) : vec3(0.55, 0.3, 0.05);   // copo de chope: espuma em cima
          diffuseColor.rgb = c * mix(0.45, 1.0, uDay); // à noite, silhueta escura
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // contraluz colorido do palco e do teto de LED (lê a silhueta no escuro), como no vídeo
          float scr = step(2.5, vPart) * step(vPart, 3.5);
          float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);
          vec3 rimC = mix(uPal[2], uPal[1], 0.35 + 0.3 * sin(vInfo.w)) * 0.28;
          totalEmissiveRadiance += rimC * rim * (1.0 - uDay) * (1.0 - scr);
          totalEmissiveRadiance += diffuseColor.rgb * 0.03 * (1.0 - uDay); // não some de todo no escuro
          totalEmissiveRadiance += scr * vec3(1.7, 1.9, 2.3) * (1.0 - 0.5 * uDay);
          vec3 dUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); float dH = 0.6 + 0.4 * dot(normal, dUp);
          totalEmissiveRadiance += uDay * dH * (diffuseColor.rgb * 3.0 + vec3(0.03));
        }`);
  };
  mat.customProgramCacheKey = () => 'publico-crowd-2';
  const crowd = new THREE.InstancedMesh(geo, mat, N);
  crowd.frustumCulled = false;
  const rnd = rng(23), col = new THREE.Color();
  // calças: jeans escuro, preto, jeans médio, grafite, cáqui
  const PANTS = [0x1b2333, 0x1b2333, 0x0e0f12, 0x0e0f12, 0x2c3e5c, 0x101318, 0x3a3d44, 0x4a5f80, 0x5a4c3a];
  // camisetas da casa, nesta ordem no atlas: preta "15 years", creme "after hours rules", preta "you might be drunk", branca "after party"
  const pickShirt = (r) => (r < 0.3 ? 0 : r < 0.5 ? 1 : r < 0.8 ? 2 : 3);
  const fx = venue.stage.focus[0], fz = venue.stage.focus[1];
  let i = 0;
  for (const p of crowdPts) {
    // olha para o palco (ou para o bar, se estiver encostado nele), com variação
    let tx = fx, tz = fz;
    if (bar) { const dbx = Math.max(Math.abs(p.x - bar.x) - bar.w / 2, 0), dbz = Math.max(Math.abs(p.z - bar.z) - bar.d / 2, 0); if (Math.hypot(dbx, dbz) < 1.9) { tx = bar.x; tz = Math.max(bar.z - bar.d / 2, Math.min(bar.z + bar.d / 2, p.z)); } }
    let face = Math.atan2(tx - p.x, tz - p.z) + (rnd() - 0.5) * 1.3;
    if (rnd() < 0.18) face += Math.PI * (0.6 + rnd() * 0.8); // rodinhas de conversa
    const fem = rnd() < 0.45 ? 1 : 0;
    const s = (0.88 + rnd() * 0.12) * (fem ? 0.95 : 1), w = 0.93 + rnd() * 0.14;
    crowd.setMatrixAt(i, mat4(p.x, p.y, p.z, w, s, w, face));
    col.setHex(PANTS[Math.floor(rnd() * PANTS.length)]); crowd.setColorAt(i, col);
    const near = Math.hypot(p.x - fx, p.z - fz) < 16, r = rnd();
    const arm = r < (near ? 0.2 : 0.07) ? 1 : r > 0.72 ? 2 : 0, phone = arm === 1 && rnd() < 0.45 ? 1 : 0;
    const hr = rnd(), hair = fem ? (hr < 0.75 ? 1 : 3) : (hr < 0.8 ? 0 : 2);
    info.set([arm, phone, rnd(), rnd() * 6.283], i * 4);
    look.set([pickShirt(rnd()), hair, fem, rnd()], i * 4); i++;
  }
  for (const p of staff) { // bartenders: jaleco branco, calça preta
    crowd.setMatrixAt(i, mat4(p.x, p.y, p.z, 1, 0.98 + rnd() * 0.06, 1, p.face + (rnd() - 0.5) * 0.5));
    col.setRGB(0.012, 0.012, 0.014); crowd.setColorAt(i, col);
    info.set([0, 0, 2 + rnd(), rnd() * 6.283], i * 4); // z ≥ 2: equipe (sem balanço)
    look.set([4, rnd() < 0.8 ? 0 : 2, 0, rnd()], i * 4); i++;
  }
  crowd.instanceMatrix.needsUpdate = true; if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  group.add(crowd);

  // ---------- parede de TVs do bar central: uma malha com atlas ----------
  const atlas = makeAtlas();
  const G = new Geo(true);
  const WUV = auv(WHITE.x, WHITE.y);
  // caixa sem textura (cor por vértice, sombreada à mão: topo claro, lados médios)
  const solid = (cx, cy, cz, sx, sy, sz, c, ry = 0, geom = BOXG) => {
    const m = mat4(cx, cy, cz, sx, sy, sz, ry), nm = new THREE.Matrix3().getNormalMatrix(m), pos = geom.attributes.position, nor = geom.attributes.normal, idx = geom.index;
    const a = new V3(), n = new V3();
    for (let k = 0; k < idx.count; k++) {
      const j = idx.getX(k); a.fromBufferAttribute(pos, j).applyMatrix4(m); n.fromBufferAttribute(nor, j).applyMatrix3(nm).normalize();
      const f = 0.55 + 0.45 * Math.max(0, n.y) + 0.12 * n.x;
      G.ex = [-1, 0]; G._v(a.x, a.y, a.z, n.x, n.y, n.z, WUV[0], WUV[1], [c[0] * f, c[1] * f, c[2] * f]);
    }
  };
  // face com textura (retângulo vertical) olhando na direção (nx, nz)
  const face = (cx, cy, cz, w, h, nx, nz, uv, c, slot = -1) => {
    const tx = nz, tz = -nx; // à direita de quem olha a face (olhar = −n; direita = olhar × cima)
    const A = [cx - tx * w / 2, cy - h / 2, cz - tz * w / 2], B = [cx + tx * w / 2, cy - h / 2, cz + tz * w / 2];
    const Cc = [B[0], cy + h / 2, B[2]], D = [A[0], cy + h / 2, A[2]];
    G.ex = [slot, 0];
    // ordem anti-horária vista de frente: a normal sai para (nx, nz)
    G.quad(A, B, Cc, D, c, uv);
  };
  const BOXG = new THREE.BoxGeometry(1, 1, 1);

  // TVs do bar central (8, como no vídeo da casa, onde aparecem logo acima do bar). Com o pé-direito de 6,4 m o telão de
  // 4 faces desceu para 3,25–5,5 m (palco.js), a mesma faixa em que ficava a parede de TVs: as TVs formam um anel logo
  // abaixo dele, 2 por face (a do oeste de frente para a pista), de 2,42 a 3,17 m e dentro da planta do telão. Assim nenhuma
  // fica entre o telão e quem olha para ele (os blocos nas pontas da viga do pórtico tapavam metade do telão na tomada Bar
  // central e nos lugares em diagonal, como L28, M80, L7 e M45), e o fundo do anel (2,39 m) passa acima da linha de visada
  // dos lounges e mesas do leste até o telão do palco (até 2,33 m nessa faixa, M88). TVs de 60" (1,33 × 0,75 m): com 70"
  // o anel desce a 2,27 m e tapa o alto do telão do palco para M88. Antes (forro a 9,2 m): 2 × 4 no meio do lado oeste,
  // entre 3,6 e 5,6 m, sob o telão a 6 m. Somem no modo mapa (deco.visible), então não tapam nenhum número.
  if (bar) {
    const tw = 1.33, th = 0.75, gap = 0.1, top = TELAO.y0 - 0.05, yc = top - 0.03 - th / 2, r0 = TELAO.b - 0.12;
    const tuv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    solid(TELAO.x, yc, TELAO.z, 2 * r0 - 0.1, th + 0.06, 2 * r0 - 0.1, [0.012, 0.012, 0.014]); // núcleo preto que segura as TVs
    solid(TELAO.x, (top + TELAO.y0) / 2 + 0.02, TELAO.z, 0.5, TELAO.y0 - top + 0.04, 0.5, [0.03, 0.03, 0.035]); // haste até o fundo do telão
    [[-1, 0], [0, 1], [1, 0], [0, -1]].forEach(([nx, nz], g) => {
      const ry = Math.atan2(nx, nz);
      for (let c = 0; c < 2; c++) {
        const off = (c - 0.5) * (tw + gap), x = TELAO.x + nx * r0 + nz * off, z = TELAO.z + nz * r0 - nx * off;
        solid(x - nx * 0.02, yc, z - nz * 0.02, tw + 0.06, th + 0.06, 0.05, [0.02, 0.02, 0.022], ry); // moldura
        face(x + nx * 0.006, yc, z + nz * 0.006, tw, th, nx, nz, tuv, [1.55, 1.55, 1.55], g * 2 + c);
      }
    });
  }

  const decoMat = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true });
  decoMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = U.time;
    // TVs: aExtra.x = número da tela; o quadro do atlas troca a cada poucos segundos, cada tela no seu ritmo
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aExtra; uniform float uTime;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        if (aExtra.x > -0.5) {
          float k = mod(aExtra.x * 5.0 + floor(uTime / (4.0 + mod(aExtra.x, 3.0)) + aExtra.x * 0.37), ${TV.cols * TV.rows}.0);
          vec2 cell = vec2(mod(k, ${TV.cols}.0), floor(k / ${TV.cols}.0));
          vec2 px = (cell + vec2(0.02 + uv.x * 0.96, 0.03 + (1.0 - uv.y) * 0.94)) * vec2(${TV.w}.0, ${TV.h}.0);
          vMapUv = vec2(px.x / 1024.0, 1.0 - px.y / 1024.0);
        }`);
  };
  decoMat.customProgramCacheKey = () => 'publico-deco';
  const deco = G.count ? new THREE.Mesh(G.build(), decoMat) : null;
  if (deco) { deco.frustumCulled = false; deco.matrixAutoUpdate = false; group.add(deco); }

  // ---------- estado ----------
  let on = true;
  const focus = new V3(fx, 0, fz);
  return {
    group, crowd, deco, count: crowdPts.length, staff: staff.length,
    setVisible(v) { on = !!v; },
    visible() { return on; },
    // chamado a cada vista (applyView): some no modo mapa / corte; corredor até o palco na vista do lugar
    apply(cam, mapMix, cut, pose) {
      const map = mapMix > 0.5 || cut > 0.5;
      crowd.visible = on && !map;
      if (deco) deco.visible = !map;
      if (arch.bares) arch.bares.apply(map); // geladeiras, copos, painéis e patrocínio (bares.js) somem junto
      const seat = pose && pose.seat;
      RU.uHideOn.value = seat ? 1 : 0;
      RU.uCam.value.copy(cam.position); RU.uHideNear.value = seat ? 4.0 : 6.5; // ninguém grande colado na frente do quadro
      if (seat) RU.uHide.value.set(cam.position.x, cam.position.z, focus.x, focus.z);
    },
  };
}
