#!/usr/bin/env python3
"""Gera a folha de prévia da identidade visual do goStudy + prints mock
das telas principais, desenhando em PIL a partir da paleta oficial
(docs/VISUAL-IDENTITY.md). Não é captura do app: é material de marca.

Uso: python3 tools/visual-identity-preview.py
Saídas em ~/workspace/imagine_media/ (ou $GOSTUDY_PREVIEW_DIR).
"""
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("GOSTUDY_PREVIEW_DIR", Path.home() / "workspace/imagine_media"))
ICON = ROOT / "apps/mobile/assets/icon.png"

NOITE = (11, 7, 20)        # #0B0714
G_ROSA = (255, 45, 150)    # #FF2D96
G_VIOLETA = (145, 60, 255) # #913CFF
S_LARANJA = (255, 140, 0)  # #FF8C00
S_ROSA = (255, 45, 110)    # #FF2D6E
WHITE = (255, 255, 255)
SURFACE = (21, 15, 31)     # #150F1F
ELEV = (33, 36, 45)        # #21242D
MUTED = (184, 189, 201)    # #B8BDC9
ISLAND = (36, 38, 45)      # #24262D
SELECTED = (145, 60, 255)  # #913CFF
AREAS = {
    "home": ((7, 89, 133), (30, 58, 138), (125, 211, 252)),
    "study": ((4, 120, 87), (6, 95, 70), (110, 231, 183)),
    "practice": ((190, 24, 93), (131, 24, 67), (249, 168, 212)),
    "planning": ((194, 65, 12), (124, 45, 18), (253, 186, 116)),
    "settings": ((15, 118, 110), (19, 78, 74), (94, 234, 212)),
    "ai": ((109, 40, 217), (76, 29, 149), (196, 181, 253)),
}

BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
_cache = {}


def font(size, bold=False):
    key = (size, bold)
    if key not in _cache:
        _cache[key] = ImageFont.truetype(BOLD if bold else REG, size)
    return _cache[key]


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(size, c1, c2):
    w, h = size
    img = Image.new("RGB", size)
    px = img.load()
    for y in range(h):
        for x in range(0, w, 4):
            c = lerp(c1, c2, (x / max(w - 1, 1) + y / max(h - 1, 1)) / 2)
            for dx in range(4):
                if x + dx < w:
                    px[x + dx, y] = c
    return img


def rounded_mask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius, fill=255)
    return m


def paste_rounded(base, img, xy, radius):
    base.paste(img, xy, rounded_mask(img.size, radius))


def grad_card(base, box, c1, c2, radius=48):
    x0, y0, x1, y1 = box
    paste_rounded(base, gradient((x1 - x0, y1 - y0), c1, c2), (x0, y0), radius)
    # círculos decorativos translúcidos vazando no canto inferior direito
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.ellipse([x1 - 190, y1 - 190, x1 + 70, y1 + 70], fill=(255, 255, 255, 26))
    d.ellipse([x1 - 110, y1 - 110, x1 + 40, y1 + 40], fill=(255, 255, 255, 20))
    clip = Image.new("L", base.size, 0)
    ImageDraw.Draw(clip).rounded_rectangle([x0, y0, x1 - 1, y1 - 1], radius, fill=255)
    ov.putalpha(Image.composite(ov.getchannel("A"), Image.new("L", base.size, 0), clip))
    base.alpha_composite(ov)


def card(base, box, fill=SURFACE, radius=44, outline=None):
    ImageDraw.Draw(base).rounded_rectangle(box, radius, fill=fill + (255,),
                                           outline=(outline + (255,)) if outline else None, width=2)


def text(d, xy, s, size, color=WHITE, bold=False, anchor="la"):
    d.text(xy, s, font=font(size, bold), fill=color + (255,), anchor=anchor)


def wrap(d, s, size, max_w, bold=False):
    words, lines, cur = s.split(), [], ""
    for w in words:
        t = f"{cur} {w}".strip()
        if d.textlength(t, font=font(size, bold)) <= max_w or not cur:
            cur = t
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines


def para(d, xy, s, size, max_w, color=WHITE, bold=False, leading=1.35):
    x, y = xy
    for line in wrap(d, s, size, max_w, bold):
        text(d, (x, y), line, size, color, bold)
        y += int(size * leading)
    return y


