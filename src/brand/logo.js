// Logos oficiais da Vila JK como caminhos vetoriais (gerados por tools/brand/trace_logo.py
// a partir dos PNGs em docs/brand). Servem para <svg> no HTML e para canvas (telão do palco).
import logos from './logo.json';

export const LOGOS = logos;

/**
 * Desenha um logo num contexto Canvas2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {'wordmark'|'monogram'} name
 * @param {{cx:number, cy:number, height?:number, width?:number, color?:string}} box
 *   centro do logo e a altura OU a largura desejada (em pixels do canvas)
 */
export function drawLogo(ctx, name, { cx, cy, height, width, color = '#fff' }) {
  const logo = logos[name];
  if (!logo) return;
  const k = width ? width / logo.w : height / logo.h;
  ctx.save();
  ctx.translate(cx - (logo.w * k) / 2, cy - (logo.h * k) / 2);
  ctx.scale(k, k);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(logo.d), 'evenodd');
  ctx.restore();
}
