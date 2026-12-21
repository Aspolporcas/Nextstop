// Bares e patrocínio de parede (vídeos da casa vazia e em montagem):
//  - bar central (ilha): balcão BRANCO liso (tampo e frente) com rodapé recuado aceso pela fita de LED âmbar, que banha
//    forte o piso logo à frente; por dentro, bancada de inox com pilhas de copos e, no meio da ilha, geladeiras de porta
//    de vidro acesas (latas e garrafas em silhueta; cabeçote prata, só duas com a marca) costas com costas,
//    intercaladas com bancadas de inox com garrafinhas de água azuis;
//  - bar do mezanino: o mesmo balcão branco e, no fundo, parede de vidro retroiluminado AZUL em moldura branca fina —
//    galhos de luz no trecho oeste, canelado fosco liso no leste (vídeos + maquete); na ponta oeste, o caixa (trecho baixo com
//    a maquininha, gabinete e porta de serviço preta) e, na leste, uma coluna branca;
//  - bar do fundo (#BRILHA JK): balcão branco-menta, estante de nichos âmbar e o letreiro de lâmpadas pendurado inclinado;
//  - patrocínio liberado pelo cliente: neon vermelho "Red Bull" em 2 paredes e pares de telas "VODKA & RED BULL".
// Custo: 3 draw calls com um atlas em canvas 1024² — balcões (sempre visíveis, inclusive no mapa), o resto dos bares e
// o patrocínio (some no modo mapa, como sumiam as vitrines) e o banho âmbar do LED no piso (aditivo, idem). Sem luzes
// reais: tudo emissivo (cor > 1 brilha com o bloom). Por vértice, aExtra.x é o ganho no modo dia (luz de serviço) e
// aExtra.y quanto o branco toma a cor da luz da cena à noite (U.sceneA, magenta/verde/azul, como nos vídeos); no mapa
// os balcões escurecem (U.mapMix) para não competir com as cores das categorias. Os uniformes compartilhados chegam
// por bind(U) e a visibilidade por apply(map), ambos chamados em publico.js.
import * as THREE from 'three';
import { Geo, rgb, rng, chamferBox } from './util.js';

export const MQ_V = 0.625, MQ_SIGN_ASPECT = 352 / 2048; // atlas do bar ao lado do palco: estante embaixo (v < MQ_V), letreiro em cima

const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const mat4 = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry), new V3(sx, sy, sz));
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CBOX = chamferBox(0.07);
const DISC = new THREE.CircleGeometry(1, 10).rotateX(Math.PI / 2); // olhando para baixo
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const CUP = new THREE.CylinderGeometry(1, 0.8, 1, 7, 1);   // pilha de copos plásticos (afina para baixo)
const BOT = new THREE.CylinderGeometry(1, 1, 1, 6, 1);     // garrafinha
function beamBetween(geo, a, b, t, col) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(1, 0, 0), d.normalize());
  geo.add(BOX, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new V3(len, t, t)), col);
}

// cores (lineares)
const WHITE = [0.20, 0.205, 0.21];                // balcão branco: sem luz própria, só o "branco no escuro" (emissivo fraco)
const AMBER = rgb(0xff9a3c), WARM = rgb(0xffb070), C_DARK = rgb(0x0d0e10), C_BLACKM = rgb(0x26282c);
const INOX = [0.5, 0.52, 0.55];                   // inox (multiplica a textura escovada)
const PLINTH = rgb(0x050607);

