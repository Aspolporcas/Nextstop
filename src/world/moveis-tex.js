// Texturas dos móveis dos lugares (canvas 2D, ≤ 512 px): tampo de madeira das mesas altas e tapete dos lounges.
import * as THREE from 'three';
import { rng } from './util.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// Madeira marrom média com veio sutil. Metade de baixo da textura (v < 0,5) = madeira, veio correndo em u;
// metade de cima = branco liso, onde caem os UVs da estrutura de aço e da lixeira (a cor vem do vértice).
export function makeWood() {
  const W = 512, H = 512, c = canvas(W, H), ctx = c.getContext('2d'), rnd = rng(23);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H / 2);
  const y0 = H / 2, h = H / 2;
  const g = ctx.createLinearGradient(0, y0, 0, H);
  g.addColorStop(0, '#8a5a35'); g.addColorStop(0.5, '#7d5030'); g.addColorStop(1, '#8f5f38');
  ctx.fillStyle = g; ctx.fillRect(0, y0, W, h);
  ctx.save(); ctx.beginPath(); ctx.rect(0, y0, W, h); ctx.clip();
  // manchas largas (tábua não é uniforme)
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '160,110,66' : '70,40,20'},${0.05 + rnd() * 0.08})`;
    ctx.fillRect(0, y0 + rnd() * h, W, 6 + rnd() * 26);
  }
  // veio: linhas longas levemente onduladas, mais escuras ou mais claras que o fundo
  for (let i = 0; i < 150; i++) {
    const dark = rnd() < 0.7;
    ctx.strokeStyle = dark ? `rgba(52,28,12,${0.12 + rnd() * 0.3})` : `rgba(190,140,92,${0.08 + rnd() * 0.16})`;
    ctx.lineWidth = 0.6 + rnd() * (dark ? 1.8 : 1.2);
    let y = y0 + rnd() * h; const amp = 1 + rnd() * 4, fr = 0.004 + rnd() * 0.01, ph = rnd() * 6.28;
    ctx.beginPath(); ctx.moveTo(-4, y);
    for (let x = 0; x <= W + 8; x += 16) ctx.lineTo(x, y + Math.sin(x * fr + ph) * amp + (rnd() - 0.5) * 0.8);
    ctx.stroke();
  }
  // alguns "olhos" alongados do veio
  for (let i = 0; i < 5; i++) {
    const cx = rnd() * W, cy = y0 + 20 + rnd() * (h - 40);
    for (let k = 0; k < 5; k++) {
      ctx.strokeStyle = `rgba(55,30,12,${0.16 + rnd() * 0.14})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx, cy, 30 + k * 11, 3 + k * 2.2, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// Tapete dos lounges (vídeos da casa): preto com riscos brancos curtos em faixas diagonais alternadas (espinha de
// peixe). Repetível; amostrado pela posição no mundo.
export function makeRug() {
  const S = 512, c = canvas(S, S), ctx = c.getContext('2d'), rnd = rng(41);
  ctx.fillStyle = '#0b0b0d'; ctx.fillRect(0, 0, S, S);
  // trama: pontinhos escuros/claros bem fracos
  for (let i = 0; i < 9000; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.25)'; ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5); }
  const ROW = 32; // altura de cada faixa: o sentido dos riscos alterna a cada faixa
  ctx.lineCap = 'round';
  for (let r = 0; r < S / ROW; r++) {
    const ang = (r % 2 ? -1 : 1) * 0.72, ca = Math.cos(ang), sa = Math.sin(ang);
    for (let x = 0; x < S; x += 9) {
      if (rnd() < 0.42) continue; // riscos falhados: o desenho do tapete é "rajado"
      const L = 8 + rnd() * 20, cx = x + (rnd() - 0.5) * 6, cy = r * ROW + ROW / 2 + (rnd() - 0.5) * 8;
      ctx.strokeStyle = `rgba(240,240,236,${0.4 + rnd() * 0.6})`; ctx.lineWidth = 1.6 + rnd() * 1.8;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const px = cx + ox, py = cy + oy; if (px < -40 || px > S + 40 || py < -40 || py > S + 40) continue;
        ctx.beginPath(); ctx.moveTo(px - ca * L / 2, py - sa * L / 2); ctx.lineTo(px + ca * L / 2, py + sa * L / 2); ctx.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
