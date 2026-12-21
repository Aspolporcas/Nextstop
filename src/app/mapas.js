// Mapas da casa: a mesma casa em 3D (src/data/venue.json) com distribuições diferentes de lugares
// (src/data/mapas.json, gerado por tools/digitize/build_mapas.py a partir dos mapas impressos).
//
// O mapa aberto vem do link (#mapa=show-3); sem ele, o Standard 1. Trocar de mapa recarrega a página já no salão:
// a casa inteira (lugares, luzes do piso, público) é montada de novo para a nova distribuição.

const ORDER = { suite: 0, lounge15: 1, lounge10: 1, sofa: 1, mesa6: 2, mesa4: 2 };
const SWITCH_KEY = 'vilajk-troca-mapa'; // reserva do link, caso o navegador perca o # ao recarregar

// tokens do # da página: mapa=show-3&lugar=L24&vista, palco, bares, entrar (abrir direto no salão), noite=2027-01-08
export function hashTokens(hash = location.hash) {
  let h = hash.replace(/^#/, '');
  try { h = decodeURIComponent(h); } catch { /* # malformado: usa como veio */ }
  return h ? h.split('&').filter(Boolean) : [];
}

export function createMaps(house, data) {
  const list = data.maps;
  const byId = new Map(list.map((m) => [m.id, m]));
  const def = byId.get(data.default) || list[0];

  function compose(id) {
    const m = byId.get(id) || def;
    const meta = { ...house.meta, map: m.name, mapId: m.id };
    if (!m.add) return { ...house, meta };
    const cats = m.categories, keep = new Set(m.keep);
    const places = [...house.places.filter((p) => keep.has(p.id)), ...m.add]
      .map((p) => ({ ...p, capacity: cats[p.kind].capacity, name: `${cats[p.kind].label} ${p.number}` }))
      .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.number - b.number);
    return { ...house, meta, categories: cats, places };
  }

  // qual mapa abrir agora (e se a página deve abrir direto no salão, depois de uma troca), e a noite pedida no link
  // (#noite=2027-01-08). Quem decide se a noite vale (e o mapa dela) é a agenda, em main.js.
  function requested() {
    let pending = null;
    try { pending = sessionStorage.getItem(SWITCH_KEY); sessionStorage.removeItem(SWITCH_KEY); } catch { /* sem armazenamento */ }
    const tokens = hashTokens();
    const fromHash = tokens.find((t) => t.startsWith('mapa='))?.slice(5).toLowerCase();
    const night = tokens.find((t) => /^noite=\d{4}-\d{2}-\d{2}$/.test(t))?.slice(6) || null;
    // troca pendente: "mapa", "mapa|noite" ou "mapa|noite|linha da tabela" (a linha só vai por aqui, não no #)
    const [pendingId, pendingNight, pendingRow] = (pending || '').split('|');
    if (pendingId && byId.has(pendingId) && (!fromHash || fromHash === pendingId)) {
      const sameNight = pendingNight && (!night || night === pendingNight);
      return { id: pendingId, enter: true, night: night || pendingNight || null, row: sameNight && /^\d+$/.test(pendingRow || '') ? Number(pendingRow) : null };
    }
    return { id: fromHash && byId.has(fromHash) ? fromHash : def.id, enter: tokens.includes('entrar'), night, row: null };
  }

  // troca de mapa: recarrega já no salão. night: data da noite que continua escolhida depois da troca (o mapa é o dela);
  // row: linha da tabela dela para abrir o mapa filtrado
  function switchTo(id, { night = null, row = null } = {}) {
    if (!byId.has(id)) return;
    const pending = night ? [id, night, ...(row != null ? [row] : [])].join('|') : id;
    try { sessionStorage.setItem(SWITCH_KEY, pending); } catch { /* sem armazenamento: vale o # */ }
    const parts = [...(id === def.id ? [] : [`mapa=${id}`]), ...(night ? [`noite=${night}`] : []), 'entrar'];
    const hash = `#${parts.join('&')}`;
    try { history.replaceState(null, '', location.pathname + location.search + hash); } catch { location.hash = hash; }
    location.reload();
  }

  // resumo para o seletor: nome e total de lugares de cada mapa
  const summary = list.map((m) => ({ id: m.id, name: m.name, count: compose(m.id).places.length }));

  const has = (id) => byId.has(id);

  return { compose, requested, switchTo, summary, has, defaultId: def.id };
}