// ------------------------------------------------------------------ atlas 1024² (canvas)
const S = 1024;
const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
const RG = {
  fridge: [0, 0, 256, 512],      // porta de vidro da geladeira com o cabeçote "Red Bull" (só 2 portas)
  fridgeN: [768, 384, 1024, 896], // a mesma porta com cabeçote prata liso (as outras)
  panel: [256, 0, 512, 512],     // painel de vidro canelado azul retroiluminado
  branch: [0, 514, 344, 680],    // o mesmo vidro com galhos de luz (desenhado deitado: o topo do painel à esquerda)
  poster: [512, 0, 768, 448],    // tela vertical "VODKA & RED BULL"
  neon: [16, 694, 656, 994],     // neon "Red Bull" (fundo transparente, recortado por alphaTest)
  inox: [768, 0, 1024, 384],     // porta de armário de inox escovado (bancadas por dentro dos balcões)
  white: [904, 904, 1016, 1016], // pixel branco (caixas e copos sem textura)
};
const uvR = ([x0, y0, x1, y1], pad = 2, flip = false) => {
  const u0 = (x0 + pad) / S, u1 = (x1 - pad) / S, v0 = 1 - (y1 - pad) / S, v1 = 1 - (y0 + pad) / S;
  return flip ? [[u1, v0], [u0, v0], [u0, v1], [u1, v1]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
};
// região desenhada deitada (topo do painel em x0, esquerda do painel em y1): cantos baixo-esq., baixo-dir., cima-dir., cima-esq.
const uvRot = ([x0, y0, x1, y1], pad = 2, flip = false) => {
  const u0 = (x0 + pad) / S, u1 = (x1 - pad) / S, v0 = 1 - (y1 - pad) / S, v1 = 1 - (y0 + pad) / S;
  const BL = [u1, v0], BR = [u1, v1], TR = [u0, v1], TL = [u0, v0];
  return flip ? [BR, BL, TL, TR] : [BL, BR, TR, TL];
};
const WUV = [960 / S, 1 - 960 / S];

function makeAtlas() {
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d'), rnd = rng(57);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  // ---- geladeira: moldura escura, cabeçote prata (com ou sem a marca), interior branco-azulado com prateleiras de latas/garrafas
  const fridgeArt = ([x, y, x1, y1], brand) => {
    const w = x1 - x, h = y1 - y, hh = 70;
    g.fillStyle = '#121418'; g.fillRect(x, y, w, h);
    const hg = g.createLinearGradient(x, y, x, y + hh); hg.addColorStop(0, '#e6e9ee'); hg.addColorStop(1, '#a9b1bb');
    g.fillStyle = hg; g.fillRect(x + 8, y + 8, w - 16, hh - 12);
    if (brand) {
      g.fillStyle = '#ffc21a'; g.beginPath(); g.arc(x + w / 2, y + 26, 13, 0, Math.PI * 2); g.fill(); // sol
      g.fillStyle = '#d4122e'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 25px ${FONT}`;
      g.fillText('Red Bull', x + w / 2, y + 50);
    } else { // cabeçote liso: só um filete escuro e o "led" verde do termostato
      g.fillStyle = 'rgba(40,46,54,0.55)'; g.fillRect(x + 22, y + 36, w - 44, 3);
      g.fillStyle = '#3cff8a'; g.fillRect(x + w - 34, y + 22, 8, 5);
    }
    const ix = x + 14, iy = y + hh + 4, iw = w - 28, ih = h - hh - 44;
    const lg = g.createLinearGradient(ix, iy, ix, iy + ih); lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.5, '#eef6ff'); lg.addColorStop(1, '#cfe0f0');
    g.fillStyle = lg; g.fillRect(ix, iy, iw, ih);
    const shelves = 5, sh = ih / shelves;
    for (let s = 0; s < shelves; s++) {
      const base = iy + (s + 1) * sh - 6;
      g.fillStyle = 'rgba(70,90,110,0.7)'; g.fillRect(ix + 2, base, iw - 4, 4);
      const kind = s === 4 ? 'water' : s === 2 && rnd() < 0.5 ? 'mix' : 'can';
      let bx = ix + 6;
      while (bx < ix + iw - 16) {
        if (kind === 'water') { // garrafas de água: azul-claro, altas
          const bw = 15, bh = sh * 0.78;
          g.fillStyle = 'rgba(70,150,235,0.85)'; g.fillRect(bx, base - bh * 0.72, bw, bh * 0.72); g.fillRect(bx + 5, base - bh, 5, bh * 0.3);
          g.fillStyle = '#1d4fd0'; g.fillRect(bx + 4, base - bh - 2, 7, 4);
          bx += bw + 4;
        } else { // latas: metade de cima azul, de baixo prata, com o sol vermelho no meio (algumas amarelas/verdes)
          const bw = 15, bh = Math.min(34, sh * 0.62), r = rnd();
          const top = kind === 'mix' && r < 0.35 ? '#e8c21c' : kind === 'mix' && r < 0.6 ? '#3cbf5a' : '#1f3d9a';
          g.fillStyle = '#c5cad2'; g.fillRect(bx, base - bh, bw, bh);
          g.fillStyle = top; g.fillRect(bx, base - bh, bw / 2, bh); g.fillRect(bx, base - bh, bw, bh * 0.28);
          g.fillStyle = '#d4122e'; g.fillRect(bx + 5, base - bh * 0.55, 5, 5);
          bx += bw + 3;
        }
      }
    }
    // reflexo diagonal no vidro e puxador vertical
    g.save(); g.beginPath(); g.rect(ix, iy, iw, ih); g.clip();
    const rg = g.createLinearGradient(ix, iy + ih, ix + iw, iy); rg.addColorStop(0.35, 'rgba(255,255,255,0)'); rg.addColorStop(0.45, 'rgba(255,255,255,0.35)'); rg.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(ix, iy, iw, ih); g.restore();
    g.fillStyle = '#2a2d33'; g.fillRect(x + w - 12, iy + ih * 0.25, 6, ih * 0.5);
    // grade de ventilação embaixo
    g.fillStyle = '#0a0b0d'; g.fillRect(x + 8, y + h - 36, w - 16, 28);
    g.fillStyle = '#23262b'; for (let k = 0; k < 6; k++) g.fillRect(x + 14, y + h - 32 + k * 4, w - 28, 1.5);
  };
  fridgeArt(RG.fridge, true); fridgeArt(RG.fridgeN, false);
  // ---- vidro canelado azul (caneluras verticais), mais claro no meio da altura; o trecho leste é liso (RG.panel) e os
  // galhos e filetes de luz do trecho oeste ficam em RG.branch
  const fluted = (x, y, w, h, fw) => {
    const bg = g.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#0c1a66'); bg.addColorStop(0.3, '#2b58f0'); bg.addColorStop(0.55, '#4a86ff'); bg.addColorStop(0.85, '#2346d8'); bg.addColorStop(1, '#0b1a70');
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    for (let fx = x; fx < x + w; fx += fw) { // cada canelura: borda escura, miolo claro
      const fg = g.createLinearGradient(fx, 0, fx + fw, 0);
      fg.addColorStop(0, 'rgba(0,6,40,0.55)'); fg.addColorStop(0.45, 'rgba(170,215,255,0.22)'); fg.addColorStop(0.6, 'rgba(210,235,255,0.3)'); fg.addColorStop(1, 'rgba(0,6,40,0.5)');
      g.fillStyle = fg; g.fillRect(fx, y, fw, h);
    }
  };
  {
    const [x, y, x1, y1] = RG.panel, w = x1 - x, h = y1 - y;
    // trecho leste (casa real v3_44/v3_46): canelado fosco limpo, sem os desenhos, um pouco mais claro que o oeste
    fluted(x, y, w, h, 12);
    g.fillStyle = 'rgba(205,228,255,0.07)'; g.fillRect(x, y, w, h);
    g.fillStyle = '#050816'; g.fillRect(x, y, 2, h); g.fillRect(x + w - 2, y, 2, h); // juntas finas (a moldura é branca)
  }
  // ---- tela "VODKA & RED BULL" (como nas paredes do camarote/mezanino)
  {
    const [x, y, x1, y1] = RG.poster, w = x1 - x, h = y1 - y;
    const bg = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    bg.addColorStop(0, '#d23cff'); bg.addColorStop(0.45, '#7a2fe0'); bg.addColorStop(0.75, '#ff5aa0'); bg.addColorStop(1, '#ff8a3a');
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    const glow = g.createRadialGradient(x + w * 0.6, y + h * 0.6, 5, x + w * 0.6, y + h * 0.6, w * 0.7); glow.addColorStop(0, 'rgba(255,200,120,0.55)'); glow.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = glow; g.fillRect(x, y, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = `700 13px ${FONT}`; g.fillText('DRINK DA CASA', x + w / 2, y + 24);
    g.fillStyle = '#ffe23c'; g.font = `900 38px ${FONT}`; g.fillText('VODKA &', x + w / 2, y + 66); g.fillText('RED BULL', x + w / 2, y + 106);
    // lata (azul e prata em losangos, sol vermelho) e um copo com o drink
    const cx = x + w * 0.42, cy = y + 250, cw = 62, ch = 150;
    g.fillStyle = '#c9ced6'; g.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);
    g.fillStyle = '#1e3a96';
    for (let j = 0; j < 7; j++) for (let i = 0; i < 4; i++) if ((i + j) % 2 === 0) g.fillRect(cx - cw / 2 + i * cw / 4, cy - ch / 2 + 18 + j * 18, cw / 4, 18);
    g.fillStyle = '#9aa1ab'; g.fillRect(cx - cw / 2, cy - ch / 2, cw, 10); g.fillRect(cx - cw / 2, cy + ch / 2 - 8, cw, 8);
    g.fillStyle = '#ffc21a'; g.beginPath(); g.arc(cx, cy - 10, 13, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d4122e'; g.font = `italic 900 15px ${FONT}`; g.fillText('Red Bull', cx, cy + 16);
    const gx = x + w * 0.75, gy = y + 290;
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(gx - 24, gy - 50, 48, 100);
    g.fillStyle = 'rgba(255,170,40,0.9)'; g.fillRect(gx - 21, gy - 20, 42, 67);
    g.fillStyle = 'rgba(255,255,255,0.7)'; for (let k = 0; k < 4; k++) g.fillRect(gx - 16 + (k % 2) * 16, gy - 12 + k * 13, 13, 11);
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = `700 12px ${FONT}`; g.fillText('BEBA COM MODERAÇÃO · 18+', x + w / 2, y + h - 22);
  }
  // ---- neon "Red Bull" (vídeos v1_14, v3_24): sol em disco CHEIO amarelo-alaranjado, aceso por inteiro, logo acima do
  // texto em tubo vermelho; fundo transparente
  {
    const [x, y, x1, y1] = RG.neon, w = x1 - x, h = y1 - y;
    g.clearRect(x - 12, y - 12, w + 24, h + 24);
    const tube = (col, core, width, draw) => {
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
      g.shadowColor = col; g.shadowBlur = 18; g.strokeStyle = col; g.lineWidth = width; draw(); g.restore();
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = core; g.lineWidth = width * 0.4; draw(); g.restore();
    };
    g.font = `italic 900 150px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 150; while (g.measureText('Red Bull').width > w - 50 && fs > 60) { fs -= 4; g.font = `italic 900 ${fs}px ${FONT}`; }
    const asc = g.measureText('Red Bull').actualBoundingBoxAscent || fs * 0.43;
    // texto embaixo; o sol (raio 54 px) fica 18 px acima do topo das letras, no meio
    const cx = x + w / 2, ty = y + h - 74, sr = 54, sy = ty - asc - 8 - 18 - sr;
    g.save(); g.shadowColor = '#ff9a12'; g.shadowBlur = 26;
    const sg = g.createRadialGradient(cx - 8, sy - 10, 4, cx, sy, sr);
    sg.addColorStop(0, '#fff4c2'); sg.addColorStop(0.45, '#ffd23a'); sg.addColorStop(0.85, '#ffab1c'); sg.addColorStop(1, '#ff8a0a');
    g.fillStyle = sg; g.beginPath(); g.arc(cx, sy, sr, 0, Math.PI * 2); g.fill(); g.restore();
    tube('#ff9a12', '#ffd36a', 7, () => { g.beginPath(); g.arc(cx, sy, sr - 2, 0, Math.PI * 2); g.stroke(); }); // borda do disco em tubo
    tube('#ff1f35', '#ffc8cc', 16, () => g.strokeText('Red Bull', cx, ty));
  }
  // ---- porta de armário de inox: escovado na horizontal, junta escura em volta e puxador
  {
    const [x, y, x1, y1] = RG.inox, w = x1 - x, h = y1 - y;
    const bg = g.createLinearGradient(x, y, x + w, y + h); bg.addColorStop(0, '#b9c0c8'); bg.addColorStop(0.5, '#8e959d'); bg.addColorStop(1, '#a7aeb6');
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    for (let k = 0; k < 220; k++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '20,24,28'},${0.05 + rnd() * 0.08})`; g.fillRect(x, y + rnd() * h, w, 1); }
    g.strokeStyle = '#30353b'; g.lineWidth = 8; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
    g.fillStyle = '#5c636b'; g.fillRect(x + 40, y + 34, w - 80, 10); g.fillStyle = '#e3e8ee'; g.fillRect(x + 40, y + 34, w - 80, 3);
  }
  // ---- trecho oeste do vidro do bar do mezanino (casa real v3_44/v3_46; a maquete tem o mesmo desenho): fundo azul mais
  // fechado e, em cada painel, um galho grande de luz azul-clara (tronco que se abre em "V" para cima) e um ou dois
  // filetes soltos em diagonal. Desenhado deitado; vem depois do neon, que pode vazar brilho para cima da região dele
  {
    const [x, y, x1, y1] = RG.branch, H = x1 - x, W = y1 - y, r2 = rng(23);
    g.save(); g.beginPath(); g.rect(x, y, H, W); g.clip();
    g.translate(x, y1); g.rotate(-Math.PI / 2); // daqui em diante (u, v) do painel: u da esquerda para a direita, v de cima para baixo
    fluted(0, 0, W, H, 9);
    g.fillStyle = 'rgba(2,14,46,0.5)'; g.fillRect(0, 0, W, H);
    const stroke = (pts, lw, a) => {
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = '#7cc4ff'; g.shadowBlur = 12;
      g.strokeStyle = `rgba(150,205,255,${a})`; g.lineWidth = lw; g.beginPath();
      for (const seg of pts) { g.moveTo(seg[0][0], seg[0][1]); for (const q of seg.slice(1)) g.lineTo(q[0], q[1]); }
      g.stroke(); g.shadowBlur = 0; g.strokeStyle = `rgba(225,243,255,${a})`; g.lineWidth = lw * 0.4; g.stroke(); g.restore();
    };
    const u0 = W * (0.42 + r2() * 0.16), vS = H * (0.5 + r2() * 0.1); // pé do tronco e ponto onde ele se abre
    stroke([[[u0, H - 3], [u0 + W * 0.03, H * 0.75], [u0, vS]], [[u0, vS], [W * 0.1, H * 0.12], [W * 0.06, 4]], [[u0, vS], [W * 0.86, H * 0.16], [W * 0.92, 4]],
      [[u0 + (W * 0.86 - u0) * 0.45, vS - (vS - H * 0.16) * 0.45], [W * 0.66, H * 0.06]]], 6.5, 0.9);
    stroke([[[W * 0.2, H * 0.66], [W * 0.34, H * 0.56]], [[W * 0.62, H * 0.86], [W * 0.8, H * 0.74]]], 2.2, 0.55); // filetes soltos
    g.fillStyle = '#050816'; g.fillRect(0, 0, 2, H); g.fillRect(W - 2, 0, 2, H); // juntas
    g.restore();
  }
  g.fillStyle = '#fff'; g.fillRect(RG.white[0], RG.white[1], RG.white[2] - RG.white[0], RG.white[3] - RG.white[1]);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// ------------------------------------------------------------------ geometria
// quadrilátero com cor por vértice; a ordem é corrigida para a face olhar para n (materiais de um lado só)
function quad4(geo, a, b, c, d, cols, n, uv) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  let P = [a, b, c, d], C = Array.isArray(cols[0]) ? cols : [cols, cols, cols, cols], T = uv || [WUV, WUV, WUV, WUV];
  if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) { P = [a, d, c, b]; C = [C[0], C[3], C[2], C[1]]; T = [T[0], T[3], T[2], T[1]]; }
  for (const i of [0, 1, 2, 0, 2, 3]) geo._v(P[i][0], P[i][1], P[i][2], n[0], n[1], n[2], T[i][0], T[i][1], C[i]);
}
// caixa no referencial do balcão: t ao longo, f para o público, y para cima. col: { top, front: [baixo, cima], back, end, bottom }
function lbox(geo, F, t0, t1, f0, f1, y0, y1, col) {
  const { P, T, N } = F, Y = [0, 1, 0], neg = (v) => [-v[0], -v[1], -v[2]];
  const fr = Array.isArray(col.front && col.front[0]) ? col.front : [col.front, col.front];
  if (col.top) quad4(geo, P(t0, f0, y1), P(t1, f0, y1), P(t1, f1, y1), P(t0, f1, y1), col.top, Y);
  if (col.bottom) quad4(geo, P(t0, f0, y0), P(t1, f0, y0), P(t1, f1, y0), P(t0, f1, y0), col.bottom, neg(Y));
  if (col.front) quad4(geo, P(t0, f1, y0), P(t1, f1, y0), P(t1, f1, y1), P(t0, f1, y1), [fr[0], fr[0], fr[1], fr[1]], N);
  if (col.back) quad4(geo, P(t0, f0, y0), P(t1, f0, y0), P(t1, f0, y1), P(t0, f0, y1), col.back, neg(N));
  if (col.end) { quad4(geo, P(t0, f0, y0), P(t0, f1, y0), P(t0, f1, y1), P(t0, f0, y1), col.end, neg(T)); quad4(geo, P(t1, f0, y0), P(t1, f1, y0), P(t1, f1, y1), P(t1, f0, y1), col.end, T); }
}
const frameOf = (cx, cz, tx, tz, fx, fz, h0) => ({ P: (t, f, y) => [cx + tx * t + fx * f, h0 + y, cz + tz * t + fz * f], T: [tx, 0, tz], N: [fx, 0, fz], cx, cz, tx, tz, fx, fz, h0 });

// caixa/cilindro sem textura na malha do atlas, sombreado à mão (topo claro, lados médios, base escura)
function solid(B, m, col, geom = BOX, shade = true) {
  const nm = new THREE.Matrix3().getNormalMatrix(m), pos = geom.attributes.position, nor = geom.attributes.normal, idx = geom.index;
  const a = new V3(), n = new V3();
  for (let k = 0; k < idx.count; k++) {
    const j = idx.getX(k); a.fromBufferAttribute(pos, j).applyMatrix4(m); n.fromBufferAttribute(nor, j).applyMatrix3(nm).normalize();
    const f = shade ? 0.62 + 0.38 * Math.max(0, n.y) + 0.1 * n.x - 0.3 * Math.max(0, -n.y) : 1;
    B._v(a.x, a.y, a.z, n.x, n.y, n.z, WUV[0], WUV[1], [col[0] * f, col[1] * f, col[2] * f]);
  }
}
// face texturizada vertical: centro c, normal n (horizontal), largura w, altura h
function face(B, c, n, w, h, col, uv) {
  const r = [n[2], 0, -n[0]], hw = w / 2, hh = h / 2; // direita de quem olha a face
  const P = (s, v) => [c[0] + r[0] * s * hw, c[1] + v * hh, c[2] + r[2] * s * hw];
  quad4(B, P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), col, n, uv);
}

// portas de armário de inox lado a lado (módulos de ~0,6 m) no plano f do referencial F, olhando para fs·N
function doors(B, F, t0, t1, f, fs, y0, y1, uv) {
  const n = Math.max(1, Math.round((t1 - t0) / 0.6)), w = (t1 - t0) / n, N = [F.N[0] * fs, 0, F.N[2] * fs];
  for (let i = 0; i < n; i++) quad4(B, F.P(t0 + w * i, f, y0), F.P(t0 + w * (i + 1), f, y0), F.P(t0 + w * (i + 1), f, y1), F.P(t0 + w * i, f, y1), INOX, N, uv);
}
// bancada/armário de inox (sem textura no tampo e nas pontas; portas na face fs)
function inoxBox(B, F, t0, t1, f0, f1, y1, faces, uv) {
  B.ex = [2.0, 0.2];
  lbox(B, F, t0, t1, f0, f1, 0, y1, { top: mul(INOX, 0.62), end: mul(INOX, 0.4) });
  for (const fs of faces) doors(B, F, t0, t1, fs > 0 ? f1 : f0, fs, 0.04, y1 - 0.03, uv);
}

// ------------------------------------------------------------------ balcão branco (bar central e mezanino)
// Tampo e frente brancos e lisos (à noite tingidos pela luz da cena, como nos vídeos); rodapé recuado aceso pela fita de
// LED âmbar logo abaixo do corpo. C: malha dos balcões; W: banho de luz âmbar no piso, à frente do rodapé (aditivo).
function whiteCounter(C, W, F, len, tExt = 0.02) {
  const L = len / 2, k = (s) => mul(WHITE, s);
  // tampo: ganho de dia 3,45 (o branco de dia continua o de antes); aExtra.y = quanto toma a cor da cena à noite
  C.ex = [3.45, 0.55];
  lbox(C, F, -L - tExt, L + tExt, -0.34, 0.36, 1.05, 1.11, { top: k(1.3), front: k(1.12) }); // tampo
  C.ex = [3.45, 0.35];
  lbox(C, F, -L - tExt, L + tExt, -0.34, 0.36, 1.05, 1.11, { back: k(0.75), end: k(1.0), bottom: k(0.4) });
  // corpo: frente em degradê (escura embaixo, clara sob o tampo) para não ficar chapada
  C.ex = [3.45, 0.55];
  lbox(C, F, -L, L, -0.30, 0.30, 0.13, 1.05, { front: [k(0.3), k(1.1)] });
  C.ex = [3.45, 0.3];
  lbox(C, F, -L, L, -0.30, 0.30, 0.13, 1.05, { back: k(0.48), end: k(0.7) });
  // rodapé recuado: a fita âmbar no alto dele joga luz para baixo — a face fica âmbar, forte em cima e mais fraca no pé
  C.ex = [0.5, 0];
  lbox(C, F, -L + 0.08, L - 0.08, -0.25, 0.2, 0, 0.13, { front: [mul(AMBER, 0.5), mul(AMBER, 1.45)] });
  C.ex = [25, 0];
  lbox(C, F, -L + 0.08, L - 0.08, -0.25, 0.2, 0, 0.13, { end: PLINTH });
  // a fita (3 cm) e o brilho dela na face de baixo do corpo
  C.ex = [0.6, 0];
  quad4(C, F.P(-L + 0.1, 0.205, 0.092), F.P(L - 0.1, 0.205, 0.092), F.P(L - 0.1, 0.205, 0.124), F.P(-L + 0.1, 0.205, 0.124), mul(AMBER, 3.4), F.N);
  quad4(C, F.P(-L + 0.05, 0.2, 0.128), F.P(L - 0.05, 0.2, 0.128), F.P(L - 0.05, 0.3, 0.128), F.P(-L + 0.05, 0.3, 0.128), mul(AMBER, 2.0), [0, -1, 0]);
  // banho no piso: faixa forte e estreita junto ao rodapé (some em ~0,5 m) e um resto fraco até ~1,2 m; some nas pontas
  W.ex = [0.15, 0];
  const Z = [0, 0, 0], y = 0.008, f0 = 0.2, e = L + 0.15, m = L - 0.45, up = [0, 1, 0];
  for (const [A, f1, yy] of [[mul(AMBER, 0.9), 0.7, y], [mul(AMBER, 0.16), 1.25, y + 0.002]]) {
    quad4(W, F.P(-m, f0, yy), F.P(m, f0, yy), F.P(m, f1, yy), F.P(-m, f1, yy), [A, A, Z, Z], up);
    quad4(W, F.P(-e, f0, yy), F.P(-m, f0, yy), F.P(-m, f1, yy), F.P(-e, f1, yy), [Z, A, Z, Z], up);
    quad4(W, F.P(m, f0, yy), F.P(e, f0, yy), F.P(e, f1, yy), F.P(m, f1, yy), [A, Z, Z, Z], up);
  }
}

// material dos bares: MeshBasic + atlas, com o remendo de dia/cor da cena/mapa (ver cabeçalho)
function barMaterial(atlas, UB, key, extra = {}) {
  const m = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, ...extra });
  m.onBeforeCompile = (s) => {
    s.uniforms.uDay = UB.uDay; s.uniforms.uSA = UB.uSA; s.uniforms.uMap = UB.uMap;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aExtra; varying vec2 vBx;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBx = aExtra;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay; uniform vec3 uSA; uniform float uMap; varying vec2 vBx;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float mapK = smoothstep(0.3, 0.9, uMap);
          vec3 pc = uSA / max(max(uSA.r, max(uSA.g, uSA.b)), 1e-3);                       // cor da luz da cena, normalizada
          diffuseColor.rgb *= mix(vec3(1.0), pc * 2.0, vBx.y * (1.0 - uDay) * (1.0 - mapK)); // à noite o branco toma a cor da cena
          diffuseColor.rgb *= mix(1.0, vBx.x, uDay);                                     // modo dia: luz de serviço acesa
          diffuseColor.rgb *= 1.0 - 0.45 * mapK;                                         // mapa: balcão neutro e mais escuro que as categorias
        }`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// ------------------------------------------------------------------ montagem
// ctx: { G (arch.G), LH, niches, inside, anchors, CEIL, REFLECT_LAYER }
export function buildBares(venue, ctx) {
  const { G, LH, niches, inside, anchors, CEIL } = ctx;
  const B = new Geo(true), C = new Geo(true), W = new Geo(true); // B: some no mapa; C: balcões; W: banho de luz (aditivo)
  B.ex = [1, 0]; C.ex = [1, 0]; W.ex = [1, 0];
  const rnd = rng(91);
  const UVF = uvR(RG.fridge), UVFN = uvR(RG.fridgeN), UVP = uvR(RG.panel), UVP2 = uvR(RG.panel, 2, true), UVB = uvRot(RG.branch), UVB2 = uvRot(RG.branch, 2, true), UVS = uvR(RG.poster), UVN = uvR(RG.neon, 0), UVI = uvR(RG.inox, 3);
  const CUPC = [0.46, 0.54, 0.6];

  // pilhas de copos ao longo de um trecho (referencial do balcão), na altura y
  const cups = (F, t0, t1, f, y, n, hk = 1) => {
    for (let i = 0; i < n; i++) {
      const t = t0 + ((t1 - t0) * (i + 0.5)) / n + (rnd() - 0.5) * 0.03, ff = f + (rnd() - 0.5) * 0.08, hh = (0.2 + rnd() * 0.24) * hk, p = F.P(t, ff, y + hh / 2);
      const blue = rnd() < 0.18, c = blue ? [0.06, 0.2, 0.75] : mul(CUPC, 0.85 + rnd() * 0.3);
      B.ex = blue ? [1.2, 0] : [1.7, 0.15];
      solid(B, mat4(p[0], p[1], p[2], 0.04, hh, 0.04), c, CUP);
    }
  };
  // garrafinhas de água azuis em fileiras (bandeja), centro c no referencial do balcão
  const water = (F, t, f, y, rows, cols) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = F.P(t + (c - (cols - 1) / 2) * 0.085, f + (r - (rows - 1) / 2) * 0.085, y + 0.11);
      B.ex = [1, 0];
      solid(B, mat4(p[0], p[1], p[2], 0.032, 0.22, 0.032), [0.06, 0.32, 1.25], BOT, false);
    }
  };
  // maquininha / monitor do caixa no tampo (tela voltada para dentro)
  const pos = (F, t, y = 1.11) => {
    const p = F.P(t, -0.12, y + 0.17), ry = Math.atan2(-F.fx, -F.fz);
    B.ex = [6, 0]; solid(B, mat4(p[0], p[1], p[2], 0.34, 0.25, 0.05, ry), [0.02, 0.02, 0.025]);
    const b = F.P(t, -0.1, y + 0.04); solid(B, mat4(b[0], b[1], b[2], 0.06, 0.08, 0.06), [0.02, 0.02, 0.025]);
    const s = F.P(t, -0.15, y + 0.17); B.ex = [1, 0]; face(B, s, [-F.fx, 0, -F.fz], 0.29, 0.2, [0.12, 0.3, 0.75]);
  };
  // geladeira de porta de vidro (piso local h0), frente para n; ry gira a caixa
  // porta abaixo do limiar do bloom (0,82), levemente fria: geladeira acesa, não caixa de luz branca
  const fridge = (x, z, n, h0, brand = false) => {
    const ry = Math.atan2(n[0], n[2]);
    B.ex = [5, 0]; solid(B, mat4(x, h0 + 0.99, z, 0.64, 1.98, 0.62, ry), [0.03, 0.032, 0.036]);
    B.ex = [1.5, 0]; face(B, [x + n[0] * 0.313, h0 + 0.99, z + n[2] * 0.313], n, 0.6, 1.9, [0.73, 0.77, 0.82], brand ? UVF : UVFN);
  };

  for (const b of venue.bars) {
    const h0 = LH[b.level];
    if (b.island) {
      // ---------------- bar central: anel de balcão branco com vão no meio + pórtico preto
      const hw = b.w / 2, hd = b.d / 2, inw = 0.45;
      // lados compridos vão até a frente dos curtos (canto alinhado); os curtos encaixam entre eles. Bancada de inox por
      // dentro, de canto a canto (as dos lados compridos param na face de dentro dos curtos)
      const longLen = b.d - 2 * inw + 0.6, shortLen = b.w - 2 * inw - 0.6;
      const sides = [
        [frameOf(b.x - hw + inw, b.z, 0, 1, -1, 0, h0), longLen, 0.6, 0.02],
        [frameOf(b.x + hw - inw, b.z, 0, 1, 1, 0, h0), longLen, 0.6, 0.02],
        [frameOf(b.x, b.z - hd + inw, 1, 0, 0, -1, h0), shortLen, 0.4, -0.04],
        [frameOf(b.x, b.z + hd - inw, 1, 0, 0, 1, h0), shortLen, 0.4, -0.04],
      ];
      for (const [F, len, trim, tExt] of sides) {
        whiteCounter(C, W, F, len, tExt);
        inoxBox(B, F, -len / 2 + trim, len / 2 - trim, -0.62, -0.3, 0.86, [-1], UVI);
        const L = len / 2 - trim - 0.1;
        // pilhas de copos na bancada de inox (em grupos, como no vídeo) e água em bandejas
        for (let t = -L; t < L - 0.5; t += 2.1) cups(F, t, Math.min(L, t + 0.9 + rnd() * 0.5), -0.46, 0.86, 6 + Math.floor(rnd() * 4));
        if (len > 8) for (const t of [-0.32, 0.06, 0.38]) pos(F, t * len);
        else pos(F, 0.2 * len);
      }
      // miolo: geladeiras costas com costas (3 módulos de 2 portas por lado), bancadas de inox entre elas
      const mods = [-4.6, 0, 4.6].map((dz) => b.z + dz), FD = 0.31 + 0.01;
      // a marca só em 2 portas (uma de cada lado, em módulos diferentes); as outras com o cabeçote liso
      mods.forEach((zc, mi) => { for (const sx of [-1, 1]) for (const dz of [-0.33, 0.33]) fridge(b.x + sx * FD, zc + dz, [sx, 0, 0], h0, dz > 0 && mi === (sx < 0 ? 1 : 0)); });
      for (let i = 0; i < mods.length - 1; i++) {
        const z0 = mods[i] + 0.68, z1 = mods[i + 1] - 0.68, zc = (z0 + z1) / 2, L = z1 - z0;
        const F = frameOf(b.x, zc, 0, 1, 1, 0, h0);
        inoxBox(B, F, -L / 2, L / 2, -0.6, 0.6, 0.92, [-1, 1], UVI);
        water(F, -L * 0.3, 0.3, 0.92, 2, 6); water(F, L * 0.25, -0.3, 0.92, 2, 7);
        cups(F, -L * 0.45, -L * 0.05, -0.3, 0.92, 6); cups(F, L * 0.05, L * 0.42, 0.3, 0.92, 5);
      }
      // pórtico preto (sem moldura dourada nem pendentes). Com o pé-direito de 6,4 m ele fica logo abaixo do telão de
      // 4 faces (palco.js, base a 3,25 m); as TVs formam um anel logo abaixo do telão, dentro da planta dele (publico.js)
      const yc = h0 + 3.1, fr = [[b.x - (b.w - 0.9) / 2, b.z - (b.d - 0.9) / 2], [b.x + (b.w - 0.9) / 2, b.z - (b.d - 0.9) / 2], [b.x + (b.w - 0.9) / 2, b.z + (b.d - 0.9) / 2], [b.x - (b.w - 0.9) / 2, b.z + (b.d - 0.9) / 2]];
      for (let i = 0; i < 4; i++) {
        const p = fr[i], q = fr[(i + 1) % 4];
        beamBetween(G.metal, [p[0], yc, p[1]], [q[0], yc, q[1]], 0.16, C_BLACKM);
        beamBetween(G.metal, [p[0], yc, p[1]], [p[0], CEIL, p[1]], 0.03, C_BLACKM);
      }
      anchors[b.id] = new V3(b.x, h0 + 3.0, b.z);
      anchors[b.id + ':info'] = { island: true, x: b.x, z: b.z, w: b.w, d: b.d, h: h0, portico: yc };
      continue;
    }
    // ---------------- bar de parede: descobre de que lado está o fundo (fora do contorno)
    const alongX = b.w >= b.d, len = alongX ? b.w : b.d, dep = alongX ? b.d : b.w;
    const tx = alongX ? 1 : 0, tz = alongX ? 0 : 1;
    let bn = [-tz, tx]; // candidato a normal do fundo
    const niche = niches.find((n) => n.ref === b);
    if (niche) bn = niche.n; else if (inside(b.x + bn[0] * (dep / 2 + 0.6), b.z + bn[1] * (dep / 2 + 0.6))) bn = [-bn[0], -bn[1]];
    const fx = -bn[0], fz = -bn[1];
    const bcx = b.x + bn[0] * (dep / 2 - 0.07), bcz = b.z + bn[1] * (dep / 2 - 0.07);
    const a = [bcx - tx * (len / 2 - 0.2), bcz - tz * (len / 2 - 0.2)], c = [bcx + tx * (len / 2 - 0.2), bcz + tz * (len / 2 - 0.2)];
    const left = (-tz * fx + tx * fz) > 0;
    const fcx = b.x + fx * (dep / 2 - 0.42), fcz = b.z + fz * (dep / 2 - 0.42);
    if (niche) {
      // ---------------- bar ao lado do palco (#BRILHA JK): estante de nichos âmbar, balcão branco-menta, letreiro inclinado
      G.marquee.wall(a, c, h0 + 0.95, h0 + niche.h - 0.08, left, [1, 1, 1], 0, 1, 0, MQ_V);
      G.dark.add(CBOX, mat4(b.x + bn[0] * (dep / 2 - 0.32), h0 + 0.48, b.z + bn[1] * (dep / 2 - 0.32), alongX ? len - 0.3 : 0.5, 0.96, alongX ? 0.5 : len - 0.3), C_DARK);
      mintCounter(G, fcx, fcz, tx, tz, fx, fz, len - 0.5, h0);
      // letreiro de lâmpadas pendurado no teto e inclinado (vídeo): a borda de cima avança para o salão e a face olha para
      // baixo, para quem chega ao balcão; a de baixo fica logo à frente da boca do nicho
      const sl = Math.min(len - 0.6, 7.0), sh = sl * MQ_SIGN_ASPECT, tilt = 0.62; // ~35° fora do prumo
      const yb = niche.h + 0.06, yt = yb + sh * Math.cos(tilt), dWall = niche.a ? (niche.a[0] - fcx) * fx + (niche.a[1] - fcz) * fz : 0.4;
      const db = dWall + 0.08, dt = db + sh * Math.sin(tilt);
      const px = fcx, pz = fcz, r = [fz, 0, -fx]; // direita de quem olha o letreiro do salão
      const Pq = (s, d, y) => [px + r[0] * s * sl / 2 + fx * d, y, pz + r[2] * s * sl / 2 + fz * d];
      const nT = [fx * Math.cos(tilt), -Math.sin(tilt), fz * Math.cos(tilt)];
      quad4(G.marquee, Pq(-1, db, yb), Pq(1, db, yb), Pq(1, dt, yt), Pq(-1, dt, yt), [1, 1, 1], nT, [[0, MQ_V + 0.01], [1, MQ_V + 0.01], [1, 1], [0, 1]]);
      for (const s of [-0.84, -0.28, 0.28, 0.84]) { const p = Pq(s, dt - 0.03, yt - 0.04); beamBetween(G.metal, p, [p[0], CEIL, p[2]], 0.02, C_BLACKM); } // tirantes até o teto
      // forro escuro do nicho com embutidos quentes
      for (let t = -len / 2 + 0.9; t <= len / 2 - 0.8; t += 1.5) G.emis.add(DISC, mat4(b.x + tx * t, niche.h - 0.012, b.z + tz * t, 0.07, 1, 0.07), mul(WARM, 2.6));
    } else {
      // ---------------- bar do mezanino (casa real + maquete do arquiteto). Na frente, de oeste para leste: gabinete branco
      // baixo, trecho de balcão baixo com a maquininha (o caixa) e o balcão branco alto até a ponta leste. No fundo: porta
      // de serviço preta atrás do trecho baixo e, dali até a coluna branca da ponta leste, a parede de vidro azul
      // retroiluminado em moldura branca fina — galhos de luz nos ~40% a oeste, canelado fosco liso nos ~60% a leste — com a
      // bancada de inox na base
      const L = (len - 0.5) / 2, tCab = -L + 0.6, tLow = tCab + 1.1;   // gabinete -L..tCab, trecho baixo tCab..tLow
      const tDoor = (tCab + tLow) / 2 - 0.05, DW = 0.9, DH = 2.1;      // porta de serviço (folha), atrás do trecho baixo
      const tP0 = tDoor + DW / 2 + 0.2, tP1 = L;                       // painel e bancada: da porta à ponta leste
      const Y0 = 0.96, Y1 = 3.35, n = Math.max(2, Math.round((tP1 - tP0) / 1.2)), pw = (tP1 - tP0) / n, nB = Math.round(n * 0.4);
      const nf = [fx, 0, fz], ry = Math.atan2(fx, fz);
      const Fp = frameOf(bcx, bcz, tx, tz, fx, fz, h0);                // f = 0 no plano do painel (a parede fica ~0,11 m atrás)
      anchors[b.id + ':painel'] = { a: Fp.P(tP0 - 0.05, 0, Y1 + 0.05), b: Fp.P(tP1 + 0.05, 0, Y1 + 0.05) }; // topo (halo azul do forro, teto.js)
      const tbox = (Fr, t0, t1, f0, f1, ya, yb, col) => { const p = Fr.P((t0 + t1) / 2, (f0 + f1) / 2, (ya + yb) / 2); solid(B, mat4(p[0], p[1], p[2], t1 - t0, yb - ya, f1 - f0, ry), col); };
      B.ex = [0.85, 0];
      for (let i = 0; i < n; i++) {
        const t = tP0 + pw * (i + 0.5), br = i < nB;
        face(B, Fp.P(t, 0.012, (Y0 + Y1) / 2), nf, pw - 0.02, Y1 - Y0, [1.15, 1.2, 1.35], br ? (i % 2 ? UVB2 : UVB) : (i % 2 ? UVP2 : UVP));
      }
      // moldura branca fina (5 cm): em cima, embaixo (sobre a bancada), na ponta oeste e entre os dois vidros; a ponta
      // leste é a coluna branca, do piso até um pouco acima do painel
      const FR = [0.2, 0.215, 0.24];
      B.ex = [3.1, 0.25];
      tbox(Fp, tP0 - 0.05, tP1 + 0.05, 0, 0.045, Y1, Y1 + 0.05, FR);
      tbox(Fp, tP0, tP1, 0, 0.04, Y0, Y0 + 0.035, FR);
      tbox(Fp, tP0 - 0.05, tP0, 0, 0.045, Y0, Y1, FR);
      tbox(Fp, tP0 + pw * nB - 0.025, tP0 + pw * nB + 0.025, 0, 0.045, Y0, Y1, FR);
      tbox(Fp, tP1, tP1 + 0.05, 0, 0.05, 0, Y1 + 0.22, FR);
      // porta de serviço preta (batente, folha e puxador prateado), rente à parede atrás do trecho baixo
      const da = tDoor - DW / 2, db = tDoor + DW / 2;
      B.ex = [5, 0];
      tbox(Fp, da - 0.05, da, -0.13, -0.08, 0, DH + 0.05, [0.006, 0.006, 0.007]);
      tbox(Fp, db, db + 0.05, -0.13, -0.08, 0, DH + 0.05, [0.006, 0.006, 0.007]);
      tbox(Fp, da, db, -0.13, -0.08, DH, DH + 0.05, [0.006, 0.006, 0.007]);
      tbox(Fp, da + 0.004, db - 0.004, -0.13, -0.092, 0.005, DH - 0.004, [0.016, 0.016, 0.018]);
      B.ex = [1.7, 0];
      tbox(Fp, da + 0.07, da + 0.1, -0.092, -0.082, 0.92, 1.1, [0.3, 0.31, 0.33]);     // espelho
      tbox(Fp, da + 0.075, da + 0.2, -0.082, -0.062, 1.0, 1.022, [0.42, 0.44, 0.47]);  // alavanca (encostada no espelho)
      // bancada de inox no fundo (em vez da estante de garrafas) com copos e duas máquinas
      const Fb = frameOf(b.x + bn[0] * (dep / 2 - 0.32), b.z + bn[1] * (dep / 2 - 0.32), tx, tz, fx, fz, h0);
      inoxBox(B, Fb, tP0, tP1, -0.25, 0.25, 0.96, [1], UVI);
      const mach = [-0.28 * len, 0.22 * len];
      B.ex = [2.2, 0.1];
      for (const t of mach) tbox(Fb, t - 0.275, t + 0.275, -0.19, 0.23, 0.96, 1.56, [0.3, 0.31, 0.33]);
      for (let t = tP0 + 0.25; t < tP1 - 1.0; t += 1.9) { // copos em grupos, fora das máquinas
        for (const c of mach) if (t < c + 0.33 && t + 0.8 > c - 0.33) t = c + 0.33;
        if (t < tP1 - 1.0) cups(Fb, t, t + 0.8, 0, 0.96, 6);
      }
      // balcão branco alto (sem bancada interna: o corredor do bartender é estreito) com copos e caixas no tampo
      const F = frameOf(fcx, fcz, tx, tz, fx, fz, h0), tc = (tLow + L) / 2;
      whiteCounter(C, W, frameOf(fcx + tx * tc, fcz + tz * tc, tx, tz, fx, fz, h0), L - tLow);
      for (const t of [tLow + 0.45, -0.1 * len, 0.2 * len]) cups(F, t, t + 0.7, -0.22, 1.11, 6, 0.65);
      for (const t of [-0.25, 0.32]) pos(F, t * len);
      // ponto de serviço na ponta oeste: trecho baixo (tampo a 0,76 m sobre um pé, junto ao gabinete) e gabinete de 0,68 m
      const k = (s) => mul(WHITE, s);
      C.ex = [3.45, 0.55];
      lbox(C, F, tCab, tLow, -0.32, 0.36, 0.72, 0.76, { top: k(1.3), front: k(1.12) });
      lbox(C, F, tCab, tCab + 0.04, -0.26, 0.3, 0, 0.72, { front: [k(0.3), k(1.0)] });
      lbox(C, F, -L, tCab - 0.01, -0.28, 0.28, 0, 0.68, { top: k(1.25), front: [k(0.3), k(1.05)] });
      C.ex = [3.45, 0.3];
      lbox(C, F, tCab, tLow, -0.32, 0.36, 0.72, 0.76, { back: k(0.75), end: k(1.0), bottom: k(0.4) });
      lbox(C, F, tCab, tCab + 0.04, -0.26, 0.3, 0, 0.72, { back: k(0.48), end: k(0.7) });
      lbox(C, F, -L, tCab - 0.01, -0.28, 0.28, 0, 0.68, { back: k(0.48), end: k(0.75) });
      const tm = (-L + tCab - 0.01) / 2; // junta das duas portas do gabinete
      quad4(C, F.P(tm - 0.004, 0.282, 0.03), F.P(tm + 0.004, 0.282, 0.03), F.P(tm + 0.004, 0.282, 0.65), F.P(tm - 0.004, 0.282, 0.65), k(0.15), F.N);
      // a maquininha: monitor do caixa virado para dentro e a máquina de cartão do lado do cliente
      pos(F, tCab + 0.6, 0.76);
      B.ex = [6, 0]; tbox(F, tCab + 0.2, tCab + 0.28, 0.06, 0.22, 0.76, 0.8, [0.02, 0.02, 0.025]);
    }
    anchors[b.id] = new V3(b.x + fx * 0.3, h0 + 2.75, b.z + fz * 0.3);
    anchors[b.id + ':info'] = { island: false, x: b.x, z: b.z, w: b.w, d: b.d, h: h0, f: [fx, fz], t: [tx, tz], len, sign: !!niche };
  }

  // ------------------------------------------------------------------ patrocínio de parede (marcas liberadas pelo cliente)
  // [x, z na face da parede, normal para dentro (nx, nz), piso local]
  B.ex = [0.9, 0];
  const neon = (x, z, nx, nz, h0, y, w) => face(B, [x + nx * 0.04, h0 + y, z + nz * 0.04], [nx, 0, nz], w, w * ((RG.neon[3] - RG.neon[1]) / (RG.neon[2] - RG.neon[0])), [2.3, 2.3, 2.3], UVN);
  neon(5.2, -21.95, 0, 1, LH.mezanino, Math.min(3.62, CEIL - LH.mezanino - 0.57), 1.35); // mezanino: parede do fundo, ao lado do bar (acima do volume do fumódromo, abaixo do forro)
  neon(25.7, -8.4, 0, 1, LH.pista, 3.55, 1.6);        // pista leste: parede norte, de frente para o bar central
  // pares de telas verticais "VODKA & RED BULL" (moldura preta fina), no alto da parede como no vídeo v3_31: base a
  // ~2 m do piso local; yMax = teto do que está atrás (a tela e a moldura param abaixo dele)
  const posters = (x, z, nx, nz, h0, yMax = Infinity) => {
    const r = [nz, -nx], ry = Math.atan2(nx, nz), w = 0.6, h = 1.05, y = Math.min(h0 + 2.0, yMax - h - 0.025) + h / 2;
    for (const s of [-1, 1]) {
      const px = x + r[0] * s * 0.36, pz = z + r[1] * s * 0.36;
      B.ex = [8, 0]; solid(B, mat4(px + nx * 0.025, y, pz + nz * 0.025, w + 0.05, h + 0.05, 0.05, ry), [0.015, 0.015, 0.018]);
      B.ex = [1, 0]; face(B, [px + nx * 0.052, y, pz + nz * 0.052], [nx, 0, nz], w, h, [1.15, 1.15, 1.15], UVS);
    }
  };
  posters(10.75, -21.445, 0, 1, LH.mezanino, LH.mezanino + 2.86); // mezanino: frente do volume do fumódromo (3 m, fita quente no alto), perto das mesas 44–47
  { const a = [-16.3, -19.8], b = [-13.65, -21.1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    posters((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -uz, ux, LH.mezanino); } // mezanino: parede curva, sobre a mesa 42
  // (a parede do fundo do camarote 10 é da placa SPATEN, que ocupa a parede inteira do lounge)

  // ------------------------------------------------------------------ malhas
  const UB = { uDay: { value: 0 }, uSA: { value: new THREE.Color(1, 1, 1) }, uMap: { value: 0 } };
  const atlas = makeAtlas();
  const mat = barMaterial(atlas, UB, 'bares', { alphaTest: 0.3 });
  const matW = barMaterial(null, UB, 'bares-banho', { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const mk = (geo, material, reflect, order = 0) => {
    const m = new THREE.Mesh(geo.build(), material); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order;
    if (reflect && ctx.REFLECT_LAYER) m.layers.enable(ctx.REFLECT_LAYER);
    return m;
  };
  const counters = mk(C, mat, true), deco = mk(B, mat, true), wash = mk(W, matW, false, 3);
  return {
    counters, deco, wash,
    attach(group) { group.add(counters, deco, wash); },
    // liga os uniformes compartilhados (dia, cor da cena e mapa); chamado antes do primeiro quadro
    bind(U) { if (!U) return; UB.uDay = U.day || UB.uDay; UB.uSA = U.sceneA || UB.uSA; UB.uMap = U.mapMix || UB.uMap; mat.needsUpdate = true; matW.needsUpdate = true; },
    // a cada vista (publico.apply): os balcões ficam sempre; o resto some no modo mapa / corte, como as vitrines sumiam
    apply(map) { deco.visible = wash.visible = !map; },
  };
}

// Balcão do bar ao lado do palco (foto do cliente): branco liso banhado de ciano frio, rodapé recuado escuro com fita
// ciano, sem banquetas, com pilhas de copos transparentes e azuis no tampo.
function mintCounter(G, cx, cz, tx, tz, fx, fz, len, h0) {
  const ry = Math.atan2(-tz, tx), CYAN = rgb(0x35d6ee), H = 1.16;
  const a = [cx - tx * (len / 2 - 0.05) + fx * 0.318, cz - tz * (len / 2 - 0.05) + fz * 0.318], b = [cx + tx * (len / 2 - 0.05) + fx * 0.318, cz + tz * (len / 2 - 0.05) + fz * 0.318];
  const left = (-tz * fx + tx * fz) > 0; // wall(left=true) olha para a esquerda de a→b = (−tz, tx)
  G.dark.add(CBOX, mat4(cx, h0 + H / 2, cz, len, H, 0.62, ry), rgb(0x8d9a9e));
  G.gloss.add(CBOX, mat4(cx + fx * 0.04, h0 + H + 0.035, cz + fz * 0.04, len + 0.08, 0.07, 0.8, ry), rgb(0xc9d2d4));
  G.emis.wall(a, b, h0 + 0.14, h0 + H - 0.02, left, [0.13, 0.42, 0.48]);
  G.emis.wall([a[0] + fx * 0.006, a[1] + fz * 0.006], [b[0] + fx * 0.006, b[1] + fz * 0.006], h0 + H - 0.05, h0 + H - 0.02, left, mul(CYAN, 1.5));
  G.dark.wall(a, b, h0, h0 + 0.14, left, rgb(0x050607));
  G.emis.wall([a[0] + fx * 0.004, a[1] + fz * 0.004], [b[0] + fx * 0.004, b[1] + fz * 0.004], h0 + 0.1, h0 + 0.14, left, mul(CYAN, 2.2));
  const rnd = rng(77), yT = h0 + H + 0.07;
  for (const [t0, n, blue] of [[-0.44, 9, false], [-0.31, 6, true], [-0.12, 5, false], [0.06, 7, false], [0.2, 5, true], [0.4, 4, false]]) {
    for (let k = 0; k < n; k++) {
      const t = t0 * len + (k % 5) * 0.095, d = -0.14 + Math.floor(k / 5) * 0.11 + (rnd() - 0.5) * 0.02, hh = 0.12 + rnd() * 0.2;
      G.gloss.add(CYL, mat4(cx + tx * t + fx * d, yT + hh / 2, cz + tz * t + fz * d, 0.036, hh, 0.036), blue ? [0.03, 0.2, 0.75] : [0.62, 0.7, 0.74]);
    }
  }
}
