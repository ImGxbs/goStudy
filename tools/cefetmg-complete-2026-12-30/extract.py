#!/usr/bin/env python3
"""CEFET-MG extraction prototype (2026-12-30), local PDFs only.

Parses a CEFET-MG ensino-tecnico booklet into questions (number,
stem with explicit base text attached, 4 alternatives a-d,
emphasis markdown, figure regions with page+bbox) and the
gabarito PDF into a key including annulled / double-marked slots.

Layout facts (verified on 2014 + 2025, A5 419.5x595.3 pt):
- Cover/instructions page states the expected count and the
  subject ranges ("contem 50 questoes ... numeradas de 01 a 15").
- Question header is a lone line "QUESTAO NN" (2016: "Questao NN").
- Alternatives start at the left margin, "A)" (2025/2022) or
  "a)" (2014/2016/2018); exactly 4 per question in both years run.
- Shared base texts are introduced before the question header by
  an explicit intro ("As questoes (01), (02) e (03) referem-se ao
  texto a seguir." / "As questoes de (09) a (15) referem-se...").
  Other base texts live inside the stem (Texto I / Texto II ...).
- A periodic-table reference page sits at the start of the
  Ciencias section (2025) / mid-section (2014); it is recorded as
  a section_reference group, not inlined into every stem.
- Gabarito: the correct slot is a filled overlay drawing, never
  text. 2014/2016/2018: filled 10x8 rect over the letter box
  (letters are text). 2022/2025: filled disc (4 curve items) over
  one of four letter-in-circle glyph compounds (no letter text).
  Annulled slots print "ANULADA" instead of the letter row
  (2016: 1, 2018: 2). Two overlays in a row = double key.

Styled-line / visual-cluster code adapted from the COTIL pipeline
(tools/cotil-complete-2026-12-26/extract.py), rescaled to A5 and
with origin-based underline detection (2014 span bboxes are
inflated ~27 pt tall, so bbox-bottom underline matching fails).

Usage: .venv-pdf/bin/python tools/cefetmg-complete-2026-12-30/extract.py [YEAR ...]
Writes proto-YYYY.json next to this script. No app code is touched.
"""
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import pymupdf

HERE = Path(__file__).parent
PDF_DIR = (
    HERE.parent / "figure-rescue-2026-12-25-enem-encceja-cefet" / "pdfs"
)

MANIFEST = {
    2014: ("cefet-mirror-prova-ensino-tecnico-integrado-2014.pdf",
           "cefet-mirror-gabarito-ensino-tecnico-integrado-2014.pdf"),
    2016: ("cefet-mirror-prova-ensino-tecnico-integrado-2016.pdf",
           "cefet-mirror-gabarito-ensino-tecnico-integrado-2016.pdf"),
    2018: ("cefet-mirror-prova-ensino-tecnico-integrado-2018.pdf",
           "cefet-mirror-gabarito-ensino-tecnico-integrado-2018.pdf"),
    2019: ("cefet-mirror-prova-ensino-tecnico-integrado-2019.pdf", "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2019.pdf"),
    2022: ("cefet-mirror-prova-ensino-tecnico-2022.pdf",
           "cefet-mirror-gabarito-ensino-tecnico-2022.pdf"),
    2025: ("cefet-mirror-caderno-de-provas-ensino-tecnico-2025.pdf",
           "cefet-mirror-gabarito-definitivo-ensino-tecnico-2025.pdf"),
    2015: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2015.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2015.pdf"),
    2017: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2017.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2017.pdf"),
    2020: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2020.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2020.pdf"),
    2023: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2023.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2023.pdf"),
    2024: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2024.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2024.pdf"),
    2005: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2005-1.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2005-1.pdf"),
    2007: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2007-1.pdf", None),
    2012: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2012.pdf", None),
    2013: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2013.pdf", None),
    2026: ("../../cefetmg-complete-2026-12-30/pdfs/prova-2026.pdf",
           "../../cefetmg-complete-2026-12-30/pdfs/gabarito-2026.pdf"),
}