def chip(base, xy, label, selected=False, size=30):
    d = ImageDraw.Draw(base)
    w = int(d.textlength(label, font=font(size, True))) + 52
    h = size + 34
    x, y = xy
    d.rounded_rectangle([x, y, x + w, y + h], h // 2,
                        fill=(SELECTED if selected else ELEV) + (255,),
                        outline=None if selected else (112, 120, 136, 255), width=2)
    text(d, (x + w // 2, y + h // 2), label, size, WHITE, True, "mm")
    return w


def cta(base, xy, label, size=32):
    d = ImageDraw.Draw(base)
    w = int(d.textlength(label, font=font(size, True))) + 72
    h = size + 44
    x, y = xy
    d.rounded_rectangle([x, y, x + w, y + h], h // 2, fill=WHITE + (255,))
    text(d, (x + w // 2, y + h // 2), label, size, (17, 19, 24), True, "mm")
    return w, h


def draw_icon(d, cx, cy, kind, color=WHITE, r=22):
    c = color + (255,); w = max(4, r // 5)
    if kind == "home":
        d.line([cx - r, cy, cx, cy - r, cx + r, cy], fill=c, width=w, joint="curve")
        d.rectangle([cx - r * .65, cy - r * .1, cx + r * .65, cy + r * .85], outline=c, width=w)
    elif kind == "book":
        d.rounded_rectangle([cx - r * .8, cy - r, cx + r * .8, cy + r], 6, outline=c, width=w)
        d.line([cx, cy - r, cx, cy + r], fill=c, width=w)
    elif kind == "target":
        for rr in (r, r * .62, r * .26):
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=c, width=w)
    elif kind == "chart":
        for i, hh in enumerate((.45, .75, 1.0)):
            x = cx - r + i * r * .85
            d.rounded_rectangle([x, cy + r - 2 * r * hh, x + r * .6, cy + r], 3, fill=c)
    elif kind == "play":
        d.polygon([(cx - r * .6, cy - r), (cx - r * .6, cy + r), (cx + r, cy)], fill=c)
    elif kind == "cards":
        d.rounded_rectangle([cx - r * .55, cy - r, cx + r, cy + r * .55], 7, outline=c, width=w)
        d.rounded_rectangle([cx - r, cy - r * .55, cx + r * .55, cy + r], 7, fill=c)
    elif kind == "check":
        d.line([cx - r, cy, cx - r * .3, cy + r * .75, cx + r, cy - r * .8], fill=c, width=w + 2, joint="curve")
    elif kind == "gear":
        d.ellipse([cx - r * .55, cy - r * .55, cx + r * .55, cy + r * .55], outline=c, width=w)
        for dx, dy in [(0,-1),(0,1),(-1,0),(1,0),(.7,-.7),(-.7,.7),(.7,.7),(-.7,-.7)]:
            d.line([cx + dx * r * .7, cy + dy * r * .7, cx + dx * r * 1.05, cy + dy * r * 1.05], fill=c, width=w)
    else:  # letter fallback (subject initial)
        text(d, (cx, cy), kind, int(r * 1.7), color, True, "mm")


def tile(base, xy, glyph, size=92, glyph_size=44):
    x, y = xy
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rounded_rectangle([x, y, x + size, y + size], 28, fill=(255, 255, 255, 46),
                        outline=(255, 255, 255, 77), width=2)
    base.alpha_composite(ov)
    draw_icon(ImageDraw.Draw(base), x + size // 2, y + size // 2, glyph, WHITE, glyph_size // 2)


def spark(d, cx, cy, r, color=WHITE):
    d.polygon([(cx, cy - r), (cx + r * .28, cy - r * .28), (cx + r, cy),
               (cx + r * .28, cy + r * .28), (cx, cy + r), (cx - r * .28, cy + r * .28),
               (cx - r, cy), (cx - r * .28, cy - r * .28)], fill=color + (255,))


def icon_img(size):
    im = Image.open(ICON).convert("RGB").resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), rounded_mask((size, size), int(size * .22)))
    return out


def island(base, box, active):
    """Menu-ilha flutuante: 4 abas, ícone + rótulo, selecionado violeta."""
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(base)
    d.rounded_rectangle(box, (y1 - y0) // 2, fill=ISLAND + (255,),
                        outline=(58, 62, 73, 255), width=2)
    tabs = [("home", "Início"), ("book", "Estudar"), ("target", "Praticar"), ("chart", "Progresso")]
    tw = (x1 - x0) / 4
    for i, (glyph, label) in enumerate(tabs):
        cx = x0 + tw * i + tw / 2
        if i == active:
            d.rounded_rectangle([x0 + tw * i + 10, y0 + 10, x0 + tw * (i + 1) - 10, y1 - 10],
                                (y1 - y0 - 20) // 2, fill=SELECTED + (255,))
        draw_icon(d, cx, y0 + 42, glyph, WHITE if i == active else MUTED, 21)
        text(d, (cx, y1 - 34), label, 25, WHITE if i == active else MUTED, i == active, "mm")


def progress(base, box, frac, c1=G_ROSA, c2=G_VIOLETA):
    x0, y0, x1, y1 = box
    ImageDraw.Draw(base).rounded_rectangle(box, (y1 - y0) // 2, fill=ELEV + (255,))
    w = max(y1 - y0, int((x1 - x0) * frac))
    paste_rounded(base, gradient((w, y1 - y0), c1, c2), (x0, y0), (y1 - y0) // 2)


# ---------------------------------------------------------------- telas
PW, PH = 920, 1960  # tela do aparelho (sem moldura)


def phone(screen):
    """Moldura de aparelho sobre fundo noite com brilho da marca."""
    W, H = PW + 160, PH + 160
    base = Image.new("RGBA", (W, H), NOITE + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-300, -350, 500, 450], fill=G_VIOLETA + (70,))
    gd.ellipse([W - 450, H - 500, W + 300, H + 250], fill=S_LARANJA + (55,))
    base.alpha_composite(glow.filter(ImageFilter.GaussianBlur(160)))
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([64, 64, W - 64, H - 64], 96, fill=(24, 24, 30, 255),
                        outline=(70, 70, 84, 255), width=3)
    paste_rounded(base, screen.convert("RGB"), (80, 80), 84)
    d.rounded_rectangle([W // 2 - 90, 104, W // 2 + 90, 140], 18, fill=(0, 0, 0, 255))
    return base.convert("RGB")


def new_screen():
    s = Image.new("RGBA", (PW, PH), NOITE + (255,))
    d = ImageDraw.Draw(s)
    text(d, (56, 44), "9:41", 30, WHITE, True)
    text(d, (PW - 150, 44), "5G", 26, MUTED, False, "ra")
    for i in range(4):
        d.rounded_rectangle([PW - 128 + i * 20, 66 - i * 7, PW - 114 + i * 20, 70], 3,
                            fill=(MUTED if i < 3 else (90, 95, 110)) + (255,))
    return s


def header(s, title, sub):
    d = ImageDraw.Draw(s)
    text(d, (56, 128), title, 64, WHITE, True)
    para(d, (56, 214), sub, 32, PW - 112, MUTED)
    return 300


def screen_inicio():
    s = new_screen(); d = ImageDraw.Draw(s)
    s.alpha_composite(icon_img(84), (PW - 140, 118))
    y = header(s, "Bom dia, Gabriel", "Sua aula de hoje já está pronta. É só tocar e estudar.")
    grad_card(s, (56, y, PW - 56, y + 430), *AREAS["practice"][:2])
    d = ImageDraw.Draw(s)
    tile(s, (96, y + 44), "play"); chip(s, (PW - 330, y + 52), "AGORA", size=26)
    text(d, (96, y + 176), "Matemática · Frações", 46, WHITE, True)
    text(d, (96, y + 238), "Aula 4 de 9 · uns 12 minutos", 32, AREAS["practice"][2])
    cta(s, (96, y + 308), "Continuar aula")
    y += 478
    text(d, (56, y), "Para hoje", 40, WHITE, True); y += 72
    rows = [("target", "Questões do dia", "5 questões · uns 4 minutos", AREAS["practice"]),
            ("cards", "Flashcards vencendo", "12 cartões para revisar", AREAS["ai"]),
            ("book", "Português · Interpretação", "Aula 2 de 7 · 10 minutos", AREAS["study"])]
    for glyph, t, sub, area in rows:
        card(s, (56, y, PW - 56, y + 168))
        paste_rounded(s, gradient((96, 96), area[0], area[1]), (92, y + 36), 28)
        draw_icon(d, 140, y + 84, glyph, WHITE, 24)
        text(d, (220, y + 44), t, 37, WHITE, True)
        text(d, (220, y + 98), sub, 30, MUTED)
        text(d, (PW - 110, y + 84), "›", 48, MUTED, True, "mm")
        y += 196
    card(s, (56, y + 8, PW - 56, y + 208))
    text(d, (96, y + 44), "Sequência: 6 dias", 36, WHITE, True)
    spark(d, PW - 130, y + 66, 26)
    progress(s, (96, y + 122, PW - 96, y + 148), .62)
    text(d, (96, y + 162), "Meta da semana: 62%", 28, MUTED)
    island(s, (56, PH - 190, PW - 56, PH - 56), 0)
    return s


def screen_estudar():
    s = new_screen(); d = ImageDraw.Draw(s)
    y = header(s, "Estudar", "Toque numa matéria e a aula começa.")
    grad_card(s, (56, y, PW - 56, y + 360), *AREAS["study"][:2])
    d = ImageDraw.Draw(s)
    tile(s, (96, y + 40), "book")
    text(d, (96, y + 164), "Continue: Matemática", 44, WHITE, True)
    text(d, (96, y + 224), "Frações equivalentes · aula 4 de 9", 31, AREAS["study"][2])
    cta(s, (96, y + 282), "Assistir agora", 30)
    y += 412
    text(d, (56, y), "Suas matérias", 40, WHITE, True); y += 72
    subjects = [("Matemática", "9 aulas · 62%", AREAS["practice"], .62),
                ("Português", "7 aulas · 28%", AREAS["study"], .28),
                ("Ciências", "8 aulas · 10%", AREAS["settings"], .10),
                ("História", "6 aulas · novo", AREAS["planning"], .0)]
    for i, (t, sub, area, frac) in enumerate(subjects):
        x = 56 + (i % 2) * ((PW - 112 + 28) // 2)
        yy = y + (i // 2) * 316
        w = (PW - 140) // 2
        grad_card(s, (x, yy, x + w, yy + 288), area[0], area[1], 44)
        d = ImageDraw.Draw(s)
        tile(s, (x + 32, yy + 32), t[0], 76, 38)
        text(d, (x + 32, yy + 146), t, 36, WHITE, True)
        text(d, (x + 32, yy + 198), sub, 27, area[2])
        if frac:
            progress(s, (x + 32, yy + 242, x + w - 32, yy + 260), frac, WHITE, WHITE)
    y += 648
    card(s, (56, y, PW - 56, y + 150))
    text(d, (96, y + 38), "Revisão rápida", 36, WHITE, True)
    text(d, (96, y + 90), "Flashcards e questões do que você já viu", 29, MUTED)
    island(s, (56, PH - 190, PW - 56, PH - 56), 1)
    return s


def screen_praticar():
    s = new_screen(); d = ImageDraw.Draw(s)
    y = header(s, "Praticar", "O app sorteia as questões. Você só responde.")
    grad_card(s, (56, y, PW - 56, y + 400), G_ROSA, G_VIOLETA)
    d = ImageDraw.Draw(s)
    tile(s, (96, y + 44), "target"); chip(s, (PW - 360, y + 52), "PRINCIPAL", size=26)
    text(d, (96, y + 178), "Questões do dia", 50, WHITE, True)
    text(d, (96, y + 244), "4 fáceis + 1 média · uns 4 minutos", 31, WHITE)
    cta(s, (96, y + 310), "Começar agora", 30)
    y += 448
    modes = [("Fixação", "Uma matéria, do fácil ao difícil", AREAS["study"]),
             ("Revisar conteúdos", "15–20 do que você já estudou", AREAS["home"]),
             ("Desafie-se", "5–10 difíceis · 40 min a 1h20", AREAS["planning"]),
             ("Simulado", "40–60 questões do seu vestibular", AREAS["ai"])]
    for t, sub, area in modes:
        card(s, (56, y, PW - 56, y + 164))
        paste_rounded(s, gradient((92, 92), area[0], area[1]), (92, y + 36), 28)
        draw_icon(d, 138, y + 82, "target", WHITE, 24)
        text(d, (216, y + 42), t, 37, WHITE, True)
        text(d, (216, y + 96), sub, 29, MUTED)
        text(d, (PW - 110, y + 82), "›", 48, MUTED, True, "mm")
        y += 192
    text(d, (56, y + 6), "Questões oficiais primeiro; IA só como último recurso.", 27, MUTED)
    island(s, (56, PH - 190, PW - 56, PH - 56), 2)
    return s


def screen_progresso():
    s = new_screen(); d = ImageDraw.Draw(s)
    y = header(s, "Progresso", "Seu avanço real, sem número inventado.")
    grad_card(s, (56, y, PW - 56, y + 380), *AREAS["ai"][:2])
    d = ImageDraw.Draw(s)
    text(d, (96, y + 44), "DESEMPENHO DA SEMANA", 27, AREAS["ai"][2], True)
    text(d, (96, y + 96), "78% de acertos", 58, WHITE, True)
    text(d, (96, y + 176), "142 questões · 5 dias de estudo", 31, AREAS["ai"][2])
    bars = [.45, .6, .5, .75, .68, .85, .78]
    for i, v in enumerate(bars):
        x = 110 + i * 100
        d.rounded_rectangle([x, y + 336 - int(105 * v), x + 52, y + 336], 16,
                            fill=(255, 255, 255, 235 if i == 6 else 120))
    y += 428
    stats = [("6 dias", "sequência atual"), ("312", "flashcards dominados"),
             ("41 h", "tempo de estudo"), ("9 de 9", "aulas de Frações")]
    for i, (big, small) in enumerate(stats):
        x = 56 + (i % 2) * ((PW - 112 + 28) // 2); yy = y + (i // 2) * 232
        w = (PW - 140) // 2
        card(s, (x, yy, x + w, yy + 204))
        text(d, (x + 36, yy + 40), big, 52, WHITE, True)
        para(d, (x + 36, yy + 116), small, 29, w - 64, MUTED)
    y += 488
    card(s, (56, y, PW - 56, y + 196))
    spark(d, 130, y + 70, 30, S_LARANJA)
    text(d, (186, y + 42), "Próximo marco", 36, WHITE, True)
    text(d, (186, y + 96), "Terminar Frações e abrir Porcentagem", 29, MUTED)
    progress(s, (96, y + 148, PW - 96, y + 172), .8, S_LARANJA, S_ROSA)
    island(s, (56, PH - 190, PW - 56, PH - 56), 3)
    return s


def screen_questao():
    s = new_screen(); d = ImageDraw.Draw(s)
    text(d, (56, 128), "‹", 56, WHITE, True)
    text(d, (116, 136), "Questões do dia", 40, WHITE, True)
    text(d, (PW - 56, 140), "3 de 5", 32, MUTED, True, "ra")
    progress(s, (56, 216, PW - 56, 240), .6)
    x = 56
    for label, sel in [("Matemática", True), ("Frações", False), ("ETEC 2024", False)]:
        x += chip(s, (x, 282), label, sel, 27) + 18
    card(s, (56, 392, PW - 56, 820), fill=SURFACE, radius=44)
    d = ImageDraw.Draw(s)
    text(d, (96, 436), "Uma receita pede 3/4 de xícara de", 38, WHITE)
    text(d, (96, 492), "farinha. Para fazer metade da receita,", 38, WHITE)
    text(d, (96, 548), "quantas xícaras são necessárias?", 38, WHITE)
    text(d, (96, 640), "Dica: metade significa dividir por 2 —", 30, MUTED)
    text(d, (96, 690), "o denominador dobra. Sem pressa.", 30, MUTED)
    spark(d, PW - 140, 720, 24, S_LARANJA)
    y = 868
    alts = [("A", "3/2", False), ("B", "3/8", True), ("C", "6/4", False), ("D", "1/4", False)]
    for letter, val, sel in alts:
        card(s, (56, y, PW - 56, y + 132), fill=ELEV if sel else SURFACE,
             outline=SELECTED if sel else None)
        d = ImageDraw.Draw(s)
        d.ellipse([92, y + 30, 164, y + 102], fill=(SELECTED if sel else ELEV) + (255,),
                  outline=(112, 120, 136, 255), width=2)
        text(d, (128, y + 66), letter, 34, WHITE, True, "mm")
        text(d, (204, y + 66), val, 40, WHITE, sel, "lm")
        if sel:
            text(d, (PW - 120, y + 66), "selecionada", 26, AREAS["ai"][2], True, "mm")
        y += 160
    text(d, (56, y + 8), "A resposta só aparece depois que você responde.", 28, MUTED)
    paste_rounded(s, gradient((PW - 112, 116), G_ROSA, G_VIOLETA), (56, PH - 300), 58)
    text(ImageDraw.Draw(s), (PW // 2, PH - 242), "Responder", 38, WHITE, True, "mm")
    island(s, (56, PH - 190 + 34, PW - 56, PH - 56 + 34), 2)
    return s


def screen_configuracoes():
    s = new_screen(); d = ImageDraw.Draw(s)
    y = header(s, "Configurações", "Do seu jeito — e tudo fica no seu aparelho.")
    card(s, (56, y, PW - 56, y + 176))
    s.alpha_composite(icon_img(104), (92, y + 36))
    d = ImageDraw.Draw(s)
    text(d, (228, y + 48), "Gabriel", 40, WHITE, True)
    text(d, (228, y + 106), "Meta: ETEC · vestibulinho", 30, MUTED)
    y += 224
    text(d, (56, y), "Tema", 38, WHITE, True); y += 66
    themes = [("goStudy", G_ROSA, G_VIOLETA, True), ("Liquid Glass", (29, 78, 216), (219, 39, 119), False),
              ("Material 3", (103, 80, 164), (208, 188, 255), False), ("One UI", (11, 87, 208), (127, 184, 255), False)]
    for i, (t, c1, c2, sel) in enumerate(themes):
        x = 56 + i * ((PW - 112 - 3 * 20) // 4 + 20)
        w = (PW - 112 - 60) // 4
        paste_rounded(s, gradient((w, 150), c1, c2), (x, y), 36)
        d = ImageDraw.Draw(s)
        if sel:
            d.rounded_rectangle([x, y, x + w, y + 150], 36, outline=WHITE + (255,), width=5)
            draw_icon(d, x + w - 34, y + 34, "check", WHITE, 17)
        text(d, (x + w // 2, y + 182), t, 26, WHITE if sel else MUTED, sel, "mm")
    y += 248
    rows = [("Tamanho da fonte", "Padrão do sistema"),
            ("Movimento e vibração", "Animação completa · hápticos ligados"),
            ("Idioma", "Português (Brasil)"),
            ("Meus dados", "Exportar perfil · tudo offline"),
            ("Sobre o goStudy", "Versão 1.1.0 · feito para estudar")]
    for t, sub in rows:
        card(s, (56, y, PW - 56, y + 146))
        text(d, (96, y + 34), t, 35, WHITE, True)
        text(d, (96, y + 88), sub, 28, MUTED)
        text(d, (PW - 110, y + 73), "›", 44, MUTED, True, "mm")
        y += 172
    island(s, (56, PH - 190, PW - 56, PH - 56), 0)
    return s


# ---------------------------------------------------------------- folha
def preview_sheet():
    W, H = 2620, 1680
    s = Image.new("RGBA", (W, H), NOITE + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-350, -400, 700, 500], fill=G_VIOLETA + (64,))
    gd.ellipse([W - 650, H - 550, W + 350, H + 300], fill=S_LARANJA + (48,))
    s.alpha_composite(glow.filter(ImageFilter.GaussianBlur(180)))
    d = ImageDraw.Draw(s)
    s.alpha_composite(icon_img(190), (90, 80))
    text(d, (320, 104), "goStudy", 104, WHITE, True)
    text(d, (326, 232), "Identidade visual · noite violeta, energia em gradiente, faísca branca", 36, MUTED)
    spark(d, W - 150, 150, 44)

    # paleta
    text(d, (90, 360), "PALETA DA MARCA", 32, MUTED, True)
    sw = [("Noite", "#0B0714", NOITE), ("g · rosa", "#FF2D96", G_ROSA),
          ("g · violeta", "#913CFF", G_VIOLETA), ("S · laranja", "#FF8C00", S_LARANJA),
          ("S · rosa", "#FF2D6E", S_ROSA), ("Faísca", "#FFFFFF", WHITE)]
    x = 90
    for name, hexv, c in sw:
        d.rounded_rectangle([x, 420, x + 218, 610], 36, fill=c + (255,),
                            outline=(70, 70, 84, 255), width=2)
        tc = NOITE if c in (S_LARANJA, WHITE) else WHITE
        text(d, (x + 26, 548), hexv, 30, tc, True)
        text(d, (x + 4, 632), name, 30, WHITE, True)
        x += 242
    # gradientes oficiais
    paste_rounded(s, gradient((700, 110), G_ROSA, G_VIOLETA), (90, 712), 36)
    paste_rounded(s, gradient((700, 110), S_LARANJA, S_ROSA), (90, 846), 36)
    d = ImageDraw.Draw(s)
    text(d, (126, 744), "g   #FF2D96  >  #913CFF", 34, WHITE, True)
    text(d, (126, 878), "S   #FF8C00  >  #FF2D6E", 34, NOITE, True)
    text(d, (90, 986), "Diagonal descendente · sem terceira parada · gradiente = faça agora", 29, MUTED)

    # acentos de área
    text(d, (90, 1060), "ACENTOS DE ÁREA (APROFUNDADOS, AA)", 32, MUTED, True)
    labels = ["Início", "Estudar", "Praticar", "Planejar", "Config.", "IA"]
    x = 90
    for (key, area), label in zip(AREAS.items(), labels):
        paste_rounded(s, gradient((218, 128), area[0], area[1]), (x, 1120), 32)
        text(ImageDraw.Draw(s), (x + 26, 1162), label, 31, WHITE, True)
        x += 242
    d = ImageDraw.Draw(s)
    text(d, (90, 1290), "Neutros  #0B0714 fundo · #150F1F superfície · #211A2E elevada · #CEC4DE secundário", 29, MUTED)
    text(d, (90, 1342), "Semânticos  sucesso #7BD88F · aviso #F2C94C · erro #F28B82 (sempre com ícone + texto)", 29, MUTED)

    # tipografia + componentes (coluna do meio)
    mx = 1570
    text(d, (mx, 360), "TIPOGRAFIA · SISTEMA", 32, MUTED, True)
    text(d, (mx, 420), "Estude agora", 72, WHITE, True)
    text(d, (mx, 512), "Título de tela 28 · card 19", 38, WHITE, True)
    para(d, (mx, 574), "Questão é leitura: enunciado 16–18sp, alternativas 15–17sp, entrelinha 1,45× sobre card neutro.", 30, 540, MUTED)
    text(d, (mx, 716), "COMPONENTES", 32, MUTED, True)
    grad_card(s, (mx, 776, mx + 560, 1010), *AREAS["practice"][:2], 44)
    d = ImageDraw.Draw(s)
    tile(s, (mx + 36, 812), "target", 80, 40)
    text(d, (mx + 36, 918), "Questões do dia", 36, WHITE, True)
    cta(s, (mx + 330, 900), "Começar", 26)
    cx = mx
    for label, sel in [("Matemática", True), ("Frações", False), ("ETEC", False)]:
        cx += chip(s, (cx, 1046), label, sel, 28) + 18
    island(s, (mx, 1150, mx + 560, 1282), 2)
    text(d, (mx, 1324), "Ilha flutuante · CTA pílula branca · chips", 29, MUTED)
    text(d, (mx, 1376), "Respiro: 1/4 da largura · mínimo 24dp", 29, MUTED)

    # mini telefone (Início)
    mini = screen_inicio().resize((430, int(430 * PH / PW)), Image.LANCZOS)
    # recorta para caber na folha mantendo a ilha visível via escala menor
    mini = screen_inicio().resize((360, int(360 * PH / PW)), Image.LANCZOS)
    px, py = W - 450, H - mini.height - 70
    d.rounded_rectangle([px - 14, py - 14, px + mini.width + 14, py + mini.height + 14], 64,
                        fill=(24, 24, 30, 255), outline=(70, 70, 84, 255), width=3)
    paste_rounded(s, mini.convert("RGB"), (px, py), 52)
    text(d, (90, H - 92), "docs/VISUAL-IDENTITY.md · tools/visual-identity-preview.py", 28, MUTED)
    return s.convert("RGB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = OUT / "gostudy-visual-identity.png"
    preview_sheet().save(sheet)
    print(sheet)
    screens = {
        "gostudy-screen-inicio.png": screen_inicio,
        "gostudy-screen-estudar.png": screen_estudar,
        "gostudy-screen-praticar.png": screen_praticar,
        "gostudy-screen-progresso.png": screen_progresso,
        "gostudy-screen-questao.png": screen_questao,
        "gostudy-screen-configuracoes.png": screen_configuracoes,
    }
    for name, fn in screens.items():
        p = OUT / name
        phone(fn()).save(p)
        print(p)


if __name__ == "__main__":
    main()
