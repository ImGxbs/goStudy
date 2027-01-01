#!/usr/bin/env python3
"""Generate the repository identity banners (README hero + social preview).

Brand tokens from DESIGN.md: noite #0B0714, g rosa->violeta, S laranja->rosa,
Noto Sans embedded from the app assets. Numbers are real 0.4.2 figures and
must be updated here at each milestone, then re-run:

    python3 tools/generate-repo-banner.py

Outputs (1280x640, the GitHub social-preview size):
    assets/repo-banner.png      (pt-BR, README.md)
    assets/repo-banner.en.png   (en-US, README.en.md)
The pt-BR file doubles as the social preview Gabriel uploads in
Settings -> General -> Social preview (GitHub has no API for that upload).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "apps/mobile/assets/fonts"
ICON = ROOT / "apps/mobile/assets/icon.png"
OUT = ROOT / "assets"

W, H = 1280, 640
NOITE = (11, 7, 20)
WHITE = (255, 255, 255)
MUTED = (216, 203, 232)
PINK_SOFT = (255, 183, 213)
PEACH_SOFT = (255, 214, 178)

VARIANTS = {
    "repo-banner.png": {
        "tagline": ["Estude sem montar nada.", "O app monta o seu dia."],
        "pills": ["offline-first", "29.349 questões", "423 provas completas"],
    },
    "repo-banner.en.png": {
        "tagline": ["Study without assembling anything.", "The app builds your day."],
        "pills": ["offline-first", "29,349 questions", "423 complete exams"],
    },
}


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size)


def glow(base: Image.Image, center, radius, color, strength):
    layer = Image.new("RGB", base.size, (0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = center
    d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=color)
    layer = layer.filter(ImageFilter.GaussianBlur(radius * 0.55))
    return Image.blend(base, Image.blend(base, layer, 0.5), strength)


def rounded_icon(size: int, radius: int) -> Image.Image:
    icon = Image.open(ICON).convert("RGB").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size, size], radius, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(icon, (0, 0), mask)
    return out


def render(tagline, pills) -> Image.Image:
    img = Image.new("RGB", (W, H), NOITE)
    img = glow(img, (180, 60), 420, (145, 60, 255), 0.55)    # violeta
    img = glow(img, (1180, 40), 380, (255, 140, 0), 0.38)     # laranja
    img = glow(img, (1050, 640), 460, (255, 45, 110), 0.42)   # rosa
    img = glow(img, (60, 660), 340, (255, 45, 150), 0.30)
    d = ImageDraw.Draw(img, "RGBA")

    icon = rounded_icon(300, 68)
    img.paste(icon, (84, 118), icon)
    d.rounded_rectangle([84, 118, 384, 418], 68, outline=(255, 255, 255, 46), width=2)

    x = 452
    d.text((x, 128), "goStudy", font=font("NotoSans-Bold.ttf", 104), fill=WHITE)
    d.text((x + 4, 262), tagline[0], font=font("NotoSans-SemiBold.ttf", 43), fill=PINK_SOFT)
    d.text((x + 4, 320), tagline[1], font=font("NotoSans-SemiBold.ttf", 43), fill=PEACH_SOFT)

    # Pills with real numbers, bottom row spanning under icon + title.
    pill_font = font("NotoSans-SemiBold.ttf", 30)
    px, py = 84, 492
    for label in pills:
        tw = d.textlength(label, font=pill_font)
        d.rounded_rectangle([px, py, px + tw + 52, py + 62], 31,
                            fill=(255, 255, 255, 22), outline=(255, 255, 255, 90), width=2)
        d.text((px + 26, py + 13), label, font=pill_font, fill=WHITE)
        px += tw + 52 + 22
    return img


def main():
    OUT.mkdir(exist_ok=True)
    for filename, spec in VARIANTS.items():
        path = OUT / filename
        render(spec["tagline"], spec["pills"]).save(path, optimize=True)
        print(f"{path.relative_to(ROOT)}  {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
