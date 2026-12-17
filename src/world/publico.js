// A casa funcionando: público em pé na pista, bartenders de jaleco branco, vitrines iluminadas e garrafinhas de água
// no bar central e a parede de TVs ao lado dele (vídeo de referência do cliente).
// Custo: 2 draw calls — público + bartenders (um InstancedMesh) e a decoração do bar (uma malha com atlas em canvas).
// Sem luzes reais: tudo é emissivo + bloom. O público some no modo mapa e abre um corredor até o palco na vista do lugar.
import * as THREE from 'three';
import { Geo, pointInPoly, rng, rgb } from './util.js';
import { PILARES } from './arch.js';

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

// Pessoa low-poly (~124 triângulos), pés em y = 0, frente para +z. Atributo aPart por vértice:
// 0 tronco/braços (roupa), 1 cabeça (pele/cabelo), 2 braço levantado, 3 celular aceso, 5 pernas, 6 braço direito abaixado
function personGeometry() {
  const parts = [];
  const put = (g, part, m) => { g = g.toNonIndexed(); if (m) g.applyMatrix4(m); g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1)); g.deleteAttribute('uv'); parts.push(g); };
  // pernas: dois prismas abertos de 4 lados, afinando para o tornozelo
  const leg = new THREE.CylinderGeometry(0.078, 0.05, 0.9, 4, 1, true).rotateY(Math.PI / 4);
  put(leg, 5, mat4(-0.08, 0.45, 0, 1, 1, 0.9)); put(leg.clone(), 5, mat4(0.08, 0.45, 0, 1, 1, 0.9));
  // tronco: prisma de 6 lados, ombros mais largos que a cintura
  const torso = new THREE.CylinderGeometry(0.19, 0.14, 0.6, 6, 1); put(torso, 0, mat4(0, 1.17, 0, 1, 1, 0.56));
  const head = new THREE.SphereGeometry(0.1, 8, 6); put(head, 1, mat4(0, 1.6, 0.01, 0.95, 1.15, 1.05));
  // braços: prismas abertos de 4 lados, levemente abertos para fora
  const arm = new THREE.CylinderGeometry(0.042, 0.034, 0.6, 4, 1, true).rotateY(Math.PI / 4);
  const side = (sx) => new THREE.Matrix4().compose(new V3(sx * 0.215, 1.15, 0), new Q().setFromAxisAngle(new V3(0, 0, 1), sx * 0.09), new V3(1, 1, 1));
  put(arm, 0, side(-1));
  put(arm.clone(), 6, side(1));
  // braço levantado (do ombro direito para cima) e o celular na mão
  const up = new THREE.Matrix4().compose(new V3(0.25, 1.72, 0.04), new Q().setFromAxisAngle(new V3(0, 0, 1), -0.14), new V3(1, 1, 1));
  put(arm.clone(), 2, up);
  put(new THREE.BoxGeometry(0.07, 0.13, 0.012), 3, new THREE.Matrix4().compose(new V3(0.3, 2.04, 0.07), new Q().setFromAxisAngle(new V3(1, 0, 0), -0.35), new V3(1, 1, 1)));
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), part = new Float32Array(n);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); part.set(g.attributes.aPart.array, o); o += g.attributes.position.count; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  return geo;
}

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
// pouca gente nas plataformas (camarote / mezanino), só onde não há lugar
function placeUpstairs(venue, arch, n, seed = 5) {
  const rnd = rng(seed), out = [];
  const ups = venue.places.filter((p) => p.level !== 'pista');
  for (let tries = 0; tries < 8000 && out.length < n; tries++) {
    const pl = arch.plats[Math.floor(rnd() * arch.plats.length)];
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

// ------------------------------------------------------------------ atlas (1024²): 16 quadros de "vídeo" das TVs + vitrine
const TV = { cols: 4, rows: 4, w: 256, h: 144 };          // quadros 256×144 nos 576 px de cima
const VIT = { x: 0, y: 600, w: 160, h: 380 };              // face da vitrine
const WHITE = { x: 200, y: 620 };                          // pixel branco (garrafas, moldura)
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
  // vitrine: luz branca-fria por dentro, três prateleiras com garrafas em silhueta, moldura escura
  { const { x, y, w, h } = VIT;
    const lg = g.createLinearGradient(x, y, x, y + h); lg.addColorStop(0, '#f4fbff'); lg.addColorStop(0.5, '#dfeefa'); lg.addColorStop(1, '#bcd3e6'); g.fillStyle = lg; g.fillRect(x, y, w, h);
    const rg = g.createRadialGradient(x + w / 2, y + h * 0.4, 10, x + w / 2, y + h * 0.4, h * 0.6); rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(x, y, w, h);
    for (let s = 0; s < 3; s++) {
      const sy = y + 26 + s * ((h - 40) / 3), base = sy + (h - 40) / 3 - 10;
      g.fillStyle = 'rgba(90,110,130,0.65)'; g.fillRect(x + 8, base, w - 16, 4);
      for (let i = 0; i < 6; i++) {
        const bx = x + 16 + i * ((w - 32) / 5.5) + rnd() * 4, bh = 50 + rnd() * 34, bw = 9 + rnd() * 5;
        g.fillStyle = `rgba(${30 + rnd() * 40 | 0},${40 + rnd() * 40 | 0},${60 + rnd() * 50 | 0},0.78)`;
        g.fillRect(bx - bw / 2, base - bh * 0.62, bw, bh * 0.62); g.fillRect(bx - 2.5, base - bh, 5, bh * 0.4);
      }
    }
    g.strokeStyle = '#1a1d22'; g.lineWidth = 9; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
  }
  g.fillStyle = '#fff'; g.fillRect(WHITE.x - 8, WHITE.y - 8, 16, 16);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}
const auv = (px, py) => [px / 1024, 1 - py / 1024]; // pixel do canvas → uv (flipY)

// ------------------------------------------------------------------ montagem
export function buildPublico(venue, arch, U) {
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
  const N = crowdPts.length + staff.length;
  const geo = personGeometry();
  const info = new Float32Array(N * 4);
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.0, color: 0xffffff });
  const RU = { uHide: { value: new THREE.Vector4() }, uHideOn: { value: 0 }, uCam: { value: new V3() }, uHideNear: { value: 3 } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, RU, { uTime: U.time, uDay: U.day, uPal: U.palette });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPart; attribute vec4 aInfo; uniform float uTime; uniform vec4 uHide; uniform float uHideOn; uniform vec3 uCam; uniform float uHideNear;
        varying float vPart; varying vec4 vInfo; varying float vLy;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPart = aPart; vInfo = aInfo; vLy = position.y;
        float hide = 0.0;
        if (aPart > 1.5 && aPart < 2.5 && aInfo.x < 0.5) hide = 1.0;   // braço levantado só em quem levanta
        if (aPart > 5.5 && aInfo.x > 0.5) hide = 1.0;                  // ... e aí some o braço abaixado
        if (aPart > 2.5 && aPart < 3.5 && aInfo.y < 0.5) hide = 1.0;   // celular aceso
        // balanço de pista: sobe e desce de leve, braço no ar acompanha
        float ph = uTime * (2.0 + 0.6 * fract(aInfo.w * 7.1)) + aInfo.w;
        transformed.y += 0.022 * sin(ph) * smoothstep(0.2, 1.0, position.y) * step(aInfo.z, 1.5);
        if (aPart > 1.5 && aPart < 3.5) transformed.x += 0.07 * sin(ph * 0.5) * max(0.0, position.y - 1.4);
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
        uniform float uDay; uniform vec3 uPal[3]; varying float vPart; varying vec4 vInfo; varying float vLy;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float tone = fract(vInfo.z);
          vec3 skin = mix(vec3(0.10, 0.055, 0.035), vec3(0.62, 0.40, 0.30), tone) * mix(0.3, 1.0, uDay); // à noite a pele fica bem mais escura: no vídeo o público é uma massa escura em contraluz
          float hh = fract(vInfo.w * 3.7);
          vec3 hair = hh < 0.55 ? vec3(0.012, 0.009, 0.007) : hh < 0.8 ? vec3(0.06, 0.035, 0.018) : vec3(0.42, 0.30, 0.15);
          if (vPart > 0.5 && vPart < 1.5) diffuseColor.rgb = (vLy > 1.615 || (vLy > 1.55 && hh > 0.62 && vInfo.z < 1.5)) ? hair : skin;
          else if (vPart > 4.5 && vPart < 5.5) diffuseColor.rgb = vInfo.z > 1.5 ? vec3(0.015) : vColor.rgb * 0.35 + vec3(0.006, 0.008, 0.014);
          else if (vPart > 1.5 && vPart < 2.5 && vLy > 1.95) diffuseColor.rgb = skin;
          else if (vPart > 2.5 && vPart < 3.5) diffuseColor.rgb = vec3(0.02);
          diffuseColor.rgb *= mix(0.45, 1.0, uDay); // à noite, silhueta escura (sem cara de manequim)
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // contraluz colorido do palco e do teto de LED (lê a silhueta no escuro), como no vídeo
          float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);
          vec3 rimC = mix(uPal[2], uPal[1], 0.35 + 0.3 * sin(vInfo.w)) * 0.28;
          totalEmissiveRadiance += rimC * rim * (1.0 - uDay) * (vPart > 2.5 && vPart < 3.5 ? 0.0 : 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * 0.03 * (1.0 - uDay); // não some de todo no escuro
          if (vPart > 2.5 && vPart < 3.5) totalEmissiveRadiance += vec3(1.7, 1.9, 2.3) * (1.0 - 0.5 * uDay);
          vec3 dUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); float dH = 0.6 + 0.4 * dot(normal, dUp);
          totalEmissiveRadiance += uDay * dH * (diffuseColor.rgb * 3.0 + vec3(0.03));
        }`);
  };
  mat.customProgramCacheKey = () => 'publico-crowd';
  const crowd = new THREE.InstancedMesh(geo, mat, N);
  crowd.frustumCulled = false;
  const rnd = rng(23), col = new THREE.Color();
  // roupas: tudo escuro (preto, grafite, marinho, vinho, marrom)
  const CLOTH = [0x0b0b0d, 0x0b0b0d, 0x111216, 0x16181e, 0x0d1424, 0x1a1010, 0x241a14, 0x1f2328, 0x2b1830, 0x3a3f46, 0x0b0b0d, 0x15161a, 0x2a2420]; // sem roupa clara: no vídeo o público é uma massa escura
  const fx = venue.stage.focus[0], fz = venue.stage.focus[1];
  let i = 0;
  for (const p of crowdPts) {
    // olha para o palco (ou para o bar, se estiver encostado nele), com variação
    let tx = fx, tz = fz;
    if (bar) { const dbx = Math.max(Math.abs(p.x - bar.x) - bar.w / 2, 0), dbz = Math.max(Math.abs(p.z - bar.z) - bar.d / 2, 0); if (Math.hypot(dbx, dbz) < 1.9) { tx = bar.x; tz = Math.max(bar.z - bar.d / 2, Math.min(bar.z + bar.d / 2, p.z)); } }
    let face = Math.atan2(tx - p.x, tz - p.z) + (rnd() - 0.5) * 1.3;
    if (rnd() < 0.18) face += Math.PI * (0.6 + rnd() * 0.8); // rodinhas de conversa
    const s = 0.87 + rnd() * 0.15, w = 0.9 + rnd() * 0.2; // ~5% mais baixos que antes
    crowd.setMatrixAt(i, mat4(p.x, p.y, p.z, w, s, w, face));
    col.setHex(CLOTH[Math.floor(rnd() * CLOTH.length)]); crowd.setColorAt(i, col);
    const near = Math.hypot(p.x - fx, p.z - fz) < 16;
    const arm = rnd() < (near ? 0.22 : 0.08) ? 1 : 0, phone = arm && rnd() < 0.45 ? 1 : 0;
    info.set([arm, phone, rnd(), rnd() * 6.283], i * 4); i++;
  }
  for (const p of staff) { // bartenders: jaleco branco, calça preta
    crowd.setMatrixAt(i, mat4(p.x, p.y, p.z, 1, 0.98 + rnd() * 0.06, 1, p.face + (rnd() - 0.5) * 0.5));
    col.setRGB(0.78, 0.78, 0.76); crowd.setColorAt(i, col);
    info.set([0, 0, 2 + rnd(), rnd() * 6.283], i * 4); i++; // z ≥ 2: equipe (sem balanço, calça preta)
  }
  crowd.instanceMatrix.needsUpdate = true; if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  group.add(crowd);

  // ---------- decoração do bar central + parede de TVs: uma malha com atlas ----------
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
  const CYLG = new THREE.CylinderGeometry(1, 1, 1, 5, 1);

  if (bar) {
    const hw = bar.w / 2, hd = bar.d / 2, inw = 0.45, yTop = h0 + 1.1 + 0.035;
    const vu = [auv(VIT.x, VIT.y + VIT.h), auv(VIT.x + VIT.w, VIT.y + VIT.h), auv(VIT.x + VIT.w, VIT.y), auv(VIT.x, VIT.y)];
    const VC = [1.25, 1.32, 1.42];
    const vitrine = (x, z) => {
      const s = 0.46, H = 0.88, yc = yTop + H / 2;
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) face(x + nx * s / 2, yc, z + nz * s / 2, s, H, nx, nz, vu, VC);
      solid(x, yTop + H + 0.02, z, s + 0.03, 0.04, s + 0.03, [0.05, 0.05, 0.055]);      // tampa escura
      solid(x, yTop + 0.03, z, s + 0.04, 0.06, s + 0.04, [0.03, 0.03, 0.035]);          // base
    };
    // garrafinhas de água azuis em fileiras (tampa clara)
    const bottles = (x, z, along, nRows, nCols) => {
      for (let r = 0; r < nRows; r++) for (let c = 0; c < nCols; c++) {
        const ox = along === 'z' ? (r - (nRows - 1) / 2) * 0.085 : (c - (nCols - 1) / 2) * 0.085;
        const oz = along === 'z' ? (c - (nCols - 1) / 2) * 0.085 : (r - (nRows - 1) / 2) * 0.085;
        solid(x + ox, yTop + 0.11, z + oz, 0.032, 0.22, 0.032, [0.06, 0.32, 1.25], 0, CYLG);
      }
    };
    for (const sx of [-1, 1]) {
      const x = bar.x + sx * (hw - inw) + sx * 0.06;
      for (const t of [-0.3, 0.02, 0.3]) vitrine(x, bar.z + t * bar.d);
      for (const t of [-0.42, -0.16, 0.16, 0.42]) bottles(x, bar.z + t * bar.d, 'z', 2, 6);
    }
    for (const sz of [-1, 1]) {
      const z = bar.z + sz * (hd - inw) + sz * 0.06;
      vitrine(bar.x - 1.6, z);
      bottles(bar.x + 1.2, z, 'x', 2, 7);
    }
  }

  // parede de TVs: 2 fileiras × 4, pendurada no alto do lado oeste da ilha do bar central (de frente para a pista),
  // apoiada sobre o pórtico preto do bar — como no vídeo, onde as TVs aparecem logo acima do bar.
  // Fica toda acima de 3,7 m e some no modo mapa (deco.visible), então não tapa nenhum número.
  if (bar) {
    const ux = 0, uz = 1, nx = -1, nz = 0;
    const cx = bar.x - bar.w / 2 + 0.6, cz = bar.z;
    const tw = 1.6, th = 0.9, gap = 0.12, W = 4 * tw + 3 * gap + 0.5, y0 = 3.3; // abaixo do telão de 4 faces, que fica logo acima do bar
    const ry = Math.atan2(nx, nz);
    solid(cx + nx * 0.14, y0 + 1.06, cz + nz * 0.14, W, 2.5, 0.28, [0.012, 0.012, 0.014], ry); // caixa preta que segura as TVs
    for (const s2 of [-1, 1]) solid(cx + nx * 0.14, (y0 + 2.31 + 8.85) / 2, cz + uz * s2 * W * 0.4, 0.03, 8.85 - y0 - 2.31, 0.03, [0.03, 0.03, 0.035], ry); // cabos até o forro
    const tuv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      const off = (c - 1.5) * (tw + gap), yc = y0 + 0.35 + th / 2 + r * (th + gap);
      const x = cx + nx * 0.3 + ux * off, z = cz + nz * 0.3 + uz * off;
      solid(x - nx * 0.02, yc, z - nz * 0.02, tw + 0.06, th + 0.06, 0.05, [0.02, 0.02, 0.022], ry); // moldura
      face(x + nx * 0.006, yc, z + nz * 0.006, tw, th, nx, nz, tuv, [1.55, 1.55, 1.55], r * 4 + c);
    }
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
      const seat = pose && pose.seat;
      RU.uHideOn.value = seat ? 1 : 0;
      RU.uCam.value.copy(cam.position); RU.uHideNear.value = seat ? 4.0 : 6.5; // ninguém grande colado na frente do quadro
      if (seat) RU.uHide.value.set(cam.position.x, cam.position.z, focus.x, focus.z);
    },
  };
}
