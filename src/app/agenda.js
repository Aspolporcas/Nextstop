// Agenda da casa (src/data/agenda.json): as noites em que a casa abre, os valores de cada noite e o mapa de lugares
// que ela usa.
//
// Noite sem "show" é noite normal da casa: o título é a "atracao" da noite (sem o selo "Show") ou, sem ela, o título de
// "normal". Noite sem "tabela" ainda não tem valores: a tela mostra "Valores em breve". Quando os valores chegarem,
// entram como mais uma tabela e a noite ganha "tabela"; nada aqui muda.
// Uma noite fica na agenda até as 06:00 do dia seguinte, no horário de São Paulo.

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const FUSO = 'America/Sao_Paulo';
const VIRADA = '06:00'; // hora do dia seguinte em que a noite sai da agenda

const pad2 = (n) => String(n).padStart(2, '0');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// "Sex", "Sáb", "Jan": as três primeiras letras (a tela põe em caixa alta quando quer)
const curto = (s) => cap(s.slice(0, 3));

// dinheiro em reais, sem centavos quando o valor é inteiro: 1500 → "R$ 1.500", 10000 → "R$ 10.000", 99.9 → "R$ 99,90"
export function money(v) {
  const n = Math.round(Math.abs(v) * 100);
  const int = String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = n % 100 ? `,${pad2(n % 100)}` : '';
  return `${v < 0 ? '-' : ''}R$ ${int}${cents}`;
}

// valor curto das etiquetas do mapa: 1500 → "R$ 1,5 mil", 2000 → "R$ 2 mil", 7500 → "R$ 7,5 mil", 10000 → "R$ 10 mil".
// Nunca arredonda para um preço que não existe: 1250 → "R$ 1,25 mil"; 1234, 800 ou 99,90 ficam inteiros ("R$ 1.234").
// symbol: false tira o "R$" ("1,5 mil"), para a etiqueta caber no celular
export function shortMoney(v, { symbol = true } = {}) {
  const n = Math.round(v * 100) / 100;
  let s = null;
  if (Number.isInteger(n) && n >= 1e6 && n % 1e4 === 0) s = `${String(n / 1e6).replace('.', ',')} mi`;
  else if (Number.isInteger(n) && n >= 1000 && n < 1e6 && n % 10 === 0) s = `${String(n / 1000).replace('.', ',')} mil`;
  if (!s) return symbol ? money(n) : money(n).replace('R$ ', '');
  return symbol ? `R$ ${s}` : s;
}

// números em faixas: 3…9, 14, 15, 16, 18, 19, 20 → "3 a 9, 14 a 16 e 18 a 20"; 10…13, 21, 22 → "10 a 13, 21 e 22"
// (dois números seguidos ficam soltos: "21 e 22", não "21 a 22")
export function ranges(nums) {
  const s = [...new Set(nums)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    if (j - i >= 2) { parts.push(`${s[i]} a ${s[j]}`); i = j; } else parts.push(String(s[i]));
  }
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts[0] || '';
}

// "Lounge" → "Lounges" quando há mais de um (Mesa, Lounge, Suíte, Sofá: todos fazem o plural com s)
const plural = (word, n) => (n > 1 ? `${word}s` : word);

// "2027-01-08" → ano, mês, dia e dia da semana (pelo calendário, sem fuso)
function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}
function nextDay(s) {
  const { y, m, d } = parseDate(s);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// "agora" no relógio de São Paulo, como "AAAA-MM-DDTHH:MM" (se o Intl falhar: a hora do aparelho)
export function clockSP(now = new Date()) {
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: FUSO, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const v = {};
    for (const p of f.formatToParts(now)) v[p.type] = p.value;
    if (!v.year || !v.hour) throw new Error('Intl incompleto');
    return `${v.year}-${v.month}-${v.day}T${v.hour === '24' ? '00' : v.hour}:${v.minute}`;
  } catch {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  }
}

// ── datas em português ──────────────────────────────────────────────────
export const longDate = (n) => `${DIAS[n.dow]}, ${n.d} de ${MESES[n.m - 1]}`;           // "Sexta, 8 de janeiro"
export const shortDate = (n) => `${curto(DIAS[n.dow])} ${pad2(n.d)}/${pad2(n.m)}`;     // "Sex 08/01"
export const dayParts = (n) => ({ dow: curto(DIAS[n.dow]), day: pad2(n.d), month: curto(MESES[n.m - 1]) }); // Sex · 08 · Jan

// título da seção: "Agenda de janeiro" se as noites são de um mês só; senão "Agenda"
export function agendaTitle(nights) {
  const months = new Set(nights.map((n) => `${n.y}-${n.m}`));
  return months.size === 1 ? `Agenda de ${MESES[nights[0].m - 1]}` : 'Agenda';
}

