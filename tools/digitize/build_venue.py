#!/usr/bin/env python3
"""Digitaliza docs/mapa-original.png -> src/data/venue.json.

Segmenta o mapa por cor (cada categoria tem uma cor na legenda), extrai o
contorno de cada lugar e converte de pixels para metros. Os números de cada
lugar vêm da tabela LABELS (lidos do mapa e conferidos visualmente).

Uso:  python3 tools/digitize/build_venue.py [--overlay saida.png]
Requer: opencv-python-headless, numpy
"""
import json, math, sys, os
import numpy as np, cv2

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'docs', 'mapa-original.png')
OUT = os.path.join(ROOT, 'src', 'data', 'venue.json')

SCALE = 0.05            # metros por pixel (lounge de 10 pessoas ~ 3,9 x 2,2 m)
ORIGIN = (823.0, 556.0)  # pixel que vira (0,0): centro do prédio

CATEGORIES = {
    'suite':    dict(label='Suíte',  capacity=20, color='#0E71B6', rgb=(14, 113, 182), tol=35),
    'lounge15': dict(label='Lounge', capacity=15, color='#EB5C1C', rgb=(235, 92, 28), tol=40),
    'lounge10': dict(label='Lounge', capacity=10, color='#63277F', rgb=(99, 39, 129), tol=30),
    'mesa6':    dict(label='Mesa',   capacity=6,  color='#2DAA64', rgb=(45, 170, 100), tol=40),
    'mesa4':    dict(label='Mesa',   capacity=4,  color='#E4007D', rgb=(228, 0, 125), tol=40),
}

# (x, y) aproximado do centro em pixels -> número impresso no mapa
LABELS = {
    'suite': {(296, 405): 1},
    'lounge15': {(319, 486): 2, (385, 818): 17},
    'lounge10': {
        (413, 432): 3, (504, 391): 4, (591, 355): 5, (682, 328): 6, (768, 328): 7, (852, 327): 8,
        (934, 328): 9, (1159, 352): 10, (465, 240): 11, (701, 215): 12, (810, 215): 13,
        (401, 558): 14, (401, 652): 15, (401, 746): 16, (584, 771): 18, (584, 675): 19,
        (584, 578): 20, (730, 692): 21, (730, 622): 22, (847, 410): 23, (865, 592): 24,
        (865, 653): 25, (865, 714): 26, (792, 897): 27, (892, 897): 28, (950, 746): 29,
        (950, 650): 30, (950, 553): 31, (1371, 850): 32, (1371, 753): 33, (1371, 657): 34,
        (1371, 560): 35, (1371, 464): 36,
    },
    'mesa6': {
        (397, 290): 41, (235, 941): 48, (376, 907): 51, (541, 960): 61, (588, 906): 62,
        (668, 960): 65, (686, 905): 66, (625, 464): 68, (710, 746): 69, (837, 842): 74,
        (895, 805): 75, (1297, 779): 86, (1297, 657): 88, (1297, 536): 90,
    },
    'mesa4': {
        (567, 163): 42, (617, 216): 43, (894, 216): 44, (939, 216): 45, (983, 216): 46,
        (1028, 216): 47, (228, 868): 49, (297, 846): 50, (480, 774): 52, (452, 738): 53,
        (452, 694): 54, (452, 650): 55, (452, 606): 56, (452, 562): 57, (452, 517): 58,
        (494, 501): 59, (536, 486): 60, (614, 865): 63, (660, 865): 64, (584, 510): 67,
        (764, 746): 70, (708, 569): 71, (753, 569): 72, (787, 841): 73, (803, 527): 76,
        (848, 527): 77, (894, 527): 78, (950, 483): 79, (932, 414): 80, (1027, 903): 81,
        (1073, 903): 82, (1119, 903): 83, (1164, 903): 84, (1209, 903): 85, (1297, 718): 87,
        (1297, 596): 89,
    },
}

