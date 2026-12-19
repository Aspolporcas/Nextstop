"""Atlas das costas das camisetas da casa (foto enviada pelo cliente: docs/camisetas/camisetas.jpg).

Recorta o tronco de cada camiseta (entre as axilas, de logo abaixo da gola até a barra) e junta os quatro
lado a lado em src/world/camisetas.jpg (4 quadros de 256×336). A frente (tecido liso + logo no peito) é
desenhada no navegador, em src/world/pessoa.js.

    python3 tools/digitize/camisetas.py [--sheet saida.jpg]
"""
import sys
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'docs/camisetas/camisetas.jpg'
OUT = ROOT / 'src/world/camisetas.jpg'
TW, TH = 256, 336
# (x0, y0, x1, y1) em px da foto 1170×1071, na ordem usada pelo shader (0..3)
BOXES = [
    (152, 80, 474, 510),    # 0 preta "15 years ruling the night"
    (684, 82, 1004, 508),   # 1 creme "after hours rules"
    (160, 602, 482, 1026),  # 2 preta "you might be drunk"
    (674, 606, 998, 1028),  # 3 branca "where is the after party"
]


def main():
    im = Image.open(SRC).convert('RGB')
    atlas = Image.new('RGB', (TW * len(BOXES), TH))
    for k, b in enumerate(BOXES):
        tile = im.crop(b).resize((TW, TH), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
        atlas.paste(tile, (k * TW, 0))
    atlas.save(OUT, quality=80, optimize=True, progressive=False)
    print(f'{OUT.relative_to(ROOT)}: {atlas.size[0]}×{atlas.size[1]}, {OUT.stat().st_size} bytes')
    if '--sheet' in sys.argv:
        atlas.resize((atlas.size[0] * 2, atlas.size[1] * 2), Image.NEAREST).save(sys.argv[sys.argv.index('--sheet') + 1], quality=90)


if __name__ == '__main__':
    main()
