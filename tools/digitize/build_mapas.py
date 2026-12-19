#!/usr/bin/env python3
"""Digitaliza os outros mapas impressos da casa -> src/data/mapas.json.

A casa em 3D (paredes, palco, camarotes, bares, escadas) é a mesma em todos os mapas e vem do Mapa Standard 1
(build_venue.py -> src/data/venue.json). Cada mapa muda só a distribuição dos lugares. Aqui cada mapa vira:

  keep: lugares do Standard 1 que ficam iguais (mesmo número, mesmo tipo, mesmo lugar)
  add:  lugares novos ou que mudaram (posição, tipo ou formato)
  categories: legenda do mapa (no Show 3 as mesas são de 8 e de 5 pessoas; Standard 2 e Show 3 têm sofás)

Os mapas Standard 2 e Show 3 foram desenhados 78 px para a esquerda e com a área à direita do bar central mais
larga do que a casa (parede em x=1546 em vez de 1466 no desenho). Os lugares dessa área (sofás 32–38, mesas 86–98)
têm o centro levado para dentro da área real (x de 1112–1546 -> 1190–1466 nos pixels do Standard 1) e ficam 15%
menores, para caberem com folga.

Uso:  python3 tools/digitize/build_mapas.py [--overlay pasta]
Requer: opencv-python-headless, numpy
"""
import json, math, os, sys
import cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_venue as B

DOCS = os.path.join(B.ROOT, 'docs', 'mapas')
OUT = os.path.join(B.ROOT, 'src', 'data', 'mapas.json')

SOFA = dict(label='Sofá', capacity=10, color='#48BCC4', rgb=(72, 189, 196), tol=35)
CATS_SOFA = {k: v for k, v in list(B.CATEGORIES.items())[:3]} | {'sofa': SOFA} | {k: v for k, v in list(B.CATEGORIES.items())[3:]}
CATS_SHOW = CATS_SOFA | {'mesa6': CATS_SOFA['mesa6'] | {'capacity': 8}, 'mesa4': CATS_SOFA['mesa4'] | {'capacity': 5}}

def shifted(dx, drop=()):
    """Rótulos do Standard 1 deslocados dx px, sem os (tipo, número) de drop."""
    return {k: {(x + dx, y): n for (x, y), n in v.items() if (k, n) not in drop} for k, v in B.LABELS.items()}

def merged(base, add):
    out = {k: dict(v) for k, v in base.items()}
    for k, v in add.items(): out.setdefault(k, {}).update(v)
    return out

# ---------------------------------------------------------------- Standard 3: o Standard 1 sem as mesas 86–90
STD3 = shifted(0, drop={('mesa6', 86), ('mesa6', 88), ('mesa6', 90), ('mesa4', 87), ('mesa4', 89)})

# ---------------------------------------------------------------- Standard 2 (pixels da própria imagem)
# área à direita do bar: lounges 32–36 viram sofás 32–38 e as mesas 86–98 se espalham entre eles
WIDE_DROP = {('lounge10', n) for n in range(32, 37)} | {('mesa6', 86), ('mesa6', 88), ('mesa6', 90), ('mesa4', 87), ('mesa4', 89)}
WIDE_ZONE = {
    'sofa': {(1286, 460): 38, (1428, 460): 37, (1497, 528): 36, (1497, 657): 35, (1497, 778): 34, (1286, 856): 32, (1428, 856): 33},
    'mesa6': {(1218, 536): 90, (1218, 657): 88, (1218, 779): 86},
    'mesa4': {(1219, 596): 89, (1218, 718): 87, (1297, 596): 93, (1297, 718): 92, (1357, 457): 94, (1357, 596): 95,
              (1357, 718): 96, (1357, 853): 91, (1417, 596): 98, (1417, 718): 97},
}
STD2 = merged(shifted(-78, drop=WIDE_DROP), WIDE_ZONE)

# ---------------------------------------------------------------- Show 3 = Standard 2 com a pista refeita
# sai o lounge 20; 18 e 19 ficam deitados; saem os lounges 27 e 28 (entram as mesas 101–104); as mesas 53–57 vão
# para a beira do camarote, 58–61 viram uma coluna ao lado dos lounges 18/19; 61 e 68 passam a ser mesas redondas
SHOW_DROP = WIDE_DROP | {('lounge10', n) for n in (18, 19, 20, 27, 28)} | {('mesa6', 61), ('mesa6', 68)} \
    | {('mesa4', n) for n in (52, 53, 54, 55, 56, 57, 58, 59, 60, 67, 71, 72)}
SHOW3 = merged(shifted(-78, drop=SHOW_DROP), merged(WIDE_ZONE, {
    'lounge10': {(552, 622): 19, (551, 692): 18},
    'mesa4': {(374, 517): 53, (416, 501): 54, (458, 486): 55, (500, 472): 56, (542, 458): 57,
              (485, 591): 58, (483, 635): 59, (483, 679): 60, (483, 723): 61, (551, 569): 67, (630, 569): 68,
              (675, 569): 71, (576, 746): 72, (402, 818): 52,
              (689, 903): 101, (735, 903): 102, (781, 903): 103, (826, 903): 104},
}))

def wide_xf(kind, number, x, y):
    """Pixels do Standard 2 / Show 3 -> pixels do Standard 1 (e escala da forma)."""
    if kind == 'sofa' or (kind in ('mesa6', 'mesa4') and 86 <= number <= 98):
        a0, a1, b0, b1 = 1112, 1546, 1190, 1466
        return b0 + (x - a0) * (b1 - b0) / (a1 - a0), y, 0.85
    return x + 78, y, 1.0