# Níveis (ALTURAS SÃO SUPOSIÇÃO: o mapa é 2D e só indica as escadas)
LEVELS = [
    dict(id='pista',    label='Pista',    h=0.0),
    dict(id='camarote', label='Camarote', h=1.2),
    dict(id='mezanino', label='Mezanino', h=2.4),
]
LEVEL_OF = {('suite', 1): 'mezanino', ('lounge10', 11): 'mezanino', ('lounge10', 12): 'mezanino',
            ('lounge10', 13): 'mezanino'}
for n in range(41, 48): LEVEL_OF[('mesa6' if n == 41 else 'mesa4', n)] = 'mezanino'
for n in range(2, 11): LEVEL_OF[('lounge15' if n == 2 else 'lounge10', n)] = 'camarote'

# --- elementos fixos medidos no mapa (pixels) ---------------------------------
OUTER_ARC = [(180, 505), (209, 455), (254, 389), (303, 326), (347, 276), (389, 236), (450, 189),
             (497, 160), (550, 134), (596, 117)]
OUTLINE = OUTER_ARC + [(1075, 117), (1075, 315), (1304, 315), (1304, 388), (1465, 388), (1465, 955),
                       (1327, 955), (1307, 929), (731, 929), (731, 995), (181, 995)]
MID_ARC = [(260, 507), (288, 472), (320, 438), (343, 416), (362, 402), (368, 395), (420, 358),
           (454, 339), (459, 336), (472, 328), (514, 309), (548, 298), (553, 295), (605, 280),
           (636, 275), (640, 269)]
FRONT_EDGE = [(640, 388), (636, 385), (607, 385), (605, 387), (604, 433), (571, 444), (553, 450),
              (548, 452), (485, 475), (460, 482), (455, 484), (382, 511), (368, 514), (362, 517),
              (291, 542), (260, 541)]
PLATFORMS = [
    dict(id='camarote-arco', level='camarote', poly=MID_ARC + [(975, 269), (975, 388)] + FRONT_EDGE),
    dict(id='camarote-lounge10', level='camarote', poly=[(1076, 316), (1304, 316), (1304, 388), (1076, 388)]),
    dict(id='mezanino', level='mezanino',
         poly=OUTER_ARC + [(1075, 117), (1075, 269)] + MID_ARC[::-1] + [(181, 505)]),
    # Lounge 17 fica num patamar elevado com escada ao lado (vídeo do cliente, IMG_4178): o retângulo do lounge no
    # mapa + 10 cm, com uma faixa de chegada de 1,1 m no lado leste (o braço do sofá em U fica colado na borda).
    # Altura estimada pelo vídeo (0,85 m = 5 degraus); continua no filtro "Pista".
    dict(id='deck-l17', level='pista', h=0.85, poly=[(347, 796), (444, 796), (444, 840), (347, 840)]),
]
STAGE = [(344, 526), (335, 528), (330, 531), (301, 540), (293, 544), (181, 544), (181, 788), (364, 787),
         (369, 756), (372, 715), (371, 644), (369, 622), (362, 581), (356, 558)]
STAGE_FOCUS = (372, 657)          # centro da boca de cena
RING = dict(c=(434.4, 664.2), r_in=265.5, r_out=281.5)  # anel circular desenhado na pista
BARS = [
    # bar do mezanino no tamanho da maquete do arquiteto (cliente): ~9 m, com a ponta leste colada na saída norte, como
    # no mapa; o mapa impresso desenha o balcão até x 599 (15 m)
    dict(id='bar-topo', label='Bar', level='mezanino', rect=(718, 118, 180, 47)),
    dict(id='bar-central', label='Bar central', level='pista', rect=(1044, 507, 146, 301), island=(1062, 525, 110, 265)),
    dict(id='bar-fundo', label='Bar', level='pista', rect=(241, 994, 158, 33), note='nicho para fora da parede sul'),
]
EXITS = [
    dict(id='saida-norte', label='Saída · Fumódromo', level='mezanino', rect=(899, 120, 173, 45), dir=(0, -1)),
    dict(id='saida-oeste', label='Saída · Fumódromo', level='pista', rect=(134, 820, 46, 176), dir=(-1, 0), note='fora da parede oeste'),
]
STAIRS = [
    dict(id='escada-a', rect=(977, 269, 95, 118), **{'from': 'pista', 'to': 'mezanino'}, up=(0, -1)),
    # escada-b DESCE: leva ao banheiro do subsolo (informado pelo cliente). 'up' aponta para o lado em que ela desce.
    dict(id='escada-b', rect=(609, 390, 101, 44), **{'from': 'pista', 'to': 'subsolo'}, up=(-1, 0), down=2.6, ref='camarote'),
    # escada do patamar do Lounge 17: no canto sudeste, desce para o lado do bar da pista (no vídeo o corrimão aparece
    # à esquerda de quem olha o bar); sobe para o norte até a faixa de chegada. h1 = altura do patamar.
    # (a leste não cabe: no Show 3 a mesa 52 fica ali)
    dict(id='escada-l17', rect=(422, 840, 22, 30), **{'from': 'pista', 'to': 'deck-l17'}, h1=0.85, up=(0, -1)),
]
BLOCKS = [
    dict(id='apoio', label='Apoio', level='camarote', rect=(1248, 319, 53, 68)),
    dict(id='bastidor', label='Bastidor', level='pista', rect=(181, 505, 76, 40)),
]

