"""Génère les icônes PNG de la PWA (web/static/icons) sans dépendance : zlib et struct suffisent.

  uv run python infra/make_icons.py

Marque : carré arrondi à dégradé conique (bleu, violet, cyan) sur fond nuit, avec un reflet en haut, comme le
logo de la web app. Les icônes « maskable » gardent le motif dans la zone de sécurité (80 % centraux).
"""

import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web" / "static" / "icons"
BG = (7, 11, 24)
STOPS = [(0.0, (10, 132, 255)), (0.33, (191, 90, 242)), (0.66, (100, 210, 255)), (1.0, (10, 132, 255))]


def png(path: Path, size: int, pixels: bytearray) -> None:
    raw = b"".join(b"\x00" + bytes(pixels[y * size * 4 : (y + 1) * size * 4]) for y in range(size))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def gradient(t: float) -> tuple[float, float, float]:
    for (a, ca), (b, cb) in zip(STOPS, STOPS[1:], strict=False):
        if a <= t <= b:
            k = (t - a) / (b - a)
            return tuple(ca[i] + (cb[i] - ca[i]) * k for i in range(3))  # type: ignore[return-value]
    return STOPS[-1][1]


def inside_rounded(x: float, y: float, half: float, radius: float) -> float:
    """Couverture (0 à 1) d'un carré arrondi centré, avec un léger anticrénelage."""
    dx, dy = max(abs(x) - (half - radius), 0), max(abs(y) - (half - radius), 0)
    dist = math.hypot(dx, dy) - radius
    return max(0.0, min(1.0, 0.5 - dist))


def icon(size: int, mark_ratio: float, rounded_bg: bool) -> bytearray:
    px = bytearray(size * size * 4)
    c = size / 2
    half = size * mark_ratio / 2
    radius = half * 0.36
    bg_radius = size * 0.22
    for y in range(size):
        for x in range(size):
            fx, fy = x + 0.5 - c, y + 0.5 - c
            alpha_bg = inside_rounded(fx, fy, c, bg_radius) if rounded_bg else 1.0
            r, g, b = BG
            cover = inside_rounded(fx, fy, half, radius)
            if cover:
                angle = (math.atan2(fy, fx) + math.pi * 7 / 6) % (2 * math.pi) / (2 * math.pi)
                gr, gg, gb = gradient(angle)
                shine = max(0.0, 1 - (fy + half) / (half * 0.9)) * 0.35  # reflet spéculaire en haut
                gr, gg, gb = (v + (255 - v) * shine for v in (gr, gg, gb))
                r, g, b = (BG[i] + ((gr, gg, gb)[i] - BG[i]) * cover for i in range(3))
            i = (y * size + x) * 4
            px[i : i + 4] = bytes((round(r), round(g), round(b), round(255 * alpha_bg)))
    return px


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        png(OUT / f"icon-{size}.png", size, icon(size, 0.5, rounded_bg=False))
        png(OUT / f"maskable-{size}.png", size, icon(size, 0.42, rounded_bg=False))
    png(OUT / "apple-touch-icon.png", 180, icon(180, 0.5, rounded_bg=False))
    print("icônes écrites dans", OUT)


if __name__ == "__main__":
    main()