// ── valores de um lugar numa noite ─────────────────────────────────────
// linha da tabela que cobre o lugar: primeiro a que lista o lugar, depois a da categoria inteira (mesa4, mesa6…)
export function rowFor(night, place) {
  const rows = night?.table?.lugares || [];
  return rows.find((r) => r.lugares && r.lugares.includes(place.id)) || rows.find((r) => r.tipo === place.kind) || null;
}

// capacidade e valor de um lugar numa noite. Sem noite: a capacidade do mapa e nenhum preço. Noite sem tabela: valores
// em breve. Lugar sem linha na tabela: "consulte a casa" (nenhum preço inventado).
export function placeTerms(night, place) {
  if (!night) return { capacity: place.capacity, price: null };
  if (!night.table) return { capacity: place.capacity, price: { state: 'soon', text: 'Valores desta noite em breve', aria: 'valores desta noite em breve' } };
  const row = rowFor(night, place);
  if (!row) return { capacity: place.capacity, price: { state: 'ask', text: 'Valor desta noite: consulte a casa', aria: 'valor desta noite: consulte a casa' } };
  const value = money(row.valor), consume = row.consome != null ? `consome ${money(row.consome)}` : '';
  return {
    capacity: row.pessoas || place.capacity,
    row,
    price: { state: 'ok', value, consume, text: consume ? `${value} · ${consume}` : value, aria: consume ? `${value}, ${consume}` : value },
  };
}

// etiqueta de valor de um lugar no mapa ("R$ 1,5 mil"), ou '' quando não há o que mostrar: sem noite, noite sem tabela,
// tabela sem mesas e lounges (noites normais: lugares: []) ou lugar fora da tabela (consulte a casa)
export function placeTag(night, place, opts) {
  const row = night?.table?.lugares?.length ? rowFor(night, place) : null;
  return row && row.valor != null ? shortMoney(row.valor, opts) : '';
}

// capacidade de uma categoria na noite (legenda e títulos da lista): a da tabela, se todos os lugares dela concordam
export function kindCapacity(night, kind, places, fallback) {
  const caps = new Set(places.filter((p) => p.kind === kind).map((p) => placeTerms(night, p).capacity));
  return caps.size === 1 ? [...caps][0] : fallback;
}

// linhas da tabela da noite prontas para a tela, na ordem do PDF da casa (do mais barato ao mais caro)
export function tableRows(night, venue) {
  const byId = new Map(venue.places.map((p) => [p.id, p]));
  return (night?.table?.lugares || []).map((r, i) => {
    const ids = r.lugares ? r.lugares.filter((id) => byId.has(id)) : venue.places.filter((p) => p.kind === r.tipo).map((p) => p.id);
    const kind = r.tipo || byId.get((r.lugares || []).find((id) => byId.has(id)))?.kind;
    const nums = (r.lugares || []).map((id) => byId.get(id)?.number ?? Number(id.replace(/\D/g, '')));
    const value = money(r.valor), consume = r.consome != null ? `consome ${money(r.consome)}` : '';
    return {
      index: i, label: r.rotulo, people: r.pessoas, kind, ids,
      color: venue.categories[kind]?.color || '#fff',
      what: r.pessoas ? `${r.rotulo} · ${r.pessoas} pessoas` : r.rotulo,       // "Lounge · 10 pessoas"
      numbers: nums.length ? `${plural(r.rotulo, nums.length)} ${ranges(nums)}` : '', // "Lounges 23 a 31"
      value, consume,
      chip: `${plural(r.rotulo, Math.max(ids.length, 1))} ${value}`,           // "Lounges R$ 3.000"
    };
  });
}

// ── agenda ─────────────────────────────────────────────────────────────
// maps: ids dos mapas existentes (noite com mapa desconhecido usa o padrão, defaultMap)
export function createAgenda(data, { maps = null, defaultMap = null } = {}) {
  const tabelas = data.tabelas || {};
  const normal = data.normal || { titulo: 'Noite Vila JK', subtitulo: '' };
  const nights = (data.noites || [])
    .filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.data || ''))
    .map((n) => {
      const show = n.show || '';
      return {
        date: n.data, ...parseDate(n.data),
        map: maps && defaultMap && !maps.includes(n.mapa) ? defaultMap : n.mapa || defaultMap,
        show, title: show || n.atracao || normal.titulo, subtitle: show ? '' : normal.subtitulo,
        table: (n.tabela && tabelas[n.tabela]) || null,
        until: `${nextDay(n.data)}T${VIRADA}`, // some da agenda a partir daqui (relógio de São Paulo)
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const byDate = new Map(nights.map((n) => [n.date, n]));

  // noites que ainda não passaram ("agora" injetável para teste)
  const visible = (now = new Date()) => { const t = clockSP(now); return nights.filter((n) => t < n.until); };
  // a noite dessa data, se ela ainda está na agenda (links diretos: noite que já passou é ignorada)
  const current = (date, now = new Date()) => { const n = byDate.get(date); return n && clockSP(now) < n.until ? n : null; };
  const find = (date) => byDate.get(date) || null;

  return { nights, visible, current, find, aviso: data.aviso || '' };
}
