// Palco e telão, como na casa funcionando (vídeo de referência):
//  - telão de LED de 4 faces pendurado no meio da pista (tronco de pirâmide invertido, contorno de LED);
//  - cubos suspensos de painéis de LED (2×2) dos dois lados do palco (os dos pilares saíram: no lugar deles as
//    mangueiras de LED do teto descem pelos pilares, ver teto.js);
//  - cabeças móveis pretas no pórtico e line arrays grandes pendurados;
//  - poucos lasers finos em leque.
// Custo: a parte opaca entra nas Geo do pórtico (arch.G.rigMetal, sem draw call nova); conteúdo de LED, contorno do
// telão e lentes = 1 malha (shader barato), lasers = 1 malha (animados no shader, sem CPU por quadro).
// Cor de cena: contorno do telão, lentes das cabeças móveis, lente e feixes dos lasers seguem U.sceneA/B (index.js).
// Tudo fica dentro de arch.rig: some no modo mapa junto com as treliças.
// Chame buildPalco(venue, arch, U, T) ANTES de arch.finalize().
import * as THREE from 'three';
import { rgb } from './util.js';
import { CEIL } from './arch.js';
import { TETO } from './teto.js';

const C_BODY = rgb(0x0c0c0e), C_GRILL = rgb(0x1b1c20), C_PIPE = rgb(0x26282c);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const DISC = new THREE.CircleGeometry(1, 14);

// telão central (posição em planta, base, altura, meia-largura embaixo/em cima)
// Cliente: o telão de 4 faces fica pendurado em cima do bar central, no forro rebaixado com os desenhos de LED em volta.
// Com o pé-direito da maquete (6,4 m) ele fica entre o pórtico preto do bar (3,1 m) e o 2º degrau do forro rebaixado da
// ilha (CEIL − STEP2 = 5,7 m), com 20 cm de folga: de 3,25 a 5,5 m (antes 6,0 a 8,3 m; mesma largura). As 8 TVs do bar
// formam um anel logo abaixo dele (publico.js).
const TELAO_Y1 = CEIL - TETO.STEP2 - 0.2;
export const TELAO = { x: 14.7, z: 5.08, y0: TELAO_Y1 - 2.25, y1: TELAO_Y1, b: 1.7, t: 2.3 };

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
function bar(geo, a, b, t, col) { // barra de seção quadrada entre dois pontos
  const A = V3(a), B = V3(b), d = B.clone().sub(A), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize());
  geo.add(BOX, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(len, t, t)), col);
}
const box = (geo, x, y, z, sx, sy, sz, col) => geo.add(BOX, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)), col);

