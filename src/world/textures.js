// Texturas 100% procedurais (canvas 2D) e o mapa de ambiente (PMREM de uma cena emissiva pequena).
import * as THREE from 'three';
import { rng, pointInPoly, rectPoly } from './util.js';
import { drawLogo, LOGOS } from '../brand/logo.js';

const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, { srgb = true, repeat = false, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

// Região do mundo coberta pelo mapa de luz do piso (metros, com folga além das paredes).
export const LM = { x0: -38, z0: -26, x1: 36, z1: 27 };
export const lmUV = (x, z) => [(x - LM.x0) / (LM.x1 - LM.x0), 1 - (z - LM.z0) / (LM.z1 - LM.z0)];

// Brilho suave de uma forma qualquer: desenha só a "sombra" colorida (funciona em todos os navegadores,
// ao contrário de ctx.filter). O deslocamento da sombra não é afetado pela transformação corrente.
function glow(ctx, color, blurPx, alpha, pathFn) {
  const OFF = 6000;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.shadowColor = color; ctx.shadowBlur = blurPx; ctx.shadowOffsetX = OFF; ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
  ctx.translate(-OFF / ctx.__sx, 0);
  pathFn(ctx);
  ctx.restore();
}

// Mapa de luz do piso: poças quentes, derrame das sancas, anel de LED, brilho dos bares e das saídas.
export function makeLightmap(venue, places) {
  const W = 1024, H = Math.round((W * (LM.z1 - LM.z0)) / (LM.x1 - LM.x0));
  const c = canvas(W, H), ctx = c.getContext('2d');
  const sx = W / (LM.x1 - LM.x0), sz = H / (LM.z1 - LM.z0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(sx, 0, 0, sz, -LM.x0 * sx, -LM.z0 * sz); ctx.__sx = sx;
  ctx.globalCompositeOperation = 'lighter';
  const path = (poly) => { ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); };
  const radial = (x, z, r, col, a) => {
    const g = ctx.createRadialGradient(x, z, 0, x, z, r);
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.5, `rgba(${col},${a * 0.35})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); ctx.fill();
  };
  // derrame âmbar das sancas de parede (só para dentro: recorta no contorno)
  ctx.save(); path(venue.outline); ctx.clip();
  glow(ctx, 'rgb(255,138,60)', 1.5 * sx, 0.5, () => { ctx.lineWidth = 0.5; path(venue.outline); ctx.stroke(); });
  // poças das luminárias de teto, em grade irregular
  const rnd = rng(7);
  for (let x = LM.x0 + 3; x < LM.x1; x += 6.4) for (let z = LM.z0 + 3; z < LM.z1; z += 6.4) {
    const px = x + (rnd() - 0.5) * 1.4, pz = z + (rnd() - 0.5) * 1.4;
    if (pointInPoly(px, pz, venue.outline)) radial(px, pz, 2.6, '255,170,104', 0.035 + rnd() * 0.03);
  }
  ctx.restore();
  // anel de LED no piso
  const R = venue.ring;
  ctx.save(); path(venue.outline); ctx.clip();
  glow(ctx, 'rgb(255,188,118)', 0.7 * sx, 0.2, () => { ctx.lineWidth = R.rOut - R.rIn; ctx.beginPath(); ctx.arc(R.x, R.z, (R.rIn + R.rOut) / 2, 0, Math.PI * 2); ctx.stroke(); });
  ctx.restore();
  // poça quente no centro de cada lounge (luminária de mesa) e pequena nas mesas altas
  for (const p of places) {
    if (p.isLounge) radial(p.cx, p.cz, 2.6, '255,170,96', 0.34);
    else radial(p.cx, p.cz, 1.5, '255,190,130', 0.16);
  }
  // bares: âmbar forte
  for (const b of venue.bars) {
    // ilha: só um filete âmbar em volta (o miolo fica escuro, como o balcão); bares de parede: derrame à frente
    if (b.island) glow(ctx, 'rgb(255,140,44)', 1.1 * sx, 0.6, () => { ctx.lineWidth = 0.7; ctx.strokeRect(b.x - b.w / 2 + 0.2, b.z - b.d / 2 + 0.2, b.w - 0.4, b.d - 0.4); });
    // o bar ao lado do palco (nicho fora da parede) é ciano frio
    else glow(ctx, pointInPoly(b.x, b.z, venue.outline) ? 'rgb(255,150,50)' : 'rgb(50,200,235)', 1.6 * sx, 0.7, () => { ctx.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d); });
  }
  for (const e of venue.exits) radial(e.x, e.z, 4, '40,255,140', 0.22);
  // frente do palco: leve derrame frio
  radial(venue.stage.focus[0] + 2, venue.stage.focus[1], 11, '90,200,255', 0.1);
  return tex(c, { aniso: 2 });
}

// Oclusão de contato do piso (branco = livre): sombra macia em volta de lugares, bares, blocos e palco.
export function makeFloorAO(venue) {
  const W = 1024, H = Math.round((W * (LM.z1 - LM.z0)) / (LM.x1 - LM.x0));
  const c = canvas(W, H), ctx = c.getContext('2d');
  const sx = W / (LM.x1 - LM.x0), sz = H / (LM.z1 - LM.z0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(sx, 0, 0, sz, -LM.x0 * sx, -LM.z0 * sz); ctx.__sx = sx;
  const fillPoly = (poly) => () => { ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill(); };
  for (const p of venue.places) {
    if (p.shape === 'circle') glow(ctx, '#000', 0.55 * sx, 0.5, () => { ctx.beginPath(); ctx.arc(p.x, p.z, p.r, 0, Math.PI * 2); ctx.fill(); });
    else if (p.poly) glow(ctx, '#000', 0.6 * sx, 0.55, fillPoly(p.poly));
  }
  for (const b of venue.bars) glow(ctx, '#000', 0.7 * sx, 0.5, fillPoly(rectPoly(b.x, b.z, (b.island ? b.island.w : b.w), (b.island ? b.island.d : b.d))));
  for (const b of venue.blocks) glow(ctx, '#000', 0.8 * sx, 0.6, fillPoly(rectPoly(b.x, b.z, b.w, b.d)));
  for (const s of venue.stairs) glow(ctx, '#000', 0.6 * sx, 0.4, fillPoly(rectPoly(s.x, s.z, s.w, s.d)));
  glow(ctx, '#000', 0.9 * sx, 0.5, fillPoly(venue.stage.poly));
  for (const pl of venue.platforms) glow(ctx, '#000', 0.8 * sx, 0.35, fillPoly(pl.poly));
  return tex(c, { srgb: false, aniso: 2 });
}

// Parede: ripado de madeira até 3,3 m (cor) + arandelas que lavam o ripado de cima para baixo, sanca no topo do ripado
// e rodapé âmbar (emissivo). Repete a cada 4,8 m.
export function makeWallTextures(wallH) {
  const W = 512, H = 1024, c = canvas(W, H), ctx = c.getContext('2d'), e = canvas(W, H), ex = e.getContext('2d');
  const rnd = rng(3), m = H / wallH; // px por metro na vertical; y do canvas cresce para baixo (topo da parede em y=0)
  const WA = 3.3, yW = H - WA * m;   // topo do ripado
  ctx.fillStyle = '#121418'; ctx.fillRect(0, 0, W, H);
  // parte alta: painéis lisos escuros com juntas
  for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect((i * W) / 4 - 1, 0, 2, yW); }
  for (const yy of [0.3, 0.62]) { ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(0, yW * yy, W, 2); }
  // ripado de madeira (ripas de 15 cm)
  const slats = 32, sw = W / slats, shade = [];
  for (let i = 0; i < slats; i++) {
    const k = 0.78 + rnd() * 0.44; shade.push(k);
    ctx.fillStyle = `rgb(${Math.round(92 * k)},${Math.round(54 * k)},${Math.round(30 * k)})`; ctx.fillRect(i * sw, yW, sw, H - yW);
    ctx.fillStyle = 'rgba(255,220,180,0.06)'; ctx.fillRect(i * sw + 2, yW, 2, H - yW);
    ctx.fillStyle = '#090604'; ctx.fillRect(i * sw - 1.5, yW, 3, H - yW);
  }
  for (let k = 0; k < 260; k++) { ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.1})`; ctx.fillRect(rnd() * W, yW + rnd() * (H - yW), 1.5, 20 + rnd() * 90); } // veios
  ctx.fillStyle = '#0a0705'; ctx.fillRect(0, yW - 3, W, 5); // remate do ripado
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  // rodapé âmbar
  let g = ex.createLinearGradient(0, H, 0, H - 1.5 * m);
  g.addColorStop(0, 'rgba(255,140,58,0.6)'); g.addColorStop(0.2, 'rgba(255,120,48,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ex.fillStyle = g; ex.fillRect(0, 0, W, H);
  ex.globalCompositeOperation = 'lighter';
  // duas arandelas por módulo (a cada 2,4 m), logo abaixo do topo do ripado: leque quente para baixo, leve para cima
  for (const cx of [W * 0.25, W * 0.75]) {
    const cy = yW + 0.12 * m;
    for (const dir of [1, -1]) {
      const len = dir > 0 ? 3.1 * m : 1.5 * m;
      const gg = ex.createRadialGradient(cx, cy, 0, cx, cy + dir * len * 0.25, len);
      gg.addColorStop(0, 'rgba(255,176,104,0.95)'); gg.addColorStop(0.25, 'rgba(255,140,70,0.42)'); gg.addColorStop(0.65, 'rgba(255,120,60,0.1)'); gg.addColorStop(1, 'rgba(255,110,50,0)');
      // leque desenhado em fatias para a borda ficar macia
      for (let k = 0; k < 7; k++) { const wk = 0.1 + k * 0.05; ex.globalAlpha = (dir > 0 ? 0.3 : 0.12) - k * 0.03 * (dir > 0 ? 1 : 0.4); ex.fillStyle = gg; ex.beginPath(); ex.moveTo(cx, cy); ex.lineTo(cx - len * wk, cy + dir * len); ex.lineTo(cx + len * wk, cy + dir * len); ex.closePath(); ex.fill(); }
      ex.globalAlpha = 1;
    }
  }
  // sanca: filete quente contínuo no topo do ripado, com um derrame curto para baixo
  g = ex.createLinearGradient(0, yW, 0, yW + 0.9 * m);
  g.addColorStop(0, 'rgba(255,150,80,0.34)'); g.addColorStop(1, 'rgba(255,130,60,0)');
  ex.fillStyle = g; ex.fillRect(0, yW, W, 0.9 * m);
  // as ripas modulam a luz (frestas escuras, madeira mais ou menos clara)
  ex.globalCompositeOperation = 'multiply';
  for (let i = 0; i < slats; i++) {
    const v = Math.round(255 * Math.min(1, 0.62 + 0.38 * shade[i]));
    ex.fillStyle = `rgb(${v},${v},${v})`; ex.fillRect(i * sw, yW, sw, H - yW);
    ex.fillStyle = 'rgb(46,40,36)'; ex.fillRect(i * sw - 1.5, yW, 3, H - yW);
  }
  ex.globalCompositeOperation = 'lighter';
  ex.fillStyle = 'rgba(255,170,96,0.9)'; ex.fillRect(0, yW - 5, W, 3);
  for (const cx of [W * 0.25, W * 0.75]) { ex.fillStyle = 'rgba(255,226,184,1)'; ex.fillRect(cx - 4, yW + 0.06 * m, 8, 11); }
  // Pedido do cliente: as paredes da casa são TODAS PRETAS, lisas — sem ripado, arandelas, sanca nem rodapé de luz.
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = '#0a0a0c'; ctx.fillRect(0, 0, W, H);
  ex.globalCompositeOperation = 'source-over'; ex.globalAlpha = 1; ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  // topo: leve azul-petróleo vindo do teto
  g = ex.createLinearGradient(0, 0, 0, 3.2 * m);
  g.addColorStop(0, 'rgba(20,70,90,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ex.fillStyle = g; ex.fillRect(0, 0, W, H);
  const map = tex(c, { repeat: true, aniso: 8 }), emissive = tex(e, { repeat: true, aniso: 8 });
  return { map, emissive };
}

// Ruído de valor ladrilhável (cinza) — rugosidade do piso.
export function makeNoise(size = 256, seed = 11) {
  const c = canvas(size, size), ctx = c.getContext('2d'), img = ctx.createImageData(size, size), rnd = rng(seed);
  const layer = (n) => { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; };
  const octs = [[8, 0.5], [32, 0.3], [128, 0.2]].map(([n, a]) => ({ n, a, g: layer(n) }));
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const { n, a, g } of octs) {
      const fx = (x / size) * n, fy = (y / size) * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const at = (ix, iy) => g[((iy + n) % n) * n + ((ix + n) % n)];
      v += a * ((at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty);
    }
    const b = Math.round(255 * v), i = (y * size + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: false, repeat: true, aniso: 8 });
}

// Atlas das placas: "SAÍDA" na faixa de cima; embaixo, os pictogramas dos banheiros (masculino e feminino) em
// contorno laranja, como no modelo do cliente.
export function makeSign() {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512); // pictogramas com fundo transparente (recortados por alphaTest): só o contorno aparece na parede
  ctx.fillStyle = '#0a8f52'; ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = '#0fd27a'; ctx.fillRect(8, 8, 496, 176);
  ctx.fillStyle = '#f2fff8'; ctx.font = `700 108px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('SAÍDA', 256, 102);
  // pictogramas: célula de 256 × 320 px (v de 0 a 0,625)
  ctx.strokeStyle = '#ff8f2e'; ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const fig = (ox, female) => {
    const cx = ox + 128, y0 = 200;
    ctx.beginPath(); ctx.arc(cx, y0 + 44, 30, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    if (female) { ctx.moveTo(cx - 96, y0 + 300); ctx.lineTo(cx - 50, y0 + 118); ctx.quadraticCurveTo(cx - 46, y0 + 92, cx - 22, y0 + 92); ctx.lineTo(cx + 22, y0 + 92); ctx.quadraticCurveTo(cx + 46, y0 + 92, cx + 50, y0 + 118); ctx.lineTo(cx + 96, y0 + 300); }
    else { ctx.moveTo(cx - 80, y0 + 300); ctx.lineTo(cx - 80, y0 + 124); ctx.quadraticCurveTo(cx - 80, y0 + 92, cx - 48, y0 + 92); ctx.lineTo(cx + 48, y0 + 92); ctx.quadraticCurveTo(cx + 80, y0 + 92, cx + 80, y0 + 124); ctx.lineTo(cx + 80, y0 + 300); }
    ctx.stroke();
  };
  fig(0, false); fig(256, true);
  return tex(c);
}

// Atlas do bar ao lado do palco (foto do cliente). Em cima (v ≥ 0,625 aprox.): letreiro "#BRILHA JK" em letras-caixa
// vermelhas com lâmpadas (fundo transparente, recortado por alphaTest). Embaixo: estante escura de nichos com fundo
// âmbar, garrafas, fitas verticais de LED e o neon amarelo do patrocinador que aparece na foto (liberado pelo cliente).
export function makeMarquee() {
  const W = 2048, H = 1024, SH = 352, Y1 = 384, c = canvas(W, H), ctx = c.getContext('2d'), rnd = rng(33);
  ctx.clearRect(0, 0, W, H);
  // ---- letreiro
  {
    const text = '#BRILHA JK', font = (px) => `900 ${px}px "Arial Black", "Helvetica Neue", Impact, ${FONT}`;
    let px = 300; ctx.font = font(px); px = Math.floor(px * Math.min(1, (W - 90) / ctx.measureText(text).width, 1)); px = Math.min(px, 300);
    const t = canvas(W, SH), tc = t.getContext('2d');
    tc.font = font(px); tc.textAlign = 'center'; tc.textBaseline = 'middle'; tc.fillStyle = '#fff'; tc.fillText(text, W / 2, SH / 2 + 6);
    const id = tc.getImageData(0, 0, W, SH).data, inside = (x, y) => x >= 0 && y >= 0 && x < W && y < SH && id[((y | 0) * W + (x | 0)) * 4 + 3] > 140;
    ctx.font = font(px); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d0a05'; for (let k = 1; k <= 7; k++) ctx.fillText(text, W / 2 + k * 1.4, SH / 2 + 6 + k * 1.6); // caixa (profundidade)
    const g = ctx.createLinearGradient(0, 40, 0, SH - 40); g.addColorStop(0, '#d8402a'); g.addColorStop(1, '#a8241a');
    ctx.fillStyle = g; ctx.fillText(text, W / 2, SH / 2 + 6);
    ctx.lineWidth = 5; ctx.strokeStyle = '#e8563a'; ctx.strokeText(text, W / 2, SH / 2 + 6);
    // lâmpadas: pontos de uma grade que caem bem dentro do traço das letras
    const step = Math.round(px * 0.135), m = Math.round(px * 0.045);
    for (let y = step / 2; y < SH; y += step) for (let x = step / 2; x < W; x += step) {
      // procura na célula o ponto mais "no meio do traço"
      let best = null;
      for (let oy = -step / 2; oy < step / 2; oy += 3) for (let ox = -step / 2; ox < step / 2; ox += 3) {
        const X = x + ox, Y = y + oy; if (!inside(X, Y)) continue;
        let d = 0; while (d < 14 && inside(X + d * 2, Y) && inside(X - d * 2, Y) && inside(X, Y + d * 2) && inside(X, Y - d * 2)) d++;
        if (d * 2 >= m && (!best || d > best.d)) best = { X, Y, d };
      }
      if (!best) continue;
      const r = Math.max(7, px * 0.034), gg = ctx.createRadialGradient(best.X, best.Y, 0, best.X, best.Y, r * 2.2);
      gg.addColorStop(0, 'rgba(255,250,235,1)'); gg.addColorStop(0.38, 'rgba(255,226,170,1)'); gg.addColorStop(0.5, 'rgba(255,170,90,0.55)'); gg.addColorStop(1, 'rgba(255,120,50,0)');
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(best.X, best.Y, r * 2.2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }
  // ---- estante de nichos
  {
    const h = H - Y1; ctx.fillStyle = '#0a0807'; ctx.fillRect(0, Y1, W, h);
    const cols = 12, cw = W / cols, rows = 3, rh = h / rows;
    for (let cx = 0; cx < cols; cx++) for (let r = 0; r < rows; r++) {
      const x0 = cx * cw + 16, y0 = Y1 + r * rh + 16, w = cw - 32, hh = rh - 30, neon = (cx === 6 && r === 1), ring = (cx === 3 && r === 1);
      if (!neon && !ring && rnd() < 0.34) continue; // nicho fechado (painel escuro)
      ctx.fillStyle = '#060504'; ctx.fillRect(x0 - 5, y0 - 5, w + 10, hh + 10);
      if (neon || ring) { ctx.fillStyle = '#120d09'; ctx.fillRect(x0, y0, w, hh); }
      else {
        const g = ctx.createRadialGradient(x0 + w / 2, y0 + hh * 0.5, 4, x0 + w / 2, y0 + hh * 0.5, w * 0.8);
        g.addColorStop(0, '#ff9c48'); g.addColorStop(0.7, '#c45a1c'); g.addColorStop(1, '#7a3210');
        ctx.fillStyle = g; ctx.fillRect(x0, y0, w, hh);
        ctx.strokeStyle = 'rgba(255,190,120,0.9)'; ctx.lineWidth = 4; ctx.strokeRect(x0 + 2, y0 + 2, w - 4, hh - 4); // fita no contorno do nicho
        let bx = x0 + 14; // garrafas em silhueta
        while (bx < x0 + w - 22) {
          const bw = 13 + rnd() * 8, bh = hh * (0.46 + rnd() * 0.22), by = y0 + hh - 6;
          ctx.fillStyle = ['#1a0d06', '#2a1208', '#10140c', '#1c1206'][Math.floor(rnd() * 4)];
          ctx.fillRect(bx, by - bh * 0.66, bw, bh * 0.66); ctx.fillRect(bx + bw * 0.32, by - bh, bw * 0.36, bh * 0.4);
          ctx.fillStyle = 'rgba(255,220,170,0.35)'; ctx.fillRect(bx + 2, by - bh * 0.6, 2, bh * 0.5);
          bx += bw + 5 + rnd() * 7;
        }
      }
      const mx = x0 + w / 2, my = y0 + hh / 2;
      if (ring) { // neon circular genérico
        ctx.save(); ctx.shadowColor = '#ffd76a'; ctx.shadowBlur = 16; ctx.strokeStyle = '#fff1b8'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(mx, my, Math.min(w, hh) * 0.36, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      if (neon) { // neon amarelo do patrocinador (como na foto): pássaro estilizado em contorno + nome em cursiva simples
        ctx.save(); ctx.shadowColor = '#ffd400'; ctx.shadowBlur = 14; ctx.strokeStyle = '#ffe94a'; ctx.fillStyle = '#ffe94a'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const u = Math.min(w, hh) / 100, bx0 = mx - 20 * u, by0 = y0 + hh * 0.1;
        ctx.beginPath(); // corvo de perfil: cabeça, bico, dorso, cauda, peito
        ctx.moveTo(bx0 + 4 * u, by0 + 14 * u); ctx.lineTo(bx0 - 8 * u, by0 + 17 * u); ctx.lineTo(bx0 + 3 * u, by0 + 20 * u);
        ctx.quadraticCurveTo(bx0 + 2 * u, by0 + 40 * u, bx0 + 20 * u, by0 + 46 * u); ctx.lineTo(bx0 + 46 * u, by0 + 50 * u); ctx.lineTo(bx0 + 30 * u, by0 + 36 * u);
        ctx.quadraticCurveTo(bx0 + 26 * u, by0 + 12 * u, bx0 + 12 * u, by0 + 8 * u); ctx.quadraticCurveTo(bx0 + 6 * u, by0 + 8 * u, bx0 + 4 * u, by0 + 14 * u);
        ctx.moveTo(bx0 + 16 * u, by0 + 46 * u); ctx.lineTo(bx0 + 14 * u, by0 + 56 * u); ctx.moveTo(bx0 + 23 * u, by0 + 47 * u); ctx.lineTo(bx0 + 22 * u, by0 + 56 * u);
        ctx.stroke();
        ctx.font = `italic 700 ${Math.round(21 * u)}px "Brush Script MT", "Snell Roundhand", "Segoe Script", cursive`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        let fs = 21 * u; while (ctx.measureText('Jose Cuervo').width > w - 14 && fs > 8) { fs -= 1; ctx.font = `italic 700 ${Math.round(fs)}px "Brush Script MT", "Snell Roundhand", "Segoe Script", cursive`; }
        ctx.fillText('Jose Cuervo', mx, y0 + hh * 0.8);
        ctx.restore();
      }
    }
    // fitas verticais de LED âmbar entre alguns nichos
    for (const cx of [2, 5, 7, 10]) {
      const x = cx * cw; ctx.save(); ctx.shadowColor = '#ff9a3c'; ctx.shadowBlur = 22; ctx.fillStyle = '#ffd9a8';
      ctx.fillRect(x - 4, Y1 + h * 0.22, 8, h * 0.5); ctx.restore();
    }
  }
  return tex(c, { aniso: 8 });
}

// Prateleira de bar retroiluminada: painel âmbar, linhas de prateleira e silhuetas de garrafas.
export function makeShelf() {
  const W = 1024, H = 256, c = canvas(W, H), ctx = c.getContext('2d'), rnd = rng(21);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5a2606'); g.addColorStop(0.5, '#b65a12'); g.addColorStop(1, '#6b2e08');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rows = 3, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    const base = (r + 1) * rh - 8;
    const lg = ctx.createLinearGradient(0, base - rh + 10, 0, base);
    lg.addColorStop(0, 'rgba(255,170,70,0.0)'); lg.addColorStop(1, 'rgba(255,196,110,0.85)');
    ctx.fillStyle = lg; ctx.fillRect(0, base - rh + 10, W, rh - 10);
    let x = 6;
    while (x < W - 10) {
      const bw = 9 + rnd() * 7, bh = rh * (0.5 + rnd() * 0.32), neck = bw * 0.36, nh = bh * (0.25 + rnd() * 0.12);
      const hue = [28, 36, 18, 42, 24, 70][Math.floor(rnd() * 6)], dark = rnd() < 0.72;
      ctx.fillStyle = dark ? `hsl(${hue},45%,${6 + rnd() * 7}%)` : `hsla(${hue},52%,${24 + rnd() * 16}%,0.9)`;
      ctx.beginPath();
      ctx.moveTo(x, base); ctx.lineTo(x, base - bh + nh + 3); ctx.quadraticCurveTo(x, base - bh + nh, x + (bw - neck) / 2, base - bh + nh - 2);
      ctx.lineTo(x + (bw - neck) / 2, base - bh); ctx.lineTo(x + (bw + neck) / 2, base - bh); ctx.lineTo(x + (bw + neck) / 2, base - bh + nh - 2);
      ctx.quadraticCurveTo(x + bw, base - bh + nh, x + bw, base - bh + nh + 3); ctx.lineTo(x + bw, base); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,230,180,0.35)'; ctx.fillRect(x + 1.5, base - bh + nh + 4, 1.5, bh - nh - 8);
      x += bw + 2 + rnd() * 5;
    }
    ctx.fillStyle = '#ffe2b0'; ctx.fillRect(0, base, W, 4);
    ctx.fillStyle = '#2a1204'; ctx.fillRect(0, base + 4, W, 4);
  }
  for (let i = 0; i <= 4; i++) { ctx.fillStyle = '#1c0c03'; ctx.fillRect((i * W) / 4 - 3, 0, 6, H); }
  const t = tex(c, { repeat: true, aniso: 8 }); t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Máscara do logo oficial (wordmark vetorial de src/brand/logo.js) para o telão. A textura tem a proporção do logo
// mais uma margem pequena; 2048 px de largura para ficar nítido de perto.
export function makeLogo() {
  const lg = LOGOS.wordmark, W = 2048, pad = 0.03, H = Math.round((W * (1 - 2 * pad) * lg.h) / lg.w + W * 2 * pad);
  const c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  drawLogo(ctx, 'wordmark', { cx: W / 2, cy: H / 2, width: W * (1 - 2 * pad), color: '#fff' });
  const t = tex(c, { srgb: false, aniso: 8 }); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

// Frente dos balcões: ônix âmbar retroiluminado com veios.
export function makeOnyx() {
  const W = 512, H = 128, c = canvas(W, H), ctx = c.getContext('2d'), rnd = rng(5);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#ffb458'); g.addColorStop(0.55, '#d9741c'); g.addColorStop(1, '#5c2606');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(${rnd() < 0.5 ? '255,236,190' : '70,24,4'},${0.06 + rnd() * 0.16})`; ctx.lineWidth = 0.6 + rnd() * 2.4;
    ctx.beginPath(); let x = rnd() * W, y = rnd() * H; ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (rnd() - 0.3) * 90; y += (rnd() - 0.5) * 50; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let i = 0; i <= 8; i++) { ctx.fillStyle = 'rgba(30,10,2,0.9)'; ctx.fillRect((i * W) / 8 - 1.5, 0, 3, H); }
  const t = tex(c, { repeat: true, aniso: 8 }); t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

// Mapa de ambiente: sala escura azul-petróleo com painéis emissivos (palco frio a −x, âmbar baixo, pontos quentes no teto).
export function makeEnvironment(renderer) {
  const s = new THREE.Scene();
  const add = (w, h, color, mul, pos, rot) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(mul), side: THREE.DoubleSide }));
    m.position.set(...pos); if (rot) m.rotation.set(...rot); s.add(m); return m;
  };
  const room = new THREE.Mesh(new THREE.BoxGeometry(60, 24, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x0a1a22).multiplyScalar(0.55), side: THREE.BackSide }));
  room.position.y = 8; s.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x05080a) })); floor.rotation.x = -Math.PI / 2; floor.position.y = -3.9; s.add(floor);
  add(16, 8, 0x38c8ff, 2.2, [-29, 5, 0], [0, Math.PI / 2, 0]);          // telão
  add(5, 5, 0xff3fb0, 1.6, [-29, 6, 12], [0, Math.PI / 2.6, 0]);         // acento magenta
  add(40, 1.2, 0xff8a3a, 3.0, [0, -1.5, -29], [0, 0, 0]);                // sancas âmbar
  add(40, 1.2, 0xff8a3a, 3.0, [0, -1.5, 29], [0, Math.PI, 0]);
  add(1.2, 40, 0xff9a48, 2.4, [29, -1.5, 0], [Math.PI / 2, -Math.PI / 2, 0]);
  add(10, 3, 0xffa040, 2.6, [24, 2, 6], [0, -Math.PI / 2, 0]);           // bar
  const rnd = rng(9);
  for (let i = 0; i < 9; i++) add(0.9, 0.9, 0xffb070, 5, [(rnd() - 0.5) * 50, 19.5, (rnd() - 0.5) * 50], [Math.PI / 2, 0, 0]); // pontos de teto
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.035, 0.1, 100);
  pm.dispose();
  s.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return rt;
}