def m(v): return round(float(v) * SCALE, 2)
def pt(p): return [m(p[0] - ORIGIN[0]), m(p[1] - ORIGIN[1])]
def poly(ps): return [pt(p) for p in ps]
def rect(r):
    x, y, w, h = r
    return dict(x=m(x + w / 2 - ORIGIN[0]), z=m(y + h / 2 - ORIGIN[1]), w=m(w), d=m(h))

ORDER = {'suite': 0, 'lounge15': 1, 'lounge10': 1, 'sofa': 1, 'mesa6': 2, 'mesa4': 2}
PREFIX = {'suite': 'S', 'lounge15': 'L', 'lounge10': 'L', 'sofa': 'F', 'mesa6': 'M', 'mesa4': 'M'}  # F = soFá

def digitize(bgr, labels, cats=CATEGORIES, xf=None, legend_x=1085, level_of=LEVEL_OF):
    """Segmenta um mapa impresso e devolve os lugares em metros.

    labels: {tipo: {(x, y) em pixels da imagem: número}}. xf(tipo, número, x, y) -> (x, y, escala) leva o centro do
    lugar para os pixels do Mapa Standard 1 (a casa em 3D) e diz quanto encolher a forma; None = identidade."""
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.int32)
    focus = pt(STAGE_FOCUS)
    places = []
    for kind, lab in labels.items():
        cat = cats[kind]
        mask = ((np.abs(rgb - np.array(cat['rgb'])).max(axis=2) <= cat['tol']).astype(np.uint8)) * 255
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        todo = dict(lab)
        for c in cnts:
            area = cv2.contourArea(c)
            if area < 250: continue
            M = cv2.moments(c); cx, cy = M['m10'] / M['m00'], M['m01'] / M['m00']
            if cx > legend_x and cy < 300 and area < 700: continue           # bolinhas da legenda
            key = min(todo, key=lambda k: math.hypot(k[0] - cx, k[1] - cy), default=None)
            if key is None or math.hypot(key[0] - cx, key[1] - cy) > 8:
                sys.exit(f'forma {kind} sem rótulo em ({cx:.0f},{cy:.0f}) area={area:.0f}')
            number = todo.pop(key)
            # leva a forma para os pixels do Standard 1: centro transformado, forma encolhida em volta dele
            tx, ty, sc = xf(kind, number, cx, cy) if xf else (cx, cy, 1.0)
            T = lambda q: ((q[0] - cx) * sc + tx, (q[1] - cy) * sc + ty)
            (rcx, rcy), (rw, rh), _ = cv2.minAreaRect(c)
            fill = area / max(rw * rh, 1)
            p = dict(id=PREFIX[kind] + str(number),
                     kind=kind, number=number, name=f"{cat['label']} {number}", capacity=cat['capacity'],
                     level=level_of.get((kind, number), 'pista'))
            if kind == 'mesa4':
                (ex, ey), er = cv2.minEnclosingCircle(c)
                ex, ey = T((ex, ey))
                p.update(shape='circle', x=m(ex - ORIGIN[0]), z=m(ey - ORIGIN[1]), r=m(er * sc))
            elif fill > 0.9 or number == 66:
                # retângulo (o 66 é parcialmente coberto pela mesa 64 no desenho: usa a caixa envolvente)
                box = cv2.boxPoints(cv2.minAreaRect(c)) if number != 66 else None
                if box is None:
                    x, y, w, h = cv2.boundingRect(c); box = np.array([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], float)
                box = np.array([T(q) for q in box], float)
                e1, e2 = box[1] - box[0], box[2] - box[1]
                if np.hypot(*e1) < np.hypot(*e2): e1, e2 = e2, e1
                rot = math.atan2(e1[1], e1[0])
                if rot > math.pi / 2 - 1e-6: rot -= math.pi
                if rot <= -math.pi / 2 - 1e-6: rot += math.pi
                if abs(rot) < 0.03: rot = 0.0
                if abs(abs(rot) - math.pi / 2) < 0.03: rot = round(math.pi / 2, 4)
                ctr = box.mean(axis=0)
                p.update(shape='rect', x=m(ctr[0] - ORIGIN[0]), z=m(ctr[1] - ORIGIN[1]),
                         w=m(np.hypot(*e1)), d=m(np.hypot(*e2)), rot=round(rot, 4), poly=poly(box))
            else:
                ap = cv2.approxPolyDP(c, 1.2, True).reshape(-1, 2)
                gx, gy = T((cx, cy))
                p.update(shape='poly', x=m(gx - ORIGIN[0]), z=m(gy - ORIGIN[1]), poly=poly([T(q) for q in ap]))
            # cliente: as mesas 44–47 ficam encostadas na parede do fumódromo (não no meio do mezanino)
            _mv = {'M44': 5.75, 'M45': 6.6, 'M46': 7.45, 'M47': 8.3}
            if p.get('id') in _mv: p['x'], p['z'], p['r'] = _mv[p['id']], -20.75, 0.5
            _lab = {'M44': 3.58, 'M45': 5.81, 'M46': 8.04, 'M47': 10.29}  # no mapa de cima os números ficam espaçados como no mapa impresso
            if p.get('id') in _lab: p['mapOff'] = [round(_lab[p['id']] - p['x'], 2), 1.15]
            dx, dz = focus[0] - p['x'], focus[1] - p['z']
            p['stageDist'] = round(math.hypot(dx, dz), 1)
            p['face'] = round(math.atan2(dz, dx), 4)      # direção (rad, plano x-z) olhando para o palco
            places.append(p)
        if todo: sys.exit(f'{kind}: rótulos sem forma: {todo}')
    places.sort(key=lambda p: (ORDER[p['kind']], p['number']))
    return places

