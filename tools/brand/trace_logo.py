#!/usr/bin/env python3
"""Vetoriza os logos da Vila JK (PNG de uma cor com transparência) em caminhos SVG.

Uso:  python3 tools/brand/trace_logo.py [--check saida.png]

Lê docs/brand/*.png (arquivos originais enviados pelo cliente) e grava
src/brand/logo.json com um caminho por logo, no formato

    { "wordmark": { "w": .., "h": .., "d": "M.. L.. Z .." }, "monogram": {...} }

O caminho usa a regra par-ímpar (fill-rule="evenodd"), então serve tanto para
<svg> no HTML quanto para `new Path2D(d)` num canvas (telão do palco em 3D).
"""
import argparse
import json
import os

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SOURCES = {
    # nome: (arquivo, ampliação antes de limiarizar)
    "wordmark": ("VilaJK_R_BRANCO_SEMBG.png", 6),
    "monogram": ("VILAJK_LOGO_REDUZIDO_BRANCO.png", 4),
}
EPS = 1.5      # tolerância da simplificação, em pixels ampliados
TARGET_H = 100  # altura do desenho em unidades do viewBox


def trace(path, up):
    im = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if im is None or im.shape[2] != 4:
        raise SystemExit(f"esperava PNG RGBA: {path}")
    alpha = im[..., 3]
    ys, xs = np.where(alpha > 8)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    pad = 2
    crop = alpha[y0 - pad:y1 + pad, x0 - pad:x1 + pad]
    big = cv2.resize(crop, None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC)
    mask = (big >= 128).astype(np.uint8)
    contours, _ = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    k = TARGET_H / ((y1 - y0) * up)
    off = pad * up
    parts, npts = [], 0
    for c in contours:
        if cv2.contourArea(c) < 6 * up * up:
            continue
        a = cv2.approxPolyDP(c, EPS, True).reshape(-1, 2).astype(np.float64)
        if len(a) < 3:
            continue
        a = (a - off + 0.5) * k
        npts += len(a)
        seg = "M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in a) + "Z"
        parts.append(seg)
    w = (x1 - x0) * up * k
    ref = mask[off:mask.shape[0] - off, off:mask.shape[1] - off] * 255
    return {"w": round(w, 2), "h": float(TARGET_H), "d": "".join(parts)}, npts, ref


def raster(logo, scale):
    """Redesenha o caminho (par-ímpar) para conferência."""
    w, h = int(round(logo["w"] * scale)), int(round(logo["h"] * scale))
    out = np.zeros((h, w), np.uint8)
    polys = []
    for seg in logo["d"].split("Z"):
        if not seg:
            continue
        pts = [tuple(map(float, p.split())) for p in seg[1:].split("L")]
        polys.append(np.round(np.array(pts) * scale * 16).astype(np.int32))
    # XOR polígono a polígono = regra par-ímpar
    for p in polys:
        layer = np.zeros_like(out)
        cv2.fillPoly(layer, [p], 255, lineType=cv2.LINE_AA, shift=4)
        out = cv2.absdiff(out, layer)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", help="grava uma imagem de conferência (original x vetor)")
    args = ap.parse_args()
    result, rows = {}, []
    for name, (fname, up) in SOURCES.items():
        logo, npts, ref = trace(os.path.join(ROOT, "docs", "brand", fname), up)
        result[name] = logo
        # conferência: redesenha o caminho na mesma resolução da máscara traçada
        r = raster(logo, ref.shape[0] / logo["h"])
        hh, ww = min(r.shape[0], ref.shape[0]), min(r.shape[1], ref.shape[1])
        a, b = r[:hh, :ww] > 127, ref[:hh, :ww] > 127
        iou = (a & b).sum() / max(1, (a | b).sum())
        print(f"{name}: {logo['w']}x{logo['h']}  pontos={npts}  bytes={len(logo['d'])}  IoU={iou:.4f}")
        if iou < 0.99:
            raise SystemExit(f"traçado de {name} divergiu do original (IoU {iou:.4f})")
        if args.check:
            rows.append(np.vstack([r[:hh, :ww], ref[:hh, :ww], cv2.absdiff(r[:hh, :ww], ref[:hh, :ww])]))
    out = os.path.join(ROOT, "src", "brand", "logo.json")
    with open(out, "w") as f:
        json.dump(result, f, separators=(",", ":"))
    print("gravado", os.path.relpath(out, ROOT), os.path.getsize(out), "bytes")
    if args.check and rows:
        wmax = max(r.shape[1] for r in rows)
        rows = [cv2.copyMakeBorder(r, 8, 8, 8, wmax - r.shape[1] + 8, cv2.BORDER_CONSTANT, value=40) for r in rows]
        cv2.imwrite(args.check, np.vstack(rows))


if __name__ == "__main__":
    main()