MAPS = [
    dict(id='standard-2', name='Mapa Standard 2', src='standard-2.jpg', labels=STD2, cats=CATS_SOFA, xf=wide_xf, legend_x=1000),
    dict(id='standard-3', name='Mapa Standard 3', src='standard-3.jpg', labels=STD3, cats=B.CATEGORIES, xf=None, legend_x=1085),
    dict(id='show-3', name='Mapa Show 3', src='show-3.jpg', labels=SHOW3, cats=CATS_SHOW, xf=wide_xf, legend_x=1000),
]

def same(p, q, tol=0.3):
    """Mesmo lugar do Standard 1? (número, tipo, formato e posição; tamanhos com folga do JPEG)"""
    if p['kind'] != q['kind'] or p['shape'] != q['shape'] or math.hypot(p['x'] - q['x'], p['z'] - q['z']) > tol: return False
    if p['shape'] == 'rect': return abs(p['w'] - q['w']) < 0.3 and abs(p['d'] - q['d']) < 0.3 and abs(p['rot'] - q['rot']) < 0.1
    return True

def footprint(p):
    if p['shape'] == 'circle': return (p['x'] - p['r'], p['z'] - p['r'], p['x'] + p['r'], p['z'] + p['r'])
    xs, zs = [v[0] for v in p['poly']], [v[1] for v in p['poly']]
    return (min(xs), min(zs), max(xs), max(zs))

def main():
    venue = json.load(open(B.OUT, encoding='utf-8'))
    base = {p['id']: p for p in venue['places']}
    out = dict(default='standard-1', maps=[dict(id='standard-1', name=venue['meta']['map'])])
    report = []
    for mp in MAPS:
        bgr = cv2.imread(os.path.join(DOCS, mp['src']))
        if bgr is None: sys.exit('não achei ' + mp['src'])
        places = B.digitize(bgr, mp['labels'], cats=mp['cats'], xf=mp['xf'], legend_x=mp['legend_x'])
        keep, add = [], []
        for p in places:
            q = base.get(p['id'])
            if q and same(p, q): keep.append(p['id'])
            else: add.append(p)
        # nenhum lugar novo pode encostar em outro (caixas com 10 cm de folga)
        fp = {p['id']: footprint(p) for p in places}
        for i, a in enumerate(places):
            if a['id'] not in {q['id'] for q in add}: continue
            for b in places:
                if b is a: continue
                A, C = fp[a['id']], fp[b['id']]
                if a['shape'] == 'circle' and b['shape'] == 'circle':
                    gap = math.hypot(a['x'] - b['x'], a['z'] - b['z']) - a['r'] - b['r']
                else:
                    gap = max(C[0] - A[2], A[0] - C[2], C[1] - A[3], A[1] - C[3])
                if gap < 0.1 and a['level'] == b['level']: report.append(f"{mp['id']}: {a['id']} encosta em {b['id']} (folga {gap:.2f} m)")
        cats = {k: dict(label=v['label'], capacity=v['capacity'], color=v['color']) for k, v in mp['cats'].items()}
        out['maps'].append(dict(id=mp['id'], name=mp['name'], categories=cats, keep=keep, add=add))
        from collections import Counter
        cap = sum(cats[p['kind']]['capacity'] for p in places)
        print(f"{mp['id']}: {len(places)} lugares {dict(Counter(p['kind'] for p in places))} capacidade {cap} | iguais ao Standard 1: {len(keep)}, novos/mudados: {len(add)}")
    for r in report: print('AVISO', r)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('->', os.path.relpath(OUT, B.ROOT), os.path.getsize(OUT), 'bytes')

    if '--overlay' in sys.argv:
        d = sys.argv[sys.argv.index('--overlay') + 1]; os.makedirs(d, exist_ok=True)
        src = cv2.imread(B.SRC); S = 2
        cols = {'suite': (160, 80, 0), 'lounge15': (0, 60, 200), 'lounge10': (120, 0, 90), 'sofa': (160, 140, 0), 'mesa6': (0, 110, 0), 'mesa4': (120, 0, 200)}
        def px(p): return (int(round((p[0] / B.SCALE + B.ORIGIN[0]) * S)), int(round((p[1] / B.SCALE + B.ORIGIN[1]) * S)))
        for m in out['maps'][1:]:
            vis = cv2.resize(src, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
            vis = (vis * 0.25 + 255 * 0.75).astype('uint8')
            cv2.polylines(vis, [__import__('numpy').array([px(q) for q in venue['outline']], 'int32')], True, (0, 0, 0), 3)
            for pl in venue['platforms']: cv2.polylines(vis, [__import__('numpy').array([px(q) for q in pl['poly']], 'int32')], True, (200, 120, 0), 2)
            ps = [base[i] for i in m['keep']] + m['add']
            for p in ps:
                col = cols[p['kind']] if p in m['add'] else (170, 170, 170)
                if p['shape'] == 'circle': cv2.circle(vis, px((p['x'], p['z'])), int(round(p['r'] / B.SCALE * S)), col, 2)
                else: cv2.polylines(vis, [__import__('numpy').array([px(q) for q in p['poly']], 'int32')], True, col, 2)
                c = px((p['x'], p['z']))
                cv2.putText(vis, p['id'], (c[0] - 18, c[1] + 6), cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2, cv2.LINE_AA)
            cv2.putText(vis, m['name'], (60, 2100), cv2.FONT_HERSHEY_SIMPLEX, 2, (0, 0, 0), 4, cv2.LINE_AA)
            f = os.path.join(d, m['id'] + '.png'); cv2.imwrite(f, vis); print('overlay:', f)

if __name__ == '__main__':
    main()