def main():
    bgr = cv2.imread(SRC)
    if bgr is None: sys.exit('não achei ' + SRC)
    places = digitize(bgr, LABELS)
    focus = pt(STAGE_FOCUS)

    def with_rect(items):
        out = []
        for it in items:
            o = {k: v for k, v in it.items() if k not in ('rect', 'island')}
            o.update(rect(it['rect']))
            if 'island' in it: o['island'] = rect(it['island'])
            out.append(o)
        return out
    venue = dict(
        meta=dict(name='Vila JK', map='Mapa Standard 1', units='m', scale=SCALE,
                  axes='x: direita do mapa, z: para baixo no mapa (palco fica em -x). Em three.js use (x, altura, z).',
                  note='rot/face são ângulos atan2(dz, dx) no plano x-z; em three.js rotation.y = -rot. '
                       'Alturas dos níveis são suposição (o mapa é 2D).'),
        categories={k: dict(label=v['label'], capacity=v['capacity'], color=v['color']) for k, v in CATEGORIES.items()},
        levels=LEVELS,
        outline=poly(OUTLINE),
        platforms=[dict(id=p['id'], level=p['level'], **({'h': p['h']} if 'h' in p else {}), poly=poly(p['poly'])) for p in PLATFORMS],
        stage=dict(poly=poly(STAGE), focus=focus, h=1.5),
        ring=dict(x=pt(RING['c'])[0], z=pt(RING['c'])[1], rIn=m(RING['r_in']), rOut=m(RING['r_out'])),
        bars=with_rect(BARS), exits=with_rect(EXITS), stairs=with_rect(STAIRS), blocks=with_rect(BLOCKS),
        places=places,
        # pilares do salão (vídeo da casa funcionando): na borda do teto retrátil, alinhados com as pontas do palco
        pillars=[dict(x=-7.0, z=-0.34, w=0.7), dict(x=-7.0, z=11.16, w=0.7)],
    )
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(venue, f, ensure_ascii=False, indent=1)
    from collections import Counter
    print('lugares:', len(places), dict(Counter(p['kind'] for p in places)),
          'capacidade total:', sum(p['capacity'] for p in places))

    if '--overlay' in sys.argv:
        out_png = sys.argv[sys.argv.index('--overlay') + 1]
        S = 2
        vis = cv2.resize(bgr, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
        vis = (vis * 0.45 + 255 * 0.55).astype(np.uint8)
        def px(p): return (int(round((p[0] / SCALE + ORIGIN[0]) * S)), int(round((p[1] / SCALE + ORIGIN[1]) * S)))
        def draw_poly(ps, col, t=2): cv2.polylines(vis, [np.array([px(p) for p in ps], np.int32)], True, col, t)
        def rect_poly(r): return [[r['x'] - r['w'] / 2, r['z'] - r['d'] / 2], [r['x'] + r['w'] / 2, r['z'] - r['d'] / 2],
                                  [r['x'] + r['w'] / 2, r['z'] + r['d'] / 2], [r['x'] - r['w'] / 2, r['z'] + r['d'] / 2]]
        draw_poly(venue['outline'], (0, 0, 0), 3)
        for pf in venue['platforms']: draw_poly(pf['poly'], (200, 120, 0) if pf['level'] == 'camarote' else (0, 140, 200), 2)
        draw_poly(venue['stage']['poly'], (0, 0, 255), 2)
        for grp, col in (('bars', (0, 0, 255)), ('exits', (0, 0, 200)), ('stairs', (90, 90, 90)), ('blocks', (90, 90, 90))):
            for it in venue[grp]:
                draw_poly(rect_poly(it), col, 2)
                cv2.putText(vis, it['id'], px((it['x'] - it['w'] / 2, it['z'])), cv2.FONT_HERSHEY_SIMPLEX, 0.5, col, 1, cv2.LINE_AA)
        rg = venue['ring']
        for r in (rg['rIn'], rg['rOut']): cv2.circle(vis, px((rg['x'], rg['z'])), int(round(r / SCALE * S)), (255, 0, 255), 1)
        cols = {'suite': (160, 80, 0), 'lounge15': (0, 60, 200), 'lounge10': (120, 0, 90), 'mesa6': (0, 110, 0), 'mesa4': (120, 0, 200)}
        for p in places:
            col = cols[p['kind']]
            if p['shape'] == 'circle': cv2.circle(vis, px((p['x'], p['z'])), int(round(p['r'] / SCALE * S)), col, 2)
            else: draw_poly(p['poly'], col, 2)
            c = px((p['x'], p['z']))
            tip = px((p['x'] + 0.9 * math.cos(p['face']), p['z'] + 0.9 * math.sin(p['face'])))
            cv2.arrowedLine(vis, c, tip, (0, 0, 0), 1, tipLength=0.4)
            txt = p['id']
            (tw, th), _ = cv2.getTextSize(txt, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
            org = (c[0] - tw // 2, c[1] - 22)
            cv2.rectangle(vis, (org[0] - 2, org[1] - th - 2), (org[0] + tw + 2, org[1] + 3), (255, 255, 255), -1)
            cv2.putText(vis, txt, org, cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2, cv2.LINE_AA)
        cv2.imwrite(out_png, vis)
        print('overlay:', out_png)

if __name__ == '__main__':
    main()
