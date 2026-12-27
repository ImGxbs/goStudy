#!/usr/bin/env python3
"""Extract UPE SSA objective booklets from official PDFs (2026-12-26).

Scope: SSA1/2/3 dia1+dia2, processo 2013-2027 (manifest.json).
Single column, "N." question headers at the left margin,
alternatives a)-e); dia1 foreign-language variants repeat the
same numbers (Inglês then Espanhol). Styled lines preserve
bold/italic/underline; shared base texts attach to dependents.
"""
import json
import re
import sys
from pathlib import Path

import unicodedata

import pymupdf

SUP = str.maketrans("0123456789+-=()ni x", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ ˣ")
SUB = str.maketrans("0123456789+-=()aeoxn", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₙ")


def clean(s):
    s = "".join(
        unicodedata.normalize("NFKC", ch) if 0x1D400 <= ord(ch) <= 0x1D7FF else ch
        for ch in s
    )
    s = "".join(ch if ord(ch) >= 32 or ch in "\t" else " " for ch in s)
    s = (
        s.replace("\xa0", " ")
        .replace("\u00ad", "")
        .replace("\u2010", "-")
        .replace("\uf061", "α")
        .replace("\uf062", "β")
        .replace("\uf063", "γ")
        .replace("\uf064", "δ")
        .replace("\uf065", "ε")
        .replace("\uf070", "π")
        .replace("\uf0d6", "√")
        .replace("\uf0b1", "±")
        .replace("\uf0b3", "≥")
        .replace("\uf0a3", "≤")
        .replace("\uf0b9", "≠")
        .replace("\uf0d7", "×")
        .replace("\uf0b8", "÷")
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
    x0, y0, x1, y1 = span["bbox"]
    underline = any(
        abs(uy - y1) < 3 and ux0 < x1 - 2 and ux1 > x0 + 2 and (ux1 - ux0) > 8
        for ux0, uy, ux1 in underlines
    )
    return bold, italic, underline


def styled_line(line, underlines):
    spans = [s for s in line["spans"] if clean(s["text"]) or s["text"] == " "]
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





def page_lines(page, two_column=False):
    underlines = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height < 1.2 and r.width > 8:
            underlines.append((r.x0, (r.y0 + r.y1) / 2, r.x1))
    lines = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            raw = clean("".join(s["text"] for s in line["spans"]))
            if not raw:
                continue
            x0, y0, x1, y1 = line["bbox"]
            origin_y = min(s["origin"][1] for s in line["spans"])
            if origin_y < 38 or origin_y > page.rect.height - 34:
                continue
            if max(s["size"] for s in line["spans"]) < 6.5:
                continue
            lines.append(
                {
                    "kind": "line",
                    "bbox": (x0, y0, x1, y1),
                    "raw": raw,
                    "text": styled_line(line, underlines),
                    "fonts": " ".join(s["font"] for s in line["spans"]),
                    "size": max(s["size"] for s in line["spans"]),
                }
            )
    if two_column:
        mid = page.rect.width / 2
        lines.sort(key=lambda it: (0 if it["bbox"][0] < mid else 1, round(it["bbox"][1] / 8), it["bbox"][0]))
    else:
        lines.sort(key=lambda it: (round(it["bbox"][1] / 8), it["bbox"][0]))
    merged = []
    for it in lines:
        if (
            merged
            and abs(merged[-1]["bbox"][1] - it["bbox"][1]) < 3
            and -2 <= it["bbox"][0] - merged[-1]["bbox"][2] < 25
            and not (two_column and (merged[-1]["bbox"][0] < page.rect.width / 2) != (it["bbox"][0] < page.rect.width / 2))
        ):
            prev = merged[-1]
            prev["raw"] = (prev["raw"] + " " + it["raw"]).strip()
            prev["text"] = (prev["text"] + " " + it["text"]).strip()
            prev["bbox"] = (
                min(prev["bbox"][0], it["bbox"][0]),
                min(prev["bbox"][1], it["bbox"][1]),
                max(prev["bbox"][2], it["bbox"][2]),
                max(prev["bbox"][3], it["bbox"][3]),
            )
            prev["size"] = max(prev["size"], it["size"])
        else:
            merged.append(dict(it))
    return merged


def page_visuals(page):
    visuals = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] == 1:
            x0, y0, x1, y1 = block["bbox"]
            if x1 - x0 > 25 and y1 - y0 > 12 and y0 > 38 and y1 < page.rect.height - 34:
                visuals.append(
                    {"kind": "visual", "bbox": block["bbox"], "bbox_raw": block["bbox"], "source": "image"}
                )
    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.y0 < 38 or r.y1 > page.rect.height - 34 or r.width < 3 or r.height < 3:
            continue
        if r.height < 4 and r.width > 25:
            continue
        if r.width > 500 and r.height > 650:
            continue
        drawings.append(r)
    clusters = []
    for r in drawings:
        placed = False
        for c in clusters:
            if r.intersects(pymupdf.Rect(c.x0 - 8, c.y0 - 8, c.x1 + 8, c.y1 + 8)):
                c.include_rect(r)
                placed = True
                break
        if not placed:
            clusters.append(pymupdf.Rect(r))
    changed = True
    while changed:
        changed = False
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                if clusters[i].intersects(
                    pymupdf.Rect(clusters[j].x0 - 8, clusters[j].y0 - 8, clusters[j].x1 + 8, clusters[j].y1 + 8)
                ):
                    clusters[i].include_rect(clusters[j])
                    del clusters[j]
                    changed = True
                    break
            if changed:
                break
    for c in clusters:
        if c.width > 45 and c.height > 28:
            visuals.append(
                {
                    "kind": "visual",
                    "bbox": (c.x0, c.y0, c.x1, c.y1),
                    "bbox_raw": (c.x0, c.y0, c.x1, c.y1),
                    "source": "vector",
                }
            )
    visuals.sort(key=lambda v: -(v["bbox"][2] - v["bbox"][0]) * (v["bbox"][3] - v["bbox"][1]))
    kept = []
    for v in visuals:
        r = pymupdf.Rect(v["bbox"])
        area = r.width * r.height
        if any((r & pymupdf.Rect(k["bbox"])).get_area() > 0.82 * area for k in kept):
            continue
        kept.append(v)
    return kept


def join_lines(lines):
    out = []
    for entry in lines:
        text = (entry["text"] if isinstance(entry, dict) else entry).strip()
        if not text:
            continue
        if out and out[-1].endswith("-") and text[:1].islower():
            out[-1] = out[-1][:-1] + text
        elif out and out[-1].endswith("\u00ad"):
            out[-1] = out[-1][:-1] + text
        elif out and not out[-1].endswith(("\n\n", ":")) and len(out[-1]) > 55 and text[:1].islower():
            out[-1] += " " + text
        else:
            out.append(text)
    return "\n".join(out).strip()



SECTION_RE = re.compile(
    r"^(LÍNGUA PORTUGUESA|PORTUGUÊS|LITERATURA|MATEMÁTICA|INGLÊS|ESPANHOL|"
    r"LÍNGUA INGLESA|LÍNGUA ESPANHOLA|FILOSOFIA|SOCIOLOGIA|HISTÓRIA|GEOGRAFIA|"
    r"BIOLOGIA|QUÍMICA|FÍSICA|ARTES|EDUCAÇÃO FÍSICA|"
    r"LINGUAGENS E SUAS TECNOLOGIAS|CIÊNCIAS HUMANAS E SOCIAIS APLICADAS|"
    r"CIÊNCIAS HUMANAS E SOCIAIS|CIÊNCIAS DA NATUREZA E SUAS TECNOLOGIAS|"
    r"MATEMÁTICA E SUAS TECNOLOGIAS|CIÊNCIAS DA NATUREZA|CIÊNCIAS HUMANAS)(\s*[–-].*)?\s*$"
)
RANGE_HEAD_RE = re.compile(
    r"^Quest(ões|oes) de 0*\d{1,2} a 0*\d{1,2}(\s*\(Opção (Inglês|Espanhol)\))?\s*$", re.I
)
TERMINATOR_RE = re.compile(
    r"^(RASCUNHO|ATENÇÃO!|PROPOSTA DE TEMA PARA A REDAÇÃO|REDAÇÃO - RASCUNHO|"
    r"FOLHA DE RESPOSTA|TABELA PERIÓDICA|CLASSIFICAÇÃO PERIÓDICA)\b",
    re.I,
)
PENDING_HEAD_RE = re.compile(
    r"^(\*{0,2}(Texto|Text|TEXTO|TEXT)\s*\d|Leia\b|Observe\b|Analise\b|Considere\b|"
    r"Para responder\b|As questões\b|Questões de\b|Questions?\b|Texto para\b|"
    r"Text for\b|O texto a seguir\b|Os textos\b|Charge\b|Tirinha\b)",
    re.I,
)
RANGE_RE = re.compile(
    r"(?:quest(?:ões|ão)|questions?|cuestiones|cuestión)\s+"
    r"(?:de\s+|for\s+)?0*(\d{1,2})\s*(?:,\s*0*\d{1,2}\s*)?(?:a|e|à|-|and|y)\s*0*(\d{1,2})",
    re.I,
)
SINGLE_RE = re.compile(r"(?:questão|question|cuestión)\s+0*(\d{1,2})\b", re.I)
LABEL_RE = re.compile(r"\b(Texto|Text)\s*(\d)\b", re.I)


def parse_variant_range(entry):
    raw = entry.get("languageVariantRange")
    if not raw:
        return None
    m = re.match(r"(\d+)-(\d+)", str(raw))
    return (int(m.group(1)), int(m.group(2))) if m else None


def extract(entry, base=Path("/tmp/upe-work")):
    doc = pymupdf.open(base / entry["localFile"])
    expected = entry["expected"]
    alternatives = entry.get("alternatives") or 5
    variant = parse_variant_range(entry)
    vlen = variant[1] - variant[0] + 1 if variant else 0
    physical_expected = expected + vlen

    def slot_for(physical):
        """physical 1-based sequence -> (printed number, variant|None)"""
        if not variant:
            return physical, None
        v0, v1 = variant
        if physical <= v1:
            return physical, ("ingles" if physical >= v0 else None)
        if physical <= v1 + vlen:
            return v0 + (physical - v1 - 1), "espanhol"
        return physical - vlen, None

    questions, pending_log, sections = [], [], []
    current = None
    pending = None
    shared = None
    next_physical = 1
    started = False
    section_seen = False
    current_language = None
    current_section = None
    terminated = False
    letters = "ABCDE"[:alternatives]
    lower_letters = letters.lower()

    def finish():
        nonlocal current
        if current:
            implicit = current.pop("implicit", [])
            if implicit:
                if not current["options"] and len(implicit) == alternatives:
                    # Markerless options (marker glyphs are images):
                    # five indented lines are the alternatives.
                    for letter, group in zip(letters, implicit):
                        current["options"][letter] = group
                        current.setdefault("option_positions", {})[letter] = {
                            "page": group[0]["page"],
                            "bbox": group[0]["bbox"],
                        }
                else:
                    for group in implicit:
                        current["lines"].extend(group)
            questions.append(current)
            current = None

    def new_pending(heading=""):
        return {"heading": heading, "lines": [], "visuals": [], "from": None, "to": None,
                "section": current_section, "language": current_language}

    def resolve_pending():
        nonlocal pending, shared
        if not pending:
            return
        text = pending["heading"] + " " + " ".join(l["text"] for l in pending["lines"][:6])
        want_num, _ = slot_for(next_physical)
        m = RANGE_RE.search(text)
        if m:
            pending["from"], pending["to"] = int(m.group(1)), int(m.group(2))
        else:
            m = SINGLE_RE.search(text)
            if m and ("base" in text.lower() or "for" in text.lower() or "para" in text.lower()):
                pending["from"] = pending["to"] = int(m.group(1))
        if pending["from"] is not None:
            # Variant restart: espanhol pending ranges repeat numbers.
            shared = pending
        elif pending["heading"] or pending["lines"] or pending["visuals"]:
            pending["from"] = pending["to"] = want_num
            shared = pending
        pending = None

    for pno in range(1, len(doc) + 1):
        if terminated:
            break
        page = doc[pno - 1]
        lines = page_lines(page)
        visuals = page_visuals(page)
        items = []
        vi = 0
        visuals.sort(key=lambda v: (v["bbox"][1], v["bbox"][0]))
        for it in lines:
            while vi < len(visuals) and visuals[vi]["bbox"][3] - 6 < it["bbox"][1]:
                items.append(visuals[vi])
                vi += 1
            items.append(it)
        items.extend(visuals[vi:])
        prev_y = None
        for item in items:
            if item["kind"] == "visual":
                if not section_seen and not started:
                    continue
                if terminated:
                    continue
                target = pending or current or shared
                if target is None:
                    if section_seen:
                        pending = new_pending()
                        target = pending
                    else:
                        continue
                if any(v["page"] == pno and v["bbox"] == item["bbox"] for v in target["visuals"]):
                    continue
                target["visuals"].append(
                    {
                        "page": pno,
                        "bbox": item["bbox"],
                        "bbox_raw": item.get("bbox_raw") or item["bbox"],
                        "source": item["source"],
                        "after_lines": len(target.get("lines", [])),
                        "after_option": target.get("current_option") if target is current else None,
                    }
                )
                continue
            raw = item["raw"]
            gap = item["bbox"][1] - prev_y if prev_y is not None else 0
            prev_y = item["bbox"][3]
            # Headers/footers that survive page_lines geometry.
            if re.match(r"^(SSA\b.*|Página \d+|\d{1,2}º Dia|[12]º DIA)$", raw) and (
                item["bbox"][1] < 40 or item["bbox"][1] > page.rect.height - 60
            ):
                continue
            if pno == 1:
                # Cover page lists every section; it is not content.
                continue
            raw_plain = re.sub(r"\*+|</?u>", "", raw).strip()
            # OCR banners lose accents/spaces; compare deaccented.
            import unicodedata

            raw_fold = "".join(
                c
                for c in unicodedata.normalize("NFKD", raw_plain)
                if not unicodedata.combining(c)
            ).upper()
            section_fold = re.match(
                r"^(LINGUA PORTUGUESA|PORTUGUES|LITERATURA|MATEMATICA|INGLES|ESPANHOL|"
                r"LINGUA INGLESA|LINGUA ESPANHOLA|FILOSOFIA|SOCIOLOGIA|HISTORIA|GEOGRAFIA|"
                r"BIOLOGIA|QUIMICA|FISICA|ARTES|EDUCACAO FISICA|"
                r"LINGUAGENS E SUAS TECNOLOGIAS|CIENCIAS HUMANAS E SOCIAIS APLICADAS|"
                r"CIENCIAS HUMANAS E SOCIAIS|CIENCIAS DA NATUREZA E SUAS TECNOLOGIAS|"
                r"MATEMATICA E SUAS TECNOLOGIAS|CIENCIAS DA NATUREZA|CIENCIAS HUMANAS)"
                r"(\s*[–-].*)?\s*$",
                raw_fold,
            )
            if SECTION_RE.match(raw_plain) or RANGE_HEAD_RE.match(raw_plain) or section_fold:
                sections.append({"section": raw, "page": pno, "before": next_physical})
                section_seen = True
                current_section = raw
                if "INGL" in raw.upper():
                    current_language = "ingles"
                elif "ESPANH" in raw.upper():
                    current_language = "espanhol"
                if current is not None and len(current["options"]) >= 3:
                    finish()
                if pending is None and next_physical <= physical_expected:
                    pending = new_pending()
                continue
            if (
                TERMINATOR_RE.search(raw)
                or re.match(
                    r"^(RASCUNHO|ATENCAO!|ATENCAO\s*$|PROPOSTA DE TEMA PARA A REDACAO|REDACAO - RASCUNHO|FOLHA DE RESPOSTA)",
                    "".join(
                        c
                        for c in __import__("unicodedata").normalize("NFKD", raw)
                        if not __import__("unicodedata").combining(c)
                    ).upper(),
                )
            ) and len(raw) < 80 and (
                started or section_seen
            ):
                # Redação proposta sits before the objective part in
                # SSA3 dia1: only terminate once questions started,
                # or when every slot is already collected.
                if started and (
                    next_physical > physical_expected
                    or (current is not None and len(current["options"]) == alternatives)
                    or re.match(r"^(RASCUNHO|ATENÇÃO!|ATENCAO!|ATENCAO\s*$)", raw, re.I)
                ):
                    finish()
                    terminated = True
                    break
                if not started:
                    # Skip redação/instruction front matter entirely.
                    section_seen = False
                    pending = None
                    continue
            if not section_seen and not started:
                # Cover / identificação / instruções: only a question
                # header at the left margin can open collection when
                # a booklet carries no section banner at all.
                m = re.match(r"^0*1\.\s+\S", raw)
                if not (m and item["bbox"][0] <= 55 and pno > 2):
                    continue
            want_num, want_variant = slot_for(next_physical)
            # Question header: "N. text" or bare "N." at left margin.
            qnum = None
            rest = ""
            m = re.match(r"^\*{0,2}0*(\d{1,2})\.?\*{0,2}\s*(.*)$", raw)
            if m and "." not in raw.split()[0] and m.group(2):
                # Bare "32 Em texto..." (booklet typo, no period):
                # only at the margin after a complete question.
                if not (
                    item["bbox"][0] <= 55
                    and m.group(2)[:1].isupper()
                    and (
                        current is None
                        or len(current["options"]) == alternatives
                        or pending is not None
                    )
                ):
                    m = None
            if (
                m
                and (
                    int(m.group(1)) == want_num
                    or (
                        # Dropped tens digit in the text layer
                        # (2022 SSA2 dia2 Q11/Q22 printed "1."/"2.").
                        want_num > 10
                        and int(m.group(1)) == want_num % 10
                        and (
                            (
                                current is not None
                                and len(current["options"]) == alternatives
                            )
                            or pending is not None
                        )
                    )
                )
                and next_physical <= physical_expected
                and (
                    item["bbox"][0] <= 60
                    or (
                        not m.group(2)
                        and item["bbox"][0] <= 85
                        and current is not None
                        and len(current["options"]) == alternatives
                    )
                    or (
                        # Two-column pages: right-column headers.
                        170 <= item["bbox"][0] <= 380
                        and (
                            not m.group(2)
                            or re.sub(r"\*+|</?u>", "", m.group(2))[:1].isupper()
                        )
                        and (
                            current is None
                            or len(current["options"]) == alternatives
                            or pending is not None
                            or len(current["lines"]) >= 3
                        )
                    )
                )
                and (section_seen or started or next_physical == 1)
                and (
                    current is None
                    or len(current["options"]) >= 1
                    or pending is not None
                    or item["bbox"][1] < 90
                    or (
                        len(current["lines"]) >= 3
                        and m.group(2)[:1].isupper()
                    )
                )
                and not (
                    item["bbox"][0] > 55
                    and current is not None
                    and len(current["options"]) < alternatives
                    and pending is None
                    and not (
                        len(current["lines"]) >= 3
                        and m.group(2)[:1].isupper()
                    )
                    and not (
                        item["bbox"][1] < 90
                        and len(m.group(2)) > 30
                        and m.group(2)[:1].isupper()
                    )
                )
                # A bare numbered paragraph inside a base text is
                # indented or follows no option block; require the
                # previous question to be option-complete when the
                # header text looks like a list item continuation.
                and not (
                    current is not None
                    and len(current["options"]) < alternatives
                    and pending is None
                    and len(m.group(2)) > 0
                    and m.group(2)[:1].islower()
                    and not entry.get("ocr")
                )
            ):
                qnum = want_num
                rest = re.sub(
                    r"^\*{0,2}0*\d{1,2}\.?\*{0,2}\s*", "", item["text"]
                ).strip()
            if qnum is None and entry.get("ocr") and m and item["bbox"][0] <= 75:
                # OCR cascade recovery: a real header a few slots
                # ahead resyncs the sequence; skipped slots stay
                # absent rather than poisoning the rest.
                for cand in range(next_physical, min(next_physical + 5, physical_expected + 1)):
                    cand_num, _ = slot_for(cand)
                    if int(m.group(1)) == cand_num and cand > next_physical:
                        next_physical = cand
                        want_num, want_variant = slot_for(next_physical)
                        qnum = want_num
                        rest = re.sub(
                            r"^\*{0,2}0*\d{1,2}\.?\*{0,2}\s*", "", item["text"]
                        ).strip()
                        break
            if qnum is not None:
                finish()
                if pending is not None:
                    resolve_pending()
                started = True
                variant_label = want_variant
                if variant_label and current_language:
                    variant_label = current_language
                current = {
                    "number": qnum,
                    "physical": next_physical,
                    "variant": variant_label,
                    "section": current_section,
                    "page": pno,
                    "lines": (
                        [{"text": rest, "page": pno, "bbox": item["bbox"]}] if rest else []
                    ),
                    "options": {},
                    "visuals": [],
                    "shared": shared
                    if shared and shared["from"] is not None and shared["from"] <= qnum <= shared["to"]
                    else None,
                }
                if shared and qnum >= (shared["to"] or 0) and variant_label != "ingles":
                    shared = None
                elif shared and variant_label == "espanhol" and qnum >= (shared["to"] or 0):
                    shared = None
                next_physical += 1
                continue
            if (
                current is None
                and entry.get("ocr")
                and started
                and pending is not None
                and pending["lines"]
                and re.match(r"^\*{0,2}[aA]\)\*{0,2}\s*", item["text"])
                and next_physical <= physical_expected
            ):
                # Header dropped by OCR: pending base/stem lines
                # belong to the wanted slot, options start now.
                resolve_pending()
                want_num, want_variant = slot_for(next_physical)
                current = {
                    "number": want_num,
                    "physical": next_physical,
                    "variant": want_variant,
                    "section": current_section,
                    "page": pno,
                    "lines": [],
                    "options": {},
                    "visuals": [],
                    "shared": shared,
                }
                next_physical += 1
            if current is None:
                if pending is None:
                    pending = new_pending()
                if not pending["heading"] and not pending["lines"] and PENDING_HEAD_RE.search(raw):
                    pending["heading"] = item["text"]
                else:
                    pending["lines"].append(
                        {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                    )
                continue
            # Implicit question start: header missing from the text
            # layer (2022 SSA3 dia1 Q41). A fresh a) block after a
            # complete question splits it; stem lines that landed
            # in option E on a later page move to the new stem.
            if (
                current is not None
                and (
                    len(current["options"]) == alternatives
                    or (entry.get("ocr") and len(current["options"]) >= 3)
                )
                and re.match(r"^\*{0,2}[aA]\)\*{0,2}\s+", item["text"])
                and next_physical <= physical_expected
            ):
                last = letters[-1]
                e_lines = current["options"].get(last, [])
                stem_lines = []
                if e_lines:
                    first_page = e_lines[0]["page"]
                    stem_lines = [l for l in e_lines[1:] if l["page"] > first_page]
                    if stem_lines:
                        current["options"][last] = [
                            l for l in e_lines if l not in stem_lines
                        ]
                finish()
                want_num, want_variant = slot_for(next_physical)
                current = {
                    "number": want_num,
                    "physical": next_physical,
                    "variant": want_variant,
                    "section": current_section,
                    "page": stem_lines[0]["page"] if stem_lines else pno,
                    "lines": stem_lines,
                    "options": {},
                    "visuals": [],
                    "shared": None,
                }
                next_physical += 1
            # Alternatives a)..e) (lowercase; some eras uppercase).
            parts = re.split(
                r"\*{0,2}(?<![A-Za-zÀ-ÿ(])([a-eA-E])\)\*{0,2}(?:\s+|(?=\d)|$)", item["text"]
            )
            inline = [p.upper() for p in parts[1::2]] if len(parts) > 2 else []
            prefix = re.sub(r"</?[a-z]+>|\*+", "", parts[0]).strip()
            # Sequential from the next expected letter, no repeats.
            expected_next = (
                letters[len(current["options"])] if len(current["options"]) < alternatives else None
            )
            sequential = (
                bool(inline)
                and len(set(inline)) == len(inline)
                and not (set(inline) & set(current["options"]))
                and (inline[0] == expected_next or (current["options"] and not prefix))
                and (item["bbox"][0] <= 120 or not prefix or inline[0] == "A")
            )
            if sequential:
                if prefix and current.get("current_option"):
                    current["options"][current["current_option"]].append(
                        {"text": parts[0].strip(), "page": pno, "bbox": item["bbox"]}
                    )
                elif prefix:
                    current["lines"].append(
                        {"text": parts[0].strip(), "page": pno, "bbox": item["bbox"]}
                    )
                for i, letter in enumerate(inline):
                    text = parts[2 * i + 2].strip()
                    current["options"][letter] = (
                        [{"text": text, "page": pno, "bbox": item["bbox"]}] if text else []
                    )
                    current.setdefault("option_positions", {})[letter] = {
                        "page": pno,
                        "bbox": item["bbox"],
                    }
                current["current_option"] = inline[-1]
                continue
            # Bare alternative marker alone on the line (graphic options).
            mb = re.match(r"^\*{0,2}([a-eA-E])\)\*{0,2}$", raw)
            if (
                mb
                and mb.group(1).upper() not in current["options"]
                and (mb.group(1).upper() == expected_next or current["options"])
                and item["bbox"][0] <= 460
            ):
                letter = mb.group(1).upper()
                current["options"][letter] = []
                current.setdefault("option_positions", {})[letter] = {
                    "page": pno,
                    "bbox": item["bbox"],
                }
                current["current_option"] = letter
                continue
            complete = len(current["options"]) == alternatives
            if complete and pending is None and (
                PENDING_HEAD_RE.search(raw)
                or RANGE_RE.search(raw)
                or (item["bbox"][0] <= 48 and gap > 20 and len(raw) > 25)
                or (item["bbox"][0] <= 48 and re.match(r"^[A-ZÀ-Ú][^a-z]{8,}$", raw))
            ):
                pending = new_pending(heading=item["text"] if PENDING_HEAD_RE.search(raw) else "")
                if not pending["heading"]:
                    pending["lines"].append(
                        {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                    )
                finish()
                continue
            if pending is not None:
                pending["lines"].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
            elif current.get("current_option"):
                # Continuation: nearest option marker column wins for
                # inline grids (same row band).
                target = current["current_option"]
                positions = current.get("option_positions", {})
                if positions and item["bbox"][0] > 120:
                    same_band = [
                        l
                        for l, pos in positions.items()
                        if pos["page"] == pno and pos["bbox"][1] <= item["bbox"][1] + 4
                    ]
                    if same_band:
                        target = max(
                            same_band,
                            key=lambda l: (
                                positions[l]["bbox"][1],
                                -abs(positions[l]["bbox"][0] - item["bbox"][0]),
                            ),
                        )
                current["options"][target].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
            elif (
                not current["options"]
                and 55 <= item["bbox"][0] <= 85
                and len(raw) <= 130
                and current["lines"]
            ):
                current.setdefault("implicit", []).append(
                    [{"text": item["text"], "page": pno, "bbox": item["bbox"]}]
                )
            elif (
                not current["options"]
                and current.get("implicit")
                and item["bbox"][0] <= 48
            ):
                current["implicit"][-1].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
            else:
                current["lines"].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
    finish()
    # Extend label-based shared texts: "Texto 1" serving Q1 also
    # serves later questions that cite Texto 1, until another text.
    for idx, q in enumerate(questions):
        q.pop("current_option", None)
        q["prompt"] = join_lines(q["lines"])
        q["option_lines"] = q["options"]
        q["options"] = {k: join_lines(v) for k, v in q["options"].items()}
    for idx, q in enumerate(questions):
        shared = q.get("shared")
        if not shared:
            continue
        label = LABEL_RE.search(shared.get("heading", ""))
        if not label:
            continue
        want = (label.group(1).lower(), label.group(2))
        for later in questions[idx + 1:]:
            if later.get("shared") is shared:
                continue
            if later["section"] != q["section"] or later["variant"] != q["variant"]:
                break
            found = {
                (a.lower(), b) for a, b in LABEL_RE.findall(later["prompt"])
            }
            if want in found:
                later["shared"] = shared
                shared["to"] = max(shared["to"] or 0, later["number"])
    for q in questions:
        if q.get("shared"):
            s = q["shared"]
            q["shared"] = {
                "from": s["from"],
                "to": s["to"],
                "heading": s["heading"],
                "text": join_lines(s["lines"]),
                "lines": s["lines"],
                "visuals": s["visuals"],
            }
    return {
        "key": entry["key"],
        "year": entry["year"],
        "pages": len(doc),
        "questions": questions,
        "pendingLog": pending_log,
        "sections": sections,
    }


if __name__ == "__main__":
    manifest = json.load(open(Path(__file__).parent / "manifest.json"))
    keys = sys.argv[1:]
    outdir = Path("/tmp/upe-work/extracted")
    outdir.mkdir(parents=True, exist_ok=True)
    for entry in manifest:
        if keys and entry["key"] not in keys:
            continue
        if not entry.get("textLayer", True):
            print(f"{entry['key']}: scanned, skipped (OCR path)")
            continue
        data = extract(entry)
        (outdir / f"{entry['key']}.json").write_text(json.dumps(data, ensure_ascii=False))
        qs = data["questions"]
        variant = parse_variant_range(entry)
        physical = entry["expected"] + (variant[1] - variant[0] + 1 if variant else 0)
        bad = [
            (q["number"], q["variant"], sorted(q["options"]))
            for q in qs
            if len(q["options"]) != (entry.get("alternatives") or 5)
        ]
        empty = [q["number"] for q in qs if not q["prompt"].strip()]
        print(
            f"{entry['key']}: {len(qs)}/{physical} questions, "
            f"{sum(len(q['options']) == (entry.get('alternatives') or 5) for q in qs)} full options, "
            f"{sum(bool(q['visuals']) for q in qs)} with visuals, "
            f"{sum(bool(q['shared']) for q in qs)} shared, "
            f"bad={bad[:10]} emptyPrompt={empty} sections={len(data['sections'])}"
        )