SUP = str.maketrans("0123456789+-=()ni x", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ ˣ")
SUB = str.maketrans("0123456789+-=()aeoxn", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₙ")

SECTIONS = {
    "PORTUGUÊS", "LÍNGUA PORTUGUESA", "LÍNGUA PORTUGUESA E LITERATURA",
    "LÍNGUA PORTUGUESA E LITERATURA BRASILEIRA",
    "MATEMÁTICA", "CIÊNCIAS", "GEOGRAFIA", "HISTÓRIA",
    "BIOLOGIA", "QUÍMICA", "FÍSICA",
    "CIÊNCIAS - BIOLOGIA", "CIÊNCIAS – BIOLOGIA",
}
END_MARKERS = re.compile(
    r"^(SOBRE O RASCUNHO|RASCUNHO|Quadro de Respostas|VIA DO CANDIDATO)\b", re.I
)
QHEADER_RE = re.compile(r"^QUEST[ÃA]O\s+0*(\d{1,3})\s*$", re.I)
ALT_RE = re.compile(r"^([A-Da-d])\)\s*(.*)$")
BASE_INTRO_RE = re.compile(
    r"(quest[õo]es?.{0,60}referem-se|quest[ãa]o.{0,40}refere-se"
    r"|para responder (?:à|a)s? quest|responder (?:à|a) quest[ãa]o)",
    re.I,
)


def clean(s):
    s = "".join(ch if ord(ch) >= 32 or ch in "\t" else " " for ch in s)
    s = (
        s.replace("\xa0", " ")
        .replace("\u00ad", "")
        .replace("\u2010", "-")
        .replace("\uf02d", "-")
        .replace("\uf0b7", "•")
        .replace("\uf0a7", "§")
        .replace("�", "")
    )
    return re.sub(r"[ \t]+", " ", s).strip()


def span_style(span, underlines):
    font = span["font"].lower()
    flags = span["flags"]
    bold = "bold" in font or "black" in font or bool(flags & 16)
    italic = "italic" in font or "oblique" in font or bool(flags & 2)
    if "_underline" in span:
        return bold, italic, span["_underline"]
    x0, _, x1, _ = span["bbox"]
    oy = span["origin"][1]
    # Underline rule sits ~1-2 pt below the baseline (origin),
    # not near the (sometimes inflated) bbox bottom.
    underline = any(
        0.3 < uy - oy < 3.5 and ux0 < x1 - 2 and ux1 > x0 + 2
        and (ux1 - ux0) > 16
        for ux0, uy, ux1 in underlines
    )
    return bold, italic, underline


def expand_underline_spans(line, underlines):
    """Split spans at underline boundaries using per-char bboxes.

    2014 lines are often one justified span for the whole line, so
    span-level underline matching would underline the entire line
    when one word is underlined (Q2). rawdict chars fix that.
    """
    if not underlines:
        return line["spans"]
    out = []
    for span in line["spans"]:
        chars = span.get("chars") or []
        if not chars or "".join(c["c"] for c in chars) != span["text"]:
            out.append(span)
            continue
        oy = span["origin"][1]
        rules = [(ux0, ux1) for ux0, uy, ux1 in underlines
                 if 0.3 < uy - oy < 3.5 and ux1 - ux0 > 16]
        if not rules:
            out.append(span)
            continue
        flags = []
        for c in chars:
            cx0, _, cx1, _ = c["bbox"]
            flags.append(any(ux0 < cx1 - 1 and ux1 > cx0 + 1
                             for ux0, ux1 in rules))
        if not any(flags) or all(flags):
            sub = dict(span)
            sub["_underline"] = all(flags)
            out.append(sub)
            continue
        start = 0
        for i in range(1, len(chars) + 1):
            if i == len(chars) or flags[i] != flags[start]:
                sub = dict(span)
                sub["text"] = "".join(c["c"] for c in chars[start:i])
                sub["bbox"] = (chars[start]["bbox"][0], span["bbox"][1],
                               chars[i - 1]["bbox"][2], span["bbox"][3])
                sub["origin"] = chars[start]["origin"]
                sub["_underline"] = flags[start]
                out.append(sub)
                start = i
    return out


def styled_line(line, underlines):
    spans = [s for s in expand_underline_spans(line, underlines)
             if clean(s["text"]) or s["text"] == " "]
    if not spans:
        return ""
    sizes = sorted(s["size"] for s in spans if clean(s["text"]))
    median = sizes[len(sizes) // 2] if sizes else 10
    out, cur, buf = [], None, ""

    def flush():
        nonlocal buf, cur
        if not buf:
            return
        text = buf
        if cur:
            b, i, u = cur
            core = text.strip()
            if core:
                lead = " " if text[:1].isspace() else ""
                trail = " " if text[-1:].isspace() else ""
                if b and i:
                    core = f"***{core}***"
                elif b:
                    core = f"**{core}**"
                elif i:
                    core = f"*{core}*"
                if u:
                    core = f"<u>{core}</u>"
                text = lead + core + trail
        out.append(text)
        buf = ""

    prev = None
    for s in spans:
        text = clean(s["text"])
        if (
            prev is not None
            and text
            and clean(prev["text"])
            and s["bbox"][0] - prev["bbox"][2] > 1.5
            and not text[:1].isspace()
        ):
            text = " " + text
        prev = s
        if s["text"] == " ":
            text = " "
        elif text and s["text"][:1] == " ":
            text = " " + text
        if text.strip() and s["text"][-1:] == " ":
            text += " "
        if s["size"] < median * 0.82 and text.strip():
            bases = [x["origin"][1] for x in spans if x["size"] >= median * 0.9]
            if bases:
                base = min(bases, key=lambda y: abs(y - s["origin"][1]))
                if s["origin"][1] < base - 2:
                    text = text.translate(SUP)
                elif s["origin"][1] > base + 2:
                    text = text.translate(SUB)
        style = span_style(s, underlines)
        if cur is None or style == cur:
            cur, buf = style, buf + text
        else:
            flush()
            cur, buf = style, text
    flush()
    return clean("".join(out))


def page_visuals(page):
    """Figure regions: raster images (tiles merged) + vector clusters.

    A vector region holding several long text lines is a text-box
    border around a quote (2014 Q55/Q59/Q60), not a figure. Long
    thin grid/axis lines are kept as cluster members (2025 Q44
    chart grid); short thin rules are underlines/fraction bars.
    """
    visuals = []
    img_rects = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] == 1:
            x0, y0, x1, y1 = block["bbox"]
            if x1 - x0 > 25 and y1 - y0 > 12 and y0 > 35 and y1 < page.rect.height - 35:
                img_rects.append(pymupdf.Rect(block["bbox"]))
    # Merge tiled / overlaid images (2025 p50 is 9 tiles, p62 an overlay).
    merged = []
    for r in img_rects:
        for m in merged:
            if r.intersects(pymupdf.Rect(m.x0 - 4, m.y0 - 4, m.x1 + 4, m.y1 + 4)):
                m.include_rect(r)
                break
        else:
            merged.append(pymupdf.Rect(r))
    changed = True
    while changed:
        changed = False
        for i in range(len(merged)):
            for j in range(i + 1, len(merged)):
                if merged[i].intersects(
                    pymupdf.Rect(merged[j].x0 - 4, merged[j].y0 - 4,
                                 merged[j].x1 + 4, merged[j].y1 + 4)
                ):
                    merged[i].include_rect(merged[j])
                    del merged[j]
                    changed = True
                    break
            if changed:
                break
    for r in merged:
        visuals.append({"kind": "visual", "bbox": (r.x0, r.y0, r.x1, r.y1),
                        "source": "image", "drawings": None})

    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.y0 < 40 or r.y1 > page.rect.height - 39:
            continue
        if r.width < 3 and r.height < 80:
            continue
        if r.height < 3 and r.width < 80:
            continue  # underline / fraction bar / short rule
        if r.width > page.rect.width - 40 and r.height > page.rect.height - 95:
            continue  # page frame
        drawings.append(r)
    clusters = []  # [rect, count]
    for r in drawings:
        for c in clusters:
            if r.intersects(pymupdf.Rect(c[0].x0 - 8, c[0].y0 - 8,
                                         c[0].x1 + 8, c[0].y1 + 8)):
                c[0].include_rect(r)
                c[1] += 1
                break
        else:
            clusters.append([pymupdf.Rect(r), 1])
    changed = True
    while changed:
        changed = False
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                a, b = clusters[i][0], clusters[j][0]
                near = a.intersects(
                    pymupdf.Rect(b.x0 - 8, b.y0 - 8, b.x1 + 8, b.y1 + 8))
                # Side-by-side panels of one figure (two graphs, bar
                # groups): y-ranges overlap strongly, x gap moderate.
                y_overlap = min(a.y1, b.y1) - max(a.y0, b.y0)
                side_by_side = (
                    y_overlap > 0.6 * min(a.height, b.height)
                    and (abs(a.x1 - b.x0) < 60 or abs(b.x1 - a.x0) < 60)
                )
                if near or side_by_side:
                    a.include_rect(b)
                    clusters[i][1] += clusters[j][1]
                    del clusters[j]
                    changed = True
                    break
            if changed:
                break
    for rect, count in clusters:
        if rect.width > 36 and rect.height > 34:
            visuals.append({"kind": "visual",
                            "bbox": (rect.x0, rect.y0, rect.x1, rect.y1),
                            "source": "vector", "drawings": count})
    # Drop regions mostly covered by a bigger kept region.
    visuals.sort(key=lambda v: -(v["bbox"][2] - v["bbox"][0])
                 * (v["bbox"][3] - v["bbox"][1]))
    kept = []
    for v in visuals:
        r = pymupdf.Rect(v["bbox"])
        area = r.width * r.height
        if any((r & pymupdf.Rect(k["bbox"])).get_area() > 0.82 * area
               for k in kept):
            continue
        kept.append(v)
    kept.sort(key=lambda v: (v["bbox"][1], v["bbox"][0]))
    return kept


def page_lines(page, visuals):
    underlines = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height < 1.2 and 8 < r.width < 80:
            underlines.append((r.x0, (r.y0 + r.y1) / 2, r.x1))
    blocks = page.get_text("rawdict")["blocks"]
    for block in blocks:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            for span in line["spans"]:
                span["text"] = "".join(c["c"] for c in span.get("chars", []))
    # A short line centered just below a rule makes it a fraction
    # bar, not an underline (2014 Q27 options: sqrt(5) over 5).
    raw_lines = []
    for block in blocks:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            raw = clean("".join(s["text"] for s in line["spans"]))
            if raw:
                raw_lines.append((line["bbox"], min(
                    s["origin"][1] for s in line["spans"]), raw))
    underlines = [
        (ux0, uy, ux1) for ux0, uy, ux1 in underlines
        if not any(uy + 2 < oy < uy + 20 and len(raw) < 25
                   and bbox[0] > ux0 - 8 and bbox[2] < ux1 + 8
                   for bbox, oy, raw in raw_lines)
    ]
    lines = []
    for block in blocks:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            raw = clean("".join(s["text"] for s in line["spans"]))
            if not raw:
                continue
            x0, y0, x1, y1 = line["bbox"]
            if (y0 < 40 and not QHEADER_RE.match(raw)
                    and raw.upper() not in SECTIONS
                    and not BASE_INTRO_RE.search(raw)) \
                    or y0 >= page.rect.height - 39:
                continue  # 2014 license header / footer + page number
            if re.match(r"^(Cursos Técnicos|Integrado [•|] CEFET-MG|\d+ Integrado|Integrado \| CEFET"
                        r"|• É permitida a reprodução|fins didáticos)", raw):
                continue
            if max(s["size"] for s in line["spans"]) < 6.5:
                continue
            cx, cy = (x0 + x1) / 2, (y0 + min(y1, y0 + 16)) / 2
            in_visual = None
            in_visual_core = None
            if not QHEADER_RE.match(raw) and not ALT_RE.match(raw):
                for vi, v in enumerate(visuals):
                    vx0, vy0, vx1, vy1 = v["bbox"]
                    if vx0 - 1 <= cx <= vx1 + 1 and vy0 - 1 <= cy <= vy1 + 1:
                        in_visual_core = vi
                    # Figure labels sit just outside the drawn region
                    # (axis numbers, point names): expanded box, but
                    # only short lines or lines mostly inside it, so
                    # full-width stem/caption lines are not swallowed.
                    ex0, ey0, ex1, ey1 = vx0 - 34, vy0 - 22, vx1 + 12, vy1 + 22
                    overlap = max(0, min(x1, ex1) - max(x0, ex0))
                    if (ex0 <= cx <= ex1 and ey0 <= cy <= ey1
                            and (len(raw) < 30
                                 or overlap > 0.6 * max(1, x1 - x0))):
                        in_visual = vi
                        break
            lines.append({
                "kind": "line", "bbox": (x0, y0, x1, y1), "raw": raw,
                "text": styled_line(line, underlines),
                "size": max(s["size"] for s in line["spans"]),
                "in_visual": in_visual,
                "in_visual_core": in_visual_core,
            })
    lines.sort(key=lambda it: (round(it["bbox"][1] / 4), it["bbox"][0]))
    # Merge same-baseline fragments (2014 Q60 words are separate lines).
    merged = []
    for it in lines:
        if (
            merged
            and it["in_visual"] is None
            and merged[-1]["in_visual"] is None
            and abs(merged[-1]["bbox"][1] - it["bbox"][1]) < 3
            and -2 <= it["bbox"][0] - merged[-1]["bbox"][2] < 25
        ):
            prev = merged[-1]
            prev["raw"] = (prev["raw"] + " " + it["raw"]).strip()
            prev["text"] = (prev["text"] + " " + it["text"]).strip()
            prev["bbox"] = (min(prev["bbox"][0], it["bbox"][0]),
                            min(prev["bbox"][1], it["bbox"][1]),
                            max(prev["bbox"][2], it["bbox"][2]),
                            max(prev["bbox"][3], it["bbox"][3]))
            prev["size"] = max(prev["size"], it["size"])
        else:
            merged.append(dict(it))
    return merged


def join_lines(entries):
    out = []
    prev = None
    for entry in entries:
        text = entry["text"].strip()
        if not text:
            continue
        para = (
            prev is not None
            and (entry["page"] != prev["page"]
                 or entry["bbox"][1] - prev["bbox"][1] > 19)
        )
        if out and out[-1].endswith("-") and text[:1].islower():
            out[-1] = out[-1][:-1] + text  # hyphenated word split
        elif out and re.search(r"-\*{1,2}$", out[-1]) and \
                re.match(r"\*{1,2}[a-zà-ú]", text):
            # Bold/italic hyphenated split: "**...pe-**" + "**la...**"
            out[-1] = re.sub(r"-\*{1,2}$", "", out[-1]) + \
                re.sub(r"^\*{1,2}", "", text)
        elif out and out[-1].endswith("-") and text[:1] == "-":
            out[-1] += text  # split URL / compound keeps its hyphen
        elif out and not para and len(out[-1]) > 40 and text[:1].islower():
            out[-1] += " " + text
        elif out and not para and not out[-1].endswith((".", ":", "?", "!", "”", '"')) \
                and len(out[-1]) > 55:
            out[-1] += " " + text
        else:
            if out and para:
                out.append("")
            out.append(text)
        prev = entry
    return "\n".join(out).strip()


def subject_id(label):
    s = unicodedata.normalize("NFKD", label.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    for key, sid in [
        ("portugues", "portugues"), ("literatura", "portugues"),
        ("matematica", "matematica"), ("biologia", "biologia"),
        ("quimica", "quimica"), ("fisica", "fisica"),
        ("ciencias", "ciencias"), ("geografia", "geografia"),
        ("historia", "historia"),
    ]:
        if key in s:
            return sid
    return s.strip().replace(" ", "-")


def parse_cover(doc):
    """Expected count + subject ranges from the instructions page."""
    for pno, page in enumerate(doc, 1):
        text = " ".join(page.get_text().split())
        m = re.search(r"contém\s+(\d+)\s+questões.*?(\d+)\s+opções", text)
        if not m:
            continue
        ranges = []
        pos = 0
        for rm in re.finditer(r"numeradas de\s+0*(\d+)\s+a\s+0*(\d+)", text):
            chunk = text[pos:rm.start()]
            sm = re.search(r"([A-ZÀ-Ú][^.;:]{2,60}?)(?:,)?\s+com\s+\d+\s+questões",
                           chunk)
            label = sm.group(1).strip(" .") if sm else "?"
            # Drop leading distribution boilerplate from the first label.
            label = re.sub(r"^.*distribuídas:\s*", "", label)
            ranges.append({"label": label, "subject": subject_id(label),
                           "from": int(rm.group(1)), "to": int(rm.group(2))})
            pos = rm.end()
        return {"page": pno, "expected": int(m.group(1)),
                "alternatives": int(m.group(2)), "subject_ranges": ranges}
    return {"page": None, "expected": None, "alternatives": 4,
            "subject_ranges": []}


def parse_intro_numbers(intro):
    intro = intro.replace("*", "")
    m = re.search(r"de\s+\(?0*(\d+)\)?\s+a\s+\(?0*(\d+)\)?", intro)
    if m:
        return list(range(int(m.group(1)), int(m.group(2)) + 1))
    nums = [int(n) for n in re.findall(r"\(\s*0*(\d+)\s*\)", intro)]
    if nums:
        return nums
    m = re.search(r"quest[ãa]o\s+0*(\d+)", intro, re.I)
    return [int(m.group(1))] if m else []


def extract_booklet(path, year):
    doc = pymupdf.open(path)
    cover = parse_cover(doc)
    expected = cover["expected"] or 999
    subject_of = {}
    for r in cover["subject_ranges"]:
        for n in range(r["from"], r["to"] + 1):
            subject_of[n] = (r["subject"], r["label"])

    # End matter (Quadro de Respostas / rascunho) starts on its own
    # page after the last question; never process that page (its
    # header/logo would pollute option D of the last question).
    end_page = None
    last_q_page = None
    for pno, page in enumerate(doc, 1):
        text = page.get_text()
        if re.search(rf"QUEST[ÃA]O\s+0*{expected}\b", text, re.I):
            last_q_page = pno
        if (last_q_page and pno > last_q_page
                and re.search(r"Quadro de Respostas|SOBRE O RASCUNHO", text)):
            end_page = pno
            break

    questions, base_groups, audit_notes = [], [], []
    current = None          # question being built
    pending = None          # base/reference block awaiting questions
    section = None
    started = False
    stopped = False
    next_number = 1
    seen_numbers = set()

    def new_pending(kind, intro=""):
        return {"id": f"base-{len(base_groups) + 1}", "kind": kind,
                "intro": intro, "questions": [], "lines": [],
                "figures": [], "section": section, "pages": []}

    def close_pending():
        nonlocal pending
        if pending is None:
            return
        if pending["lines"] or pending["figures"] or (
                pending["kind"] == "explicit" and pending["intro"]):
            if pending["kind"] == "explicit":
                pending["questions"] = parse_intro_numbers(pending["intro"])
            elif pending["kind"] == "section_reference":
                rng = [r for r in cover["subject_ranges"]
                       if r["from"] <= next_number <= r["to"]]
                if rng:
                    pending["questions"] = list(
                        range(rng[0]["from"], rng[0]["to"] + 1))
                else:
                    pending["questions"] = [next_number]
            base_groups.append(pending)
        pending = None

    def finish_question():
        nonlocal current
        if current is not None:
            questions.append(current)
            current = None

    for pno, page in enumerate(doc, 1):
        if stopped or (end_page and pno >= end_page):
            break
        visuals = page_visuals(page)
        lines = page_lines(page, visuals)
        # A vector region containing several long text lines is a
        # text box (quote border, facsimile announcement), not a
        # figure: drop it so its text stays in the stem. Shaded
        # tables / charts contain only short cell/label lines.
        drop = set()
        for vi, v in enumerate(visuals):
            if v["source"] != "vector":
                continue
            long_lines = [l for l in lines
                          if l["in_visual_core"] == vi and len(l["raw"]) > 24]
            if len(long_lines) >= 3:
                drop.add(vi)
        if drop:
            visuals = [v for vi, v in enumerate(visuals) if vi not in drop]
            lines = page_lines(page, visuals)
        for v in visuals:
            v["page"] = pno
            v["_fig"] = {"page": pno,
                         "bbox": [round(x, 1) for x in v["bbox"]],
                         "source": v["source"], "drawings": v["drawings"],
                         "context": None, "text_lines": []}
        # Interleave by figure top: context is where the figure
        # starts, and its internal lines arrive after it.
        items = []
        vi = 0
        for it in lines:
            while vi < len(visuals) and visuals[vi]["bbox"][1] - 4 < it["bbox"][1]:
                items.append(visuals[vi])
                vi += 1
            items.append(it)
        items.extend(visuals[vi:])

        for item in items:
            if item["kind"] == "visual":
                if not started:
                    continue
                fig = item["_fig"]
                # A near-full-page region after a complete question
                # is a reference page (2014 periodic table mid-
                # Ciencias), not part of option D. Trailing same-
                # page D entries are its title lines; move them.
                if (pending is None and current is not None
                        and len(current["options"]) == 4
                        and item["bbox"][3] - item["bbox"][1] > 380):
                    pending = new_pending("section_reference")
                    d_entries = current["options"].get("D", [])
                    moved = [e for e in d_entries if e["page"] == pno]
                    current["options"]["D"] = [
                        e for e in d_entries if e["page"] != pno]
                    pending["lines"].extend(moved)
                    pending["pages"].append(pno)
                if pending is not None:
                    fig["context"] = "base"
                    pending["figures"].append(fig)
                    if pno not in pending["pages"]:
                        pending["pages"].append(pno)
                elif current is not None:
                    opt = current.get("current_option")
                    fig["context"] = f"option:{opt}" if opt else "stem"
                    current["figures"].append(fig)
                item["_fig"] = fig
                continue

            raw = item["raw"]
            if item["in_visual"] is not None:
                v = visuals[item["in_visual"]]
                if "_fig" in v:
                    v["_fig"]["text_lines"].append(raw)
                continue

            qm = QHEADER_RE.match(raw)
            if qm and int(qm.group(1)) in (next_number, next_number + 1) \
                    and int(qm.group(1)) <= expected \
                    and int(qm.group(1)) not in seen_numbers:
                started = True
                finish_question()
                close_pending()
                num = int(qm.group(1))
                seen_numbers.add(num)
                subj, label = subject_of.get(num, (None, section))
                current = {"number": num, "page": pno, "section": section,
                           "subject": subj, "subject_label": label,
                           "lines": [], "options": {}, "figures": [],
                           "current_option": None}
                while next_number in seen_numbers:
                    next_number += 1
                continue
            if qm and started:
                audit_notes.append(
                    f"p{pno}: out-of-sequence header {raw!r} "
                    f"(expected {next_number})")
                continue

            if started and next_number > expected and END_MARKERS.match(raw):
                finish_question()
                close_pending()
                stopped = True
                break

            if raw.upper() in SECTIONS and (
                current is None or len(current["options"]) == 4
            ):
                started = True
                section = raw.upper()
                close_pending()
                pending = new_pending("section_reference")
                continue

            if BASE_INTRO_RE.search(raw) and (
                current is None or len(current["options"]) == 4
                or pending is not None
            ):
                started = True
                if pending is not None and pending["kind"] == "explicit":
                    close_pending()
                if pending is None:
                    pending = new_pending("explicit")
                pending["kind"] = "explicit"
                pending["intro"] = (pending["intro"] + " " + item["text"]).strip()
                pending["_intro_open"] = not raw.rstrip().endswith((".", ":"))
                if pno not in pending["pages"]:
                    pending["pages"].append(pno)
                continue

            if not started:
                continue

            entry = {"text": item["text"], "raw": raw, "page": pno,
                     "bbox": [round(v, 1) for v in item["bbox"]]}

            if pending is not None and pending.get("_intro_open"):
                pending["intro"] = (pending["intro"] + " " + item["text"]).strip()
                pending["_intro_open"] = not raw.rstrip().endswith((".", ":"))
                continue

            # Alternative marker: expected next letter, at left margin.
            am = ALT_RE.match(raw)
            if current is not None and pending is None and am:
                letter = am.group(1).upper()
                want = "ABCD"[len(current["options"])] \
                    if len(current["options"]) < 4 else None
                if letter == want and item["bbox"][0] < 270:
                    text = re.sub(
                        rf"^\*{{0,2}}{letter}\)\*{{0,2}}\s*", "",
                        item["text"], flags=re.I)
                    current["options"][letter] = (
                        [{"text": text, "raw": am.group(2), "page": pno,
                          "bbox": entry["bbox"]}] if text else [])
                    current["current_option"] = letter
                    continue

            if pending is not None:
                pending["lines"].append(entry)
                if pno not in pending["pages"]:
                    pending["pages"].append(pno)
            elif current is not None and current.get("current_option"):
                current["options"][current["current_option"]].append(entry)
            elif current is not None:
                current["lines"].append(entry)
            else:
                # Text after a section header / before Q1 with no intro.
                pending = new_pending("section_reference")
                pending["lines"].append(entry)
                pending["pages"].append(pno)

    finish_question()
    close_pending()

    for g in base_groups:
        g["text"] = join_lines(g.pop("lines"))
        g.pop("_intro_open", None)
    explicit = {n: g for g in base_groups if g["kind"] == "explicit"
                for n in g["questions"]}
    reference = {}
    for g in base_groups:
        if g["kind"] == "section_reference":
            for n in g["questions"]:
                reference.setdefault(n, []).append(g["id"])

    out_questions = []
    for q in questions:
        stem = join_lines(q["lines"])
        group = explicit.get(q["number"])
        base_text = group["text"] if group else ""
        figures = list(q["figures"])
        if group:
            figures = group["figures"] + figures
        out_questions.append({
            "number": q["number"],
            "external_id": f"expanded:cefetmg-{year}-q{q['number']:03d}",
            "page": q["page"],
            "section": q["section"],
            "subject": q["subject"],
            "subject_label": q["subject_label"],
            "stem": stem,
            "base_text": base_text,
            "stem_with_base": (base_text + "\n\n" + stem).strip()
                              if base_text else stem,
            "base_group_id": group["id"] if group else None,
            "reference_group_ids": reference.get(q["number"], []),
            "alternatives": {k: join_lines(v)
                             for k, v in q["options"].items()},
            "figures": figures,
        })
    return {"cover": cover, "pages": len(doc),
            "questions": out_questions, "base_groups": base_groups,
            "audit_notes": audit_notes}


def parse_gabarito(path):
    """Key from filled-overlay drawings; see module docstring."""
    doc = pymupdf.open(path)
    page = doc[0]
    spans = [s for b in page.get_text("dict")["blocks"] if b["type"] == 0
             for l in b["lines"] for s in l["spans"]]
    numbers = []
    for s in spans:
        m = re.fullmatch(r"\s*0*(\d{1,3})\.?\s*", s["text"])
        if m and ("bold" in s["font"].lower() or "black" in s["font"].lower()):
            numbers.append({"n": int(m.group(1)), "bbox": s["bbox"]})
    # Dedupe (a number could repeat in a header) keeping first.
    seen, uniq = set(), []
    for it in numbers:
        if it["n"] not in seen:
            seen.add(it["n"])
            uniq.append(it)
    numbers = uniq

    letters = [s for s in spans if re.fullmatch(r"[A-D]", s["text"].strip())]
    annulled_spans = [s for s in spans if "ANULAD" in s["text"].upper()]
    changed_spans = [s for s in spans if "alterado" in s["text"].lower()]

    marks, circles = [], []
    for d in page.get_drawings():
        r = d["rect"]
        if not d["fill"] or not (5 < r.width < 15 and 5 < r.height < 15):
            continue
        center = ((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)
        if len(d["items"]) <= 4:
            marks.append(center)       # filled rect / disc = the key
        else:
            circles.append(center)     # letter-in-circle glyph compound

    key, problems = {}, []
    for num in numbers:
        nx0, ny0, nx1, ny1 = num["bbox"]
        ncy = (ny0 + ny1) / 2
        row_marks = [c for c in marks
                     if abs(c[1] - ncy) < 8 and nx1 - 4 < c[0] < nx1 + 78]
        row_letters = sorted(
            [s for s in letters
             if abs((s["bbox"][1] + s["bbox"][3]) / 2 - ncy) < 8
             and nx1 - 4 < s["bbox"][0] < nx1 + 78],
            key=lambda s: s["bbox"][0])
        row_circles = sorted(
            [c for c in circles
             if abs(c[1] - ncy) < 8 and nx1 - 4 < c[0] < nx1 + 78],
            key=lambda c: c[0])
        slots = ([(s["text"].strip(),
                   (s["bbox"][0] + s["bbox"][2]) / 2) for s in row_letters]
                 if row_letters else
                 [("ABCD"[i], c[0]) for i, c in enumerate(row_circles[:4])])
        is_annulled = any(
            abs((s["bbox"][1] + s["bbox"][3]) / 2 - ncy) < 10
            and s["bbox"][0] > nx0
            and s["bbox"][0] < nx1 + 78
            for s in annulled_spans)
        found = []
        for c in row_marks:
            if slots:
                letter = min(slots, key=lambda sl: abs(sl[1] - c[0]))[0]
                if letter not in found:
                    found.append(letter)
        found.sort()
        if is_annulled and not found:
            key[num["n"]] = {"letter": None, "annulled": True,
                             "also_correct": [], "marks": 0}
        elif len(found) == 1:
            key[num["n"]] = {"letter": found[0], "annulled": False,
                             "also_correct": [], "marks": len(row_marks)}
        elif len(found) > 1:
            key[num["n"]] = {"letter": found[0], "annulled": False,
                             "also_correct": found[1:],
                             "marks": len(row_marks)}
        else:
            problems.append(num["n"])
            key[num["n"]] = {"letter": None, "annulled": False,
                             "also_correct": [], "marks": 0}
    changed = []
    for s in changed_spans:
        cy = (s["bbox"][1] + s["bbox"][3]) / 2
        near = [n for n in numbers
                if abs((n["bbox"][1] + n["bbox"][3]) / 2 - cy) < 10
                and n["bbox"][0] > s["bbox"][2]]
        if near:
            changed.append(min(near, key=lambda n: n["bbox"][0])["n"])
    return {"key": {str(k): key[k] for k in sorted(key)},
            "problems": problems, "changed_questions": changed,
            "numbers_found": len(numbers), "marks_found": len(marks)}


def audit(booklet, gabarito):
    qs = booklet["questions"]
    expected = booklet["cover"]["expected"]
    alt_counts = Counter(len(q["alternatives"]) for q in qs)
    empty_alts = [(q["number"], k) for q in qs
                  for k, v in q["alternatives"].items() if not v.strip()]
    missing_alts = [q["number"] for q in qs if len(q["alternatives"]) != 4]
    empty_stems = [q["number"] for q in qs if not q["stem"].strip()]
    long_alts = [(q["number"], k, len(v)) for q in qs
                 for k, v in q["alternatives"].items() if len(v) > 700]
    fig_qs = [q["number"] for q in qs if q["figures"]]
    pua = sum(1 for q in qs for ch in q["stem_with_base"]
              if 0xE000 <= ord(ch) <= 0xF8FF)
    key = gabarito["key"] if gabarito else {}
    return {
        "expected": expected,
        "found": len(qs),
        "numbers_ok": [q["number"] for q in qs]
                      == list(range(1, len(qs) + 1)),
        "alt_count_distribution": dict(alt_counts),
        "missing_alternatives": missing_alts,
        "empty_alternatives": empty_alts,
        "empty_stems": empty_stems,
        "overlong_alternatives": long_alts,
        "figure_questions": fig_qs,
        "figure_regions_total": sum(len(q["figures"]) for q in qs),
        "base_groups": [
            {"id": g["id"], "kind": g["kind"], "questions": g["questions"],
             "chars": len(g["text"]), "figures": len(g["figures"]),
             "intro": g["intro"][:110]}
            for g in booklet["base_groups"]],
        "gabarito_parsed": sum(1 for v in key.values()
                               if v["letter"] or v["annulled"]),
        "gabarito_annulled": [int(k) for k, v in key.items() if v["annulled"]],
        "gabarito_double": [int(k) for k, v in key.items()
                            if v["also_correct"]],
        "gabarito_problems": gabarito["problems"] if gabarito else None,
        "private_use_chars_in_stems": pua,
        "notes": booklet["audit_notes"],
    }


def main(argv):
    years = [int(a) for a in argv] or [2025, 2014]
    for year in years:
        prova_name, gab_name = MANIFEST[year]
        booklet = extract_booklet(PDF_DIR / prova_name, year)
        gabarito = parse_gabarito(PDF_DIR / gab_name) if gab_name else None
        if gabarito:
            for q in booklet["questions"]:
                entry = gabarito["key"].get(str(q["number"]), {})
                q["correct"] = entry.get("letter")
                q["annulled"] = entry.get("annulled", False)
                q["also_correct"] = entry.get("also_correct", [])
        report = audit(booklet, gabarito)
        data = {"year": year, "prova_pdf": prova_name,
                "gabarito_pdf": gab_name, "pages": booklet["pages"],
                "cover": booklet["cover"], "audit": report,
                "base_groups": booklet["base_groups"],
                "questions": booklet["questions"],
                "gabarito": gabarito}
        out = HERE / f"proto-{year}.json"
        out.write_text(json.dumps(data, ensure_ascii=False, indent=1))
        print(f"{year}: {report['found']}/{report['expected']} questions, "
              f"alts={report['alt_count_distribution']}, "
              f"emptyAlts={report['empty_alternatives']}, "
              f"emptyStems={report['empty_stems']}, "
              f"figureQs={len(report['figure_questions'])}"
              f"{report['figure_questions']}, "
              f"gabarito={report['gabarito_parsed']} parsed "
              f"annulled={report['gabarito_annulled']} "
              f"double={report['gabarito_double']} "
              f"problems={report['gabarito_problems']}")
        for g in report["base_groups"]:
            print(f"  {g['id']} {g['kind']} Q{g['questions']} "
                  f"chars={g['chars']} figs={g['figures']} :: {g['intro']}")
        if report["notes"]:
            print("  notes:", report["notes"])
        print(f"  -> {out}")


if __name__ == "__main__":
    main(sys.argv[1:])
