#!/usr/bin/env python3
"""Generate the README badges locally as SVG.

The badges used to come from img.shields.io, which did not load on the
maintainer's phone (broken-image alt text in the README). Local SVGs in
assets/badges/ render everywhere GitHub renders the banner, with no
external dependency. Colors follow DESIGN.md / the repo banner.
"""

from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).resolve().parent.parent / "assets" / "badges"
DARK = "#150F1F"
FONT = "Verdana,Geneva,DejaVu Sans,sans-serif"


def text_width(text: str, size: int) -> int:
    # Rough Verdana advance estimate; padding absorbs the error.
    return int(len(text) * size * 0.62) + 2


def badge(label: str, value: str, color: str) -> str:
    size, height, pad = 11, 24, 10
    label_w = text_width(label, size) + pad * 2
    value_w = text_width(value, size) + pad * 2
    width = label_w + value_w
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" role="img" aria-label="{escape(label)}: {escape(value)}">
  <title>{escape(label)}: {escape(value)}</title>
  <clipPath id="r"><rect width="{width}" height="{height}" rx="6"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="{label_w}" height="{height}" fill="{DARK}"/>
    <rect x="{label_w}" width="{value_w}" height="{height}" fill="{color}"/>
  </g>
  <g fill="#FFFFFF" font-family="{FONT}" font-size="{size}" text-anchor="middle">
    <text x="{label_w / 2}" y="16">{escape(label)}</text>
    <text x="{label_w + value_w / 2}" y="16" font-weight="bold">{escape(value)}</text>
  </g>
</svg>
"""


def download_button(text: str) -> str:
    size, height, pad = 14, 36, 22
    width = text_width(text, size) + pad * 2 + 18
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" role="img" aria-label="{escape(text)}">
  <title>{escape(text)}</title>
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#913CFF"/>
      <stop offset="1" stop-color="#FF2D96"/>
    </linearGradient>
  </defs>
  <rect width="{width}" height="{height}" rx="18" fill="url(#g)"/>
  <path d="M{pad} 11 v9 M{pad - 5} 16 l5 5 5-5 M{pad - 6} 25 h12" stroke="#FFFFFF" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="{pad + 16 + text_width(text, size) / 2}" y="23" fill="#FFFFFF" font-family="{FONT}" font-size="{size}" font-weight="bold" text-anchor="middle">{escape(text)}</text>
</svg>
"""


BADGES = {
    "versao.svg": badge("versão", "0.3.1", "#FF2D96"),
    "version.svg": badge("version", "0.3.1", "#FF2D96"),
    "android.svg": badge("Android", "APK", "#2F9E63"),
    "dados.svg": badge("dados", "no aparelho", "#2B7FB8"),
    "data.svg": badge("data", "on device", "#2B7FB8"),
    "conta.svg": badge("conta", "nenhuma", "#7C5CD6"),
    "account.svg": badge("account", "none", "#7C5CD6"),
    "baixar-apk.svg": download_button("Baixar o APK 0.3.1"),
    "download-apk.svg": download_button("Download the APK 0.3.1"),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, svg in BADGES.items():
        (OUT / name).write_text(svg, encoding="utf-8")
        print(f"assets/badges/{name} {len(svg.encode())} bytes")


if __name__ == "__main__":
    main()