export function buildPalco(venue, arch, U, T) {
  const G = arch.G, S = arch.anchors.stageRig;
  // ---------------------------------------------------------------- malha de LED (todas as faces num buffer só)
  const L = { p: [], uv: [], fx: [] };
  // quad: a,b,c,d anti-horário vistos de frente; uv (0,0) embaixo à esquerda; fx = [tipo, semente, nº de painéis]
  const led = (a, b, c, d, fx) => {
    for (const [v, uv] of [[a, [0, 0]], [b, [1, 0]], [c, [1, 1]], [a, [0, 0]], [c, [1, 1]], [d, [0, 1]]]) { L.p.push(...v); L.uv.push(...uv); L.fx.push(...fx); }
  };
  // peças que seguem a cor da cena (fx = [2, tom 0..1 entre A e B, brilho]): triângulos soltos e barras de seção quadrada
  const ledTri = (a, b, c, fx) => { for (const v of [a, b, c]) { L.p.push(...v); L.uv.push(0.5, 0.5); L.fx.push(...fx); } };
  const ledBar = (a, b, t, fx) => {
    const A = V3(a), B = V3(b), d = B.clone().sub(A).normalize();
    const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(t / 2);
    const v = new THREE.Vector3().crossVectors(d, u).normalize().multiplyScalar(t / 2);
    const P = (p, su, sv) => p.clone().addScaledVector(u, su).addScaledVector(v, sv).toArray();
    for (const [s0, s1] of [[[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]], [[-1, 1], [1, 1]]]) {
      const a0 = P(A, ...s0), a1 = P(A, ...s1), b1 = P(B, ...s1), b0 = P(B, ...s0);
      ledTri(a0, b1, a1, fx); ledTri(a0, b0, b1, fx); // normal para fora (o material só desenha a frente)
    }
  };
  const ledDisc = (c, d, r, fx, n = 12) => { // disco de raio r no centro c, virado para d
    const D = V3(d).normalize(), u = new THREE.Vector3().crossVectors(D, Math.abs(D.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), v = new THREE.Vector3().crossVectors(D, u);
    const C = V3(c), P = (k) => C.clone().addScaledVector(u, Math.cos((k / n) * Math.PI * 2) * r).addScaledVector(v, Math.sin((k / n) * Math.PI * 2) * r).toArray();
    for (let k = 0; k < n; k++) ledTri(C.toArray(), P(k), P(k + 1), fx);
  };
  // face lateral de um tronco de pirâmide/cubo: n = normal para fora (x,z), meia-largura embaixo hb e em cima ht
  const face = (cx, cz, n, y0, y1, hb, ht, off, fx) => {
    const r = [n[1], -n[0]]; // direita de quem olha a face
    const P = (h, s, y) => [cx + n[0] * (h + off) + r[0] * s * h, y, cz + n[1] * (h + off) + r[1] * s * h];
    led(P(hb, -1, y0), P(hb, 1, y0), P(ht, 1, y1), P(ht, -1, y1), fx);
  };
  const NS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  // ---------------------------------------------------------------- 1. telão central de 4 faces
  {
    const { x, z, y0, y1, b, t } = TELAO, CM = arch.G.rigMetal;
    NS.forEach((n, i) => face(x, z, n, y0 + 0.05, y1 - 0.05, b + 0.03 * (b / t), t - 0.03, 0.015, [0, i, 1]));
    // corpo: tronco escuro logo atrás das faces + tampas
    const body = new THREE.CylinderGeometry(t * Math.SQRT2, b * Math.SQRT2, y1 - y0, 4, 1).rotateY(Math.PI / 4);
    CM.add(body, new THREE.Matrix4().makeTranslation(x, (y0 + y1) / 2, z), C_BODY);
    // contorno de LED na cor da cena: arestas inclinadas + aros de cima e de baixo
    const cn = (h, sx, sz, y) => [x + sx * h, y, z + sz * h];
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]], FX_RIM = [2, 1, 2.6];
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = corners[i], [nx, nz] = corners[(i + 1) % 4];
      ledBar(cn(b + 0.02, sx, sz, y0), cn(t + 0.02, sx, sz, y1), 0.028, FX_RIM);
      ledBar(cn(b + 0.02, sx, sz, y0), cn(b + 0.02, nx, nz, y0), 0.028, FX_RIM);
      ledBar(cn(t + 0.02, sx, sz, y1), cn(t + 0.02, nx, nz, y1), 0.028, FX_RIM);
      bar(CM, cn(t * 0.8, sx, sz, y1), cn(t * 0.55, sx, sz, CEIL - TETO.STEP2 + 0.02), 0.025, C_PIPE); // cabos até o fundo do 2º degrau do forro rebaixado da ilha (teto.js)
    }
    arch.anchors.telao = new THREE.Vector3(x, (y0 + y1) / 2, z);
  }

  // ---------------------------------------------------------------- 2. cubos de LED (2×2) suspensos
  let seed = 10;
  const cube = (cx, cy, cz, s) => { // cubo com as 4 laterais de LED, cada uma com 2×2 painéis
    box(G.rigMetal, cx, cy, cz, s * 0.92, s, s * 0.92, C_BODY);
    const sd = seed++;
    NS.forEach((n) => face(cx, cz, n, cy - s / 2 + 0.02, cy + s / 2 - 0.02, s / 2 - 0.02, s / 2 - 0.02, 0.012, [1, sd, 2]));
  };
  if (S) {
    const { tx, ty, z0, z1 } = S;
    // (cliente: os cubos de LED presos nos dois pilares saem — no ano que vem não existem mais; as mangueiras de LED
    // do teto descem pelos pilares, em teto.js)
    // braços além das pontas do pórtico com um cubo pendurado em cada (par suspenso)
    for (const [sgn, zEnd] of [[-1, z0 - 0.6], [1, z1 + 0.6]]) {
      const zOut = zEnd + sgn * 1.7;
      bar(G.rigMetal, [tx, ty + 0.5, zEnd], [tx, ty + 0.5, zOut], 0.07, C_PIPE);
      bar(G.rigMetal, [tx, ty, zEnd], [tx, ty, zOut], 0.07, C_PIPE);
      for (const [dz, dx, y, s] of [[-0.1, 0.2, ty - 0.45, 0.62]]) { // só um cubo suspenso de cada lado (o par), logo abaixo do braço: base a ~4,0 m (2,8 m acima do piso do camarote / 3,2 m do deck do L17 embaixo), acima do olho dos lugares do mezanino ao lado do palco (S1, 3,65 m)
        const cz = zOut - sgn * 0.6 + dz * sgn;
        bar(G.rigMetal, [tx + dx, ty, cz], [tx + dx, y + s / 2, cz], 0.02, C_PIPE);
        cube(tx + dx, y, cz, s);
      }
    }

    // ---------------------------------------------------------------- 3. cabeças móveis pretas (corpo + lente)
    const up = new THREE.Vector3(0, 1, 0);
    for (const hd of S.heads) {
      // base presa na corda de cima do pórtico (ty + 0,5) e a cabeça entre as cordas: o conjunto vai de ty + 0,5 até
      // ~ty, sem passar da corda de baixo (centro da cabeça em hd.y, origem do feixe em arch.js)
      const y = ty + 0.5, yh = hd.y;
      box(G.rigMetal, hd.x, y - 0.03, hd.z, 0.36, 0.06, 0.28, C_BODY);             // base (grampo na corda)
      box(G.rigMetal, hd.x, y - 0.08, hd.z, 0.1, 0.03, 0.42, C_BODY);              // garfo
      for (const s of [-1, 1]) box(G.rigMetal, hd.x, (y - 0.095 + yh - 0.02) / 2, hd.z + s * 0.19, 0.07, y - 0.095 - yh + 0.02, 0.04, C_BODY);
      // cabeça: cilindro apontado para a direção de base do feixe (vai de ~ty até ~ty + 0,41)
      const d = new THREE.Vector3(...hd.dir).normalize(), q = new THREE.Quaternion().setFromUnitVectors(up, d);
      const c = new THREE.Vector3(hd.x, yh, hd.z);
      G.rigMetal.add(CYL, new THREE.Matrix4().compose(c, q, new THREE.Vector3(0.15, 0.34, 0.15)), C_BODY);
      const lp = c.clone().addScaledVector(d, 0.175), lq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
      // lente na cor da cena (tom A/B alternado), sem miolo branco; uma em cada três fica apagada (só o corpo preto à mostra)
      const hk = S.heads.indexOf(hd), off = hk % 3 === 1;
      if (off) G.rigMetal.add(DISC, new THREE.Matrix4().compose(lp, lq, new THREE.Vector3(0.12, 0.12, 1)), [0.035, 0.035, 0.04]);
      else ledDisc(lp.toArray(), d.toArray(), 0.12, [2, hk % 2, 1.2]);
    }

    // ---------------------------------------------------------------- line arrays grandes (curva em J), um de cada lado
    for (const zz of [z0 - 0.15, z1 + 0.15]) {
      // 4 caixas (o pórtico desceu com o forro): a curva termina a ~3,2 m da pista. Os dois ficam sobre a borda do camarote
      // (norte, piso 1,2 m; murinho 2,25 m) e do deck do L17 (sul, 0,85 m): ~2 m livres acima do piso do camarote
      const xa = tx + 0.55, N = 4, top = ty - 0.15;
      bar(G.rigMetal, [xa - 0.1, top + 0.18, zz], [xa + 0.1, top + 0.18, zz], 0.12, C_PIPE);             // barra de suspensão
      for (const s of [-1, 1]) bar(G.rigMetal, [xa, top + 0.18, zz + s * 0.45], [tx, ty, zz + s * 0.45], 0.02, C_PIPE); // correntes
      let y = top, x = xa, ang = 0;
      for (let k = 0; k < N; k++) {
        const hk = 0.36, m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - hk / 2, zz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -ang), new THREE.Vector3(0.78, hk - 0.015, 1.15));
        G.rigMetal.add(BOX, m, C_BODY);
        // grade frontal (um tom acima, voltada para o público)
        const g = new THREE.Matrix4().compose(new THREE.Vector3(x + 0.392 * Math.cos(ang), y - hk / 2 - 0.392 * Math.sin(ang), zz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -ang), new THREE.Vector3(0.01, hk - 0.06, 1.08));
        G.rigMetal.add(BOX, g, C_GRILL);
        y -= hk * Math.cos(ang); x -= hk * Math.sin(ang) * 0.5; ang += 0.035 + k * 0.012;
      }
    }
  }

  // ---------------------------------------------------------------- 4. lasers na cor da cena (poucos, finos, em leque)
  const lasers = [];
  if (S) {
    const { xFront, h, zc } = S;
    for (const [oz, base] of [[zc - 2.2, -0.12], [zc + 2.2, 0.12]]) {
      // caixa do laser na borda do palco
      box(G.rigMetal, xFront - 0.95, h + 0.14, oz, 0.34, 0.24, 0.3, C_BODY);
      ledDisc([xFront - 0.775, h + 0.16, oz], [1, 0, 0], 0.035, [2, oz > zc ? 1 : 0, 4.5], 8);
      // feixes para o alto, rumo à fumaça sobre o palco (no vídeo eles não varrem o salão na horizontal)
      for (let k = 0; k < 4; k++) lasers.push({ o: [xFront - 0.76, h + 0.16, oz], yaw: base * 0.5 + (k - 1.5) * 0.06, pitch: 0.55 + 0.1 * k, sp: 0.35 + 0.07 * k, ph: k * 1.9 + oz, tone: oz > zc ? 1 : 0 });
    }
  }
  const ledGeo = new THREE.BufferGeometry();
  ledGeo.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3));
  ledGeo.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2));
  ledGeo.setAttribute('aFx', new THREE.Float32BufferAttribute(L.fx, 3));
  const logo = T && T.logo;
  const ledMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uDay: U.day, uPal: U.palette, uSA: U.sceneA, uSB: U.sceneB, uLogo: { value: logo || null }, uLogoAsp: { value: logo && logo.image ? logo.image.width / logo.image.height : 4 } },
    vertexShader: 'attribute vec3 aFx; varying vec2 vUv; varying vec3 vFx; void main(){ vUv = uv; vFx = aFx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; varying vec3 vFx; uniform float uTime; uniform float uDay; uniform vec3 uPal[3]; uniform vec3 uSA; uniform vec3 uSB; uniform sampler2D uLogo; uniform float uLogoAsp;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      // telão central: três "cenas" que se alternam (logo / câmera do show / grafismo), iguais nas 4 faces
      vec3 telao(vec2 uv, float fi){
        float t = uTime, sc = mod(floor(t / 7.0), 3.0), ph = fract(t / 7.0);
        vec3 col;
        if (sc < 0.5) {
          vec2 p = (uv - 0.5) * vec2(1.7, 1.0);
          float n = noise(p * 2.0 + vec2(t * 0.15, -t * 0.1));
          float bands = sin(p.y * 7.0 + n * 3.0 + t * 0.6) * 0.5 + 0.5;
          col = mix(uPal[0], uPal[2], smoothstep(0.2, 0.9, bands)) * (0.35 + 0.6 * bands);
          vec2 luv = vec2((uv.x - 0.5) / 0.78 + 0.5, (uv.y - 0.5) / (0.78 * 1.7 / uLogoAsp) + 0.5);
          float inL = step(0.0, luv.x) * step(luv.x, 1.0) * step(0.0, luv.y) * step(luv.y, 1.0);
          float lg = texture2D(uLogo, clamp(luv, 0.0, 1.0)).r * inL;
          col = mix(col * 0.6, vec3(1.0, 0.97, 0.95) * 1.15, lg);
        } else if (sc < 1.5) {
          // câmera do show: fundo quente e claro, faixas vermelhas, focos se mexendo e uma silhueta no centro
          vec3 bg = mix(vec3(0.7, 0.16, 0.2), vec3(0.85, 0.72, 0.68), smoothstep(0.15, 0.8, uv.y));
          bg *= 0.75 + 0.25 * step(0.5, fract(uv.x * 6.0 + 0.25));
          float stripe = step(0.18, uv.y) * step(uv.y, 0.27);
          bg = mix(bg, vec3(0.75, 0.06, 0.1), stripe);
          for (int i = 0; i < 3; i++) { float fi2 = float(i);
            vec2 c = vec2(0.2 + 0.3 * fi2 + 0.08 * sin(t * 0.7 + fi2 * 2.0), 0.85); bg += vec3(0.4, 0.5, 0.9) * exp(-dot(uv - c, uv - c) * 40.0); }
          float body = smoothstep(0.2, 0.17, length((uv - vec2(0.5 + 0.03 * sin(t * 0.9), 0.05)) * vec2(1.5, 0.62)));
          float head = smoothstep(0.1, 0.085, length((uv - vec2(0.5 + 0.03 * sin(t * 0.9), 0.5)) * vec2(1.5, 1.0)));
          col = mix(bg, vec3(0.1, 0.08, 0.1), max(body, head));
        } else {
          // grafismo: zigue-zagues magenta/roxo correndo (eco das linhas do teto)
          float zz = abs(fract(uv.x * 3.0 + t * 0.2) - 0.5) * 0.6;
          float l = fract((uv.y + zz) * 5.0 - t * 0.5);
          col = mix(vec3(0.25, 0.02, 0.4), vec3(1.0, 0.15, 0.8), smoothstep(0.45, 0.55, l) * smoothstep(1.0, 0.8, l));
          col += uPal[1] * 0.25 * noise(uv * 4.0 + t * 0.3);
        }
        // troca de cena: escurece rápido nas bordas do ciclo
        col *= smoothstep(0.0, 0.04, ph) * smoothstep(1.0, 0.96, ph);
        return col;
      }
      // cubos: "vídeo" quente como no vídeo de referência — faixas vermelhas e brancas correndo, um foco claro
      // que passa e, de vez em quando, o mesmo grafismo magenta do telão (nada de manchas aleatórias)
      vec3 cubo(vec2 uv, float sd){
        float t = uTime + sd * 2.3;
        float sc = step(0.7, fract(t / 11.0));
        float band = smoothstep(0.35, 0.65, sin((uv.y * 2.2 + uv.x * 0.6) * 3.1416 + t * 1.3) * 0.5 + 0.5);
        vec3 warm = mix(vec3(0.55, 0.03, 0.06), vec3(0.98, 0.86, 0.8), band * 0.85);
        vec2 c = vec2(0.5 + 0.35 * sin(t * 0.7), 0.55 + 0.25 * cos(t * 0.5));
        warm += vec3(0.6, 0.45, 0.4) * exp(-dot(uv - c, uv - c) * 12.0);
        warm *= 0.65 + 0.35 * smoothstep(0.0, 0.9, uv.y);
        float zz = abs(fract(uv.x * 2.0 + t * 0.2) - 0.5) * 0.6;
        float l = fract((uv.y + zz) * 3.0 - t * 0.5);
        vec3 mg = mix(vec3(0.25, 0.02, 0.4), vec3(1.0, 0.15, 0.8), smoothstep(0.45, 0.55, l) * smoothstep(1.0, 0.8, l));
        return mix(warm, mg, sc) * 0.7;
      }
      void main(){
        if (vFx.x > 1.5) { // contorno do telão e lentes: cor da cena (de dia quase apagam, como as fitas do teto)
          gl_FragColor = vec4(mix(uSA, uSB, vFx.y) * vFx.z * mix(1.0, 0.12, uDay), 1.0); return;
        }
        bool isCube = vFx.x > 0.5;
        vec3 col = isCube ? cubo(vUv, vFx.y) : telao(vUv, vFx.y);
        // painéis (2×2 nos cubos) com junta escura + grade de pixels que some ao longe
        vec2 pan = abs(fract(vUv * vFx.z) - 0.5); float seam = isCube ? step(0.43, max(pan.x, pan.y)) : smoothstep(0.47, 0.5, max(pan.x, pan.y)); // cubos: moldura preta de ~7% por painel
        vec2 g = vUv * (isCube ? 64.0 : 120.0); vec2 cell = fract(g) - 0.5; float fw = max(fwidth(g.x), fwidth(g.y));
        float dotm = mix(isCube ? 0.85 + 0.15 * smoothstep(0.5, 0.3, max(abs(cell.x), abs(cell.y))) : smoothstep(0.5, 0.2, length(cell)) * 1.45, 1.0, clamp(fw * 1.6, 0.0, 1.0)); // grade de pixel leve nos cubos
        col *= dotm * (1.0 - seam * (isCube ? 0.97 : 0.4));
        gl_FragColor = vec4(col * (isCube ? 1.4 : 1.45) * mix(1.0, 0.7, uDay), 1.0);
      }`,
  });
  const ledMesh = new THREE.Mesh(ledGeo, ledMat); ledMesh.frustumCulled = false; ledMesh.matrixAutoUpdate = false; ledMesh.layers.enable(1);
  arch.rig.add(ledMesh);

  if (lasers.length) {
    const p = [], o = [], a = [], tn = [];
    for (const l of lasers) {
      // dois planos cruzados ao longo de +x local (0..1); y/z = ±1 na largura
      const vs = [[0, -1, 0], [1, -1, 0], [1, 1, 0], [0, -1, 0], [1, 1, 0], [0, 1, 0], [0, 0, -1], [1, 0, -1], [1, 0, 1], [0, 0, -1], [1, 0, 1], [0, 0, 1]];
      for (const v of vs) { p.push(...v); o.push(...l.o); a.push(l.yaw, l.pitch, l.sp, l.ph); tn.push(l.tone); }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    lg.setAttribute('aO', new THREE.Float32BufferAttribute(o, 3));
    lg.setAttribute('aL', new THREE.Float32BufferAttribute(a, 4));
    lg.setAttribute('aTone', new THREE.Float32BufferAttribute(tn, 1));
    const lm = new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uK: U.beamK, uSA: U.sceneA, uSB: U.sceneB },
      vertexShader: `attribute vec3 aO; attribute vec4 aL; attribute float aTone; uniform float uTime; uniform vec3 uSA; uniform vec3 uSB; varying float vW; varying float vT; varying float vOn; varying vec3 vCol;
        void main(){
          float yaw = aL.x + 0.1 * sin(uTime * aL.z + aL.w);
          float pit = aL.y + 0.08 * sin(uTime * aL.z * 0.63 + aL.w * 1.7);
          vec3 d = vec3(cos(pit) * cos(yaw), sin(pit), cos(pit) * sin(yaw));
          vec3 s = normalize(cross(d, vec3(0.0, 1.0, 0.0))); vec3 u = cross(s, d);
          float W = 0.028, Lg = 11.0;
          vec3 wp = aO + d * position.x * Lg + (s * position.y + u * position.z) * W * (1.0 + position.x * 0.6);
          vW = position.y + position.z; vT = position.x; vCol = mix(uSA, uSB, aTone);
          // liga/desliga em sequência (cada feixe no seu tempo)
          vOn = smoothstep(0.25, 0.32, fract(uTime * 0.11 + aL.w * 0.17)) * (0.6 + 0.4 * sin(uTime * 2.1 + aL.w));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }`,
      fragmentShader: `varying float vW; varying float vT; varying float vOn; varying vec3 vCol; uniform float uK;
        void main(){ float prof = exp(-vW * vW * 5.0); float along = (1.0 - vT) * smoothstep(0.0, 0.01, vT);
          gl_FragColor = vec4(vCol * prof * along * vOn * uK * 1.1, 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    const lmesh = new THREE.Mesh(lg, lm); lmesh.frustumCulled = false; lmesh.matrixAutoUpdate = false; lmesh.renderOrder = 8; lmesh.layers.enable(1);
    arch.rig.add(lmesh);
  }
  return { led: ledMesh };
}
