// Textos derivados dos dados do mapa (nada aqui é inventado: tudo sai de venue.json e, com uma noite escolhida, da
// tabela de valores dela em agenda.json).
import { CONFIG } from './config.js';
import { placeTerms } from './agenda.js';

const ARTICLE = { suite: 'a', lounge15: 'o', lounge10: 'o', sofa: 'o', mesa6: 'a', mesa4: 'a' };

export function createDescriber(venue) {
  const levelLabel = Object.fromEntries(venue.levels.map((l) => [l.id, l.label]));
  const central = venue.bars.find((b) => b.id === 'bar-central');

  // Onde o lugar fica no salão, em palavras (posição relativa ao palco, ao teto retrátil e ao bar central).
  function zone(p) {
    if (p.level === 'mezanino') return 'vista do alto';
    if (p.level === 'camarote') return 'de frente para o palco';
    const inRing = Math.hypot(p.x - venue.ring.x, p.z - venue.ring.z) <= venue.ring.rOut + 0.5;
    if (inRing) return p.stageDist < 6 ? 'colado no palco' : 'sob o teto retrátil';
    if (central) {
      const dx = Math.max(Math.abs(p.x - central.x) - central.w / 2, 0);
      const dz = Math.max(Math.abs(p.z - central.z) - central.d / 2, 0);
      if (Math.hypot(dx, dz) < 6) return 'ao lado do bar central';
    }
    if (p.x < -8) return 'lateral do palco';
    return p.x < 8 ? 'meio do salão' : 'fundo do salão';
  }

  // Pilar no caminho da vista: a linha do lugar até o centro do palco passa a menos de 0,9 m de um dos pilares do salão.
  function pillarInView(p) {
    const [bx, bz] = venue.stage.focus, dx = bx - p.x, dz = bz - p.z, L = dx * dx + dz * dz;
    return (venue.pillars || []).some((q) => {
      const t = ((q.x - p.x) * dx + (q.z - p.z) * dz) / L;
      return t > 0.05 && t < 0.95 && Math.hypot(p.x + t * dx - q.x, p.z + t * dz - q.z) < 0.9;
    });
  }

  // night: noite ativa (agenda.js) ou null. Com ela, a capacidade é a da tabela da noite e entra o valor (price).
  function describe(p, night = null) {
    const cat = venue.categories[p.kind];
    const pillar = pillarInView(p);
    const { capacity, price } = placeTerms(night, p);
    return {
      kicker: `${levelLabel[p.level]} · ${cat.label}`,
      title: p.name,
      number: String(p.number),
      capacity: `Até ${capacity} pessoas`,
      desc: `Até ${capacity} pessoas · ${zone(p)}${pillar ? ' · tem um pilar na frente da vista do palco' : ''}`,
      price, // null sem noite; { state: ok | ask | soon, text, value, consume, aria }
      pillar,
      level: levelLabel[p.level],
      color: cat.color,
      aria: `${p.name}, até ${capacity} pessoas, ${levelLabel[p.level].toLowerCase()}${price ? `, ${price.aria}` : ''}`,
    };
  }

  function bookingUrl(p, night = null) {
    const text = CONFIG.mensagem
      .replace('{lugar}', `${ARTICLE[p.kind]} ${p.name}`)
      .replace('{pessoas}', placeTerms(night, p).capacity);
    return `https://wa.me/${CONFIG.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  }

  return { describe, bookingUrl, levelLabel };
}

// Grupos da lista e da legenda, na ordem da legenda do mapa impresso.
// (o sofá só existe em alguns mapas: Standard 2 e Show 3)
export const KIND_ORDER = ['suite', 'lounge15', 'lounge10', 'sofa', 'mesa6', 'mesa4'];
export const KIND_PLURAL = { suite: 'Suíte', lounge15: 'Lounges', lounge10: 'Lounges', sofa: 'Sofás', mesa6: 'Mesas', mesa4: 'Mesas' };

export const BAR_COPY = {
  'bar-central': { title: 'Bar central', desc: 'Ilha no meio do salão' },
  'bar-topo': { title: 'Bar do mezanino', desc: 'Ao lado dos lounges 12 e 13' },
  'bar-fundo': { title: 'Bar da pista', desc: 'Parede sul, perto do palco' },
};
