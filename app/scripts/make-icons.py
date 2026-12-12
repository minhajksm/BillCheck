"""Draws the app's icon files from the bill mark in src/components/logo.tsx.

Run from app/:  python3 scripts/make-icons.py   (needs Pillow)

The mark is drawn on a 26-unit grid, the same numbers Logo uses: two ruled
lines over a marigold band, on indigo. One drawing feeds the launcher icon,
the Android adaptive layers, the splash image and the web favicon, so they
cannot drift from the mark inside the app.
"""

from pathlib import Path

from PIL import Image, ImageDraw

INDIGO = (0x2E, 0x3A, 0x8C, 255)
WHITE = (255, 255, 255, 255)
MARIGOLD = (0xF2, 0xA7, 0x1B, int(255 * 0.9))
OUT = Path(__file__).resolve().parent.parent / "assets" / "images"
SUPER = 4  # drawn 4x and scaled down, for smooth edges

# The mark's own box, on the 26-unit grid: x 5..21, y 7..21. Centred on this.
CENTRE = (13.0, 14.0)


def draw_mark(size: int, unit: float, line, band, background=None, radius_units: float = 0) -> Image.Image:
    """A `size` square with the mark centred, `unit` pixels to a grid unit."""
    big = size * SUPER
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    u = unit * SUPER
    if background is not None:
        if radius_units:
            d.rounded_rectangle([0, 0, big - 1, big - 1], radius=radius_units * u, fill=background)
        else:
            d.rectangle([0, 0, big, big], fill=background)

    def at(x: float, y: float) -> tuple[float, float]:
        return big / 2 + (x - CENTRE[0]) * u, big / 2 + (y - CENTRE[1]) * u

    for top in (7, 11):  # two ruled lines, 2 units high, 6 units in from each side
        (x0, y0), (x1, y1) = at(6, top), at(20, top + 2)
        d.rectangle([x0, y0, x1, y1], fill=line)
    # The band is translucent in the app, so it is drawn on its own layer and laid on top.
    layer = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    (x0, y0), (x1, y1) = at(5, 17), at(21, 21)
    ImageDraw.Draw(layer).rounded_rectangle([x0, y0, x1, y1], radius=2 * u, fill=band)
    img.alpha_composite(layer)
    return img.resize((size, size), Image.LANCZOS)


def save(img: Image.Image, name: str) -> None:
    img.save(OUT / name)
    print("wrote", name, img.size)


# The launcher icon, full bleed: the phone rounds the corners itself.
save(draw_mark(1024, 36, WHITE, MARIGOLD, background=INDIGO), "icon.png")

# Android adaptive icon. The phone crops to a circle or squircle, so the mark
# stays inside the middle two thirds.
save(Image.new("RGBA", (512, 512), INDIGO), "android-icon-background.png")
save(draw_mark(512, 15, WHITE, (0xF2, 0xA7, 0x1B, 255)), "android-icon-foreground.png")
mono = draw_mark(432, 13, WHITE, WHITE)
save(mono, "android-icon-monochrome.png")

# Splash: shown on the indigo background set in app.json, so no square of its own.
splash = draw_mark(228, 12, WHITE, MARIGOLD).crop((0, 7, 228, 220))  # 228 x 213, as before
save(splash, "splash-icon.png")

# Web favicon: the rounded square, as in the app's header.
save(draw_mark(48, 48 / 26, WHITE, MARIGOLD, background=INDIGO, radius_units=7), "favicon.png")
