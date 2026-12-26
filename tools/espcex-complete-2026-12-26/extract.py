#!/usr/bin/env python3
"""Extract EsPCEx objective booklets from official PDFs (2026-12-26).

Scope: canonical objective booklets 2005-2026 (manifest.json).
Pre-2026 single column, bare question number at left margin,
alternatives [A]-[E]; 2026 VUNESP two-column, QUESTÃO NN,
alternatives (A)-(E). Styled lines preserve bold/italic/
underline; shared base texts attach to dependent questions.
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



HEADER_RE = re.compile(
    r"^(Pág\.\s*\d+|.*(Modelo|MODELO)\s*[A-F]\s*(Pág\.\s*\d+)?|"
    r"Provas? de .*Modelo [A-F].*|EPCE\d+.*|Confidencial até o momento.*|"
    r"\d{6})$"
)
SECTION_RE = re.compile(
    r"^PROVA DE (PORTUGUÊS|FÍSICA|QUÍMICA|MATEMÁTICA|GEOGRAFIA|HISTÓRIA|INGLÊS|"
    r"ESPANHOL|FÍSICA/QUÍMICA|GEOGRAFIA/HISTÓRIA|FÍSICA E QUÍMICA|"
    r"GEOGRAFIA E HISTÓRIA|LÍNGUA ESTRANGEIRA)\s*$"
)
TERMINATOR_RE = re.compile(
    r"^(ORIENTAÇÃO PARA A PROVA DE REDAÇÃO|PROVA DE REDAÇÃO|"
    r"INSTRUÇÕES PARA A REDAÇÃO|PROPOSTA DE REDAÇÃO|REDAÇÃO)\b"
    r"|Tabela Periódica|Classificação Periódica|FOLHA DE RASCUNHO|RASCUNHO$",
    re.I,
)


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
            if origin_y < 34 or origin_y > page.rect.height - 28:
                continue
            if HEADER_RE.match(raw):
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
            if x1 - x0 > 25 and y1 - y0 > 12 and y0 > 35 and y1 < page.rect.height - 28:
                visuals.append(
                    {"kind": "visual", "bbox": block["bbox"], "bbox_raw": block["bbox"], "source": "image"}
                )
    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.y0 < 35 or r.y1 > page.rect.height - 28 or r.width < 3 or r.height < 3:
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


RANGE_RE = re.compile(
    r"(?:quest(?:ões|ão|ôes)|questions?)\s+(?:de\s+)?0*(\d{1,2})\s*(?:,\s*0*\d{1,2}\s*)?(?:a|e|à|-|and)\s*0*(\d{1,2})",
    re.I,
)
SINGLE_RE = re.compile(r"questão\s+0*(\d{1,2})\b", re.I)
SHARED_HINT = re.compile(
    r"(questões|questão|Questions|Question|texto|leia|observe|analise|considere|charge|tirinha|poema|trecho|imagem|gráfico|tabela|quadro|anúncio|cartaz|fragmento|responda)",
    re.I,
)
STRONG_SHARED_RE = re.compile(
    r"^(\*{0,2}(TEXTO|Texto|Textos)\b|Leia\b|Observe\b|Considere\b|Para responder\b|"
    r"Após a leitura\b|O texto\b|As questões\b|INSTRUÇÕES\b.*quest)",
    re.I,
)


def extract(entry, base=Path("/tmp/espcex-work")):
    doc = pymupdf.open(base / entry["localFile"])
    expected = entry["expected"]
    alternatives = entry["alternatives"]
    two_column = entry["year"] >= 2026
    questions, pending_log, sections = [], [], []
    current = None
    pending = None
    shared = None
    next_number = 1
    started = False
    terminated = False
    last_long_min = 0
    letters = "ABCDE"[:alternatives]
    # 2005 idioma: Inglês 29-42 then Espanhol 29-42 renumbered;
    # extraction continues to 56 physical slots (29-42 ES = 43-56
    # here, split back in assemble).
    physical_expected = 56 if entry["key"] == "2005-fisica-quimica-idioma" else expected

    def finish():
        nonlocal current
        if current:
            questions.append(current)
            current = None

    def new_pending(heading=None):
        return {"heading": heading or "", "lines": [], "visuals": [], "from": None, "to": None}

    def resolve_pending_range():
        nonlocal pending, shared
        if not pending:
            return
        text = pending["heading"] + " " + " ".join(l["text"] for l in pending["lines"][:4])
        if re.search(r"próxima questão|questão proposta|questões propostas", text, re.I):
            pending["from"] = pending["to"] = next_number
            shared = pending
            pending = None
            return
        m = RANGE_RE.search(text)
        if m:
            pending["from"], pending["to"] = int(m.group(1)), int(m.group(2))
        else:
            m = SINGLE_RE.search(text)
            if m:
                pending["from"] = pending["to"] = int(m.group(1))
        if pending["from"] is not None and pending["from"] <= next_number <= pending["to"]:
            shared = pending
        elif pending["from"] is None:
            if STRONG_SHARED_RE.search(pending["heading"]) or SHARED_HINT.search(pending["heading"]):
                pending["from"], pending["to"] = next_number, next_number
                shared = pending
            else:
                pending_log.append(
                    {"key": entry["key"], "before": next_number, "range": None,
                     "heading": pending["heading"][:120]}
                )
                shared = None
        else:
            pending_log.append(
                {"key": entry["key"], "before": next_number,
                 "range": [pending["from"], pending["to"]], "heading": pending["heading"][:120]}
            )
            shared = pending if pending["from"] <= next_number else None
        pending = None

    start_page, end_page = entry["pageRange"]
    for pno in range(start_page, end_page + 1):
        if terminated:
            break
        page = doc[pno - 1]
        lines = page_lines(page, two_column=two_column)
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
        long_candidates = [
            it["bbox"][0] for it in items if it["kind"] == "line" and len(it["raw"]) > 60
        ]
        if long_candidates:
            last_long_min = min(long_candidates)
        long_min = last_long_min
        for item_index, item in enumerate(items):
            if item["kind"] == "visual":
                if not started and pending is None:
                    continue
                target = pending or (current if current else shared)
                if target is None:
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
            if pno == start_page and not started and pending is None:
                # Cover/instructions page: only a section header
                # or shared-text heading opens collection.
                if SECTION_RE.match(raw):
                    sections.append({"section": raw, "page": pno, "before": next_number})
                    pending = new_pending()
                    continue
                continue
            if SECTION_RE.match(raw):
                sections.append({"section": raw, "page": pno, "before": next_number})
                if current is not None and len(current["options"]) == alternatives:
                    finish()
                if pending is None:
                    pending = new_pending()
                continue
            if (
                TERMINATOR_RE.search(raw)
                and next_number > physical_expected
                and (current is None or len(current["options"]) == alternatives)
                and len(raw) < 90
            ):
                finish()
                terminated = True
                break
            if re.match(r"^(Escolha a única alternativa|Escolha a única resposta)", raw):
                continue
            # Question header.
            qnum = None
            rest = ""
            if two_column:
                m = re.match(r"^QUESTÃO\s+0*(\d{1,2})\s*$", raw)
                if m and int(m.group(1)) == next_number:
                    qnum = next_number
            else:
                m = re.match(r"^0*(\d{1,2})$", raw)
                # 2005 idioma Espanhol restarts at 29 after Inglês 42.
                want = next_number - 14 if (entry["key"] == "2005-fisica-quimica-idioma" and next_number > 42) else next_number
                if (
                    m
                    and int(m.group(1)) == want
                    and item["bbox"][0] <= long_min + 18
                    and next_number <= physical_expected
                    and (started or pending is not None)
                    and (current is None or len(current["options"]) >= 3 or pending is not None or len(current["lines"]) >= 1)
                ):
                    qnum = next_number
                else:
                    m2 = re.match(r"^0*(\d{1,2})\s+(\S.*)$", raw)
                    if (
                        m2
                        and int(m2.group(1)) == want
                        and item["bbox"][0] <= long_min + 18
                        and next_number <= physical_expected
                        and (started or pending is not None)
                        and (current is None or len(current["options"]) >= 3 or pending is not None or len(current["lines"]) >= 1)
                    ):
                        qnum = next_number
                        rest = re.sub(r"^\*{0,2}0*\d{1,2}\*{0,2}\s+", "", item["text"])
            if qnum is not None:
                finish()
                if pending is not None:
                    resolve_pending_range()
                started = True
                current = {
                    "number": qnum,
                    "page": pno,
                    "lines": [{"text": rest, "page": pno, "bbox": item["bbox"]}] if rest else [],
                    "options": {},
                    "visuals": [],
                    "shared": shared if shared and shared["from"] <= qnum <= shared["to"] else None,
                }
                if shared and qnum >= shared["to"]:
                    shared = None
                next_number += 1
                continue
            if current is None:
                if pending is None:
                    pending = new_pending()
                if not pending["heading"] and not pending["lines"]:
                    pending["heading"] = item["text"]
                else:
                    pending["lines"].append({"text": item["text"], "page": pno, "bbox": item["bbox"]})
                continue
            # Alternatives: [A]..[E] pre-2026, (A)..(E) in 2026;
            # inline grids split on sequential markers.
            parts = re.split(r"\*{0,2}(?:\[\s*([A-E])\s*[\]\[]|\(\s*([A-E])\s*\))\*{0,2}\s*", item["text"])
            # groups: (bracket, paren) pairs -> normalize to single-letter groups
            norm = [parts[0]]
            for i in range(1, len(parts), 3):
                norm.append(parts[i] or parts[i + 1])
                norm.append(parts[i + 2])
            parts = norm
            inline = [parts[i] for i in range(1, len(parts), 2)] if len(parts) > 2 else []
            sequential = bool(inline) and len(set(inline)) == len(inline) and not (set(inline) & set(current["options"]))
            prefix = re.sub(r"</?[a-z]+>|\*+", "", parts[0]).strip()
            if inline and sequential and (not prefix or current["options"]):
                if parts[0].strip() and current.get("current_option"):
                    current["options"][current["current_option"]].append(
                        {"text": parts[0].strip(), "page": pno, "bbox": item["bbox"]}
                    )
                for i, letter in enumerate(inline):
                    text = parts[2 * i + 2].strip()
                    current["options"][letter] = (
                        [{"text": text, "page": pno, "bbox": item["bbox"]}] if text else []
                    )
                    current.setdefault("option_positions", {})[letter] = {
                        "page": pno, "bbox": item["bbox"],
                    }
                current["current_option"] = inline[-1]
                continue
            complete = len(current["options"]) == alternatives
            if complete and pending is None and (
                (SHARED_HINT.search(raw) and item["bbox"][0] < page.rect.width * 0.18)
                or RANGE_RE.search(raw)
                or STRONG_SHARED_RE.search(raw)
            ):
                pending = new_pending(heading=item["text"])
                finish()
                continue
            if pending is not None:
                pending["lines"].append({"text": item["text"], "page": pno, "bbox": item["bbox"]})
            elif current.get("current_option"):
                target = current["current_option"]
                positions = current.get("option_positions", {})
                mid = page.rect.width / 2
                same_col = [
                    l for l, pos in positions.items()
                    if (pos["bbox"][0] >= mid) == (item["bbox"][0] >= mid)
                ]
                if same_col and not two_column:
                    target = max(same_col, key=lambda l: letters.index(l))
                current["options"][target].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
            else:
                current["lines"].append({"text": item["text"], "page": pno, "bbox": item["bbox"]})
    finish()
    for q in questions:
        q.pop("current_option", None)
        q["prompt"] = join_lines(q["lines"])
        q["option_lines"] = q["options"]
        q["options"] = {k: join_lines(v) for k, v in q["options"].items()}
        if q.get("shared"):
            q["shared"] = {
                "from": q["shared"]["from"],
                "to": q["shared"]["to"],
                "heading": q["shared"]["heading"],
                "text": join_lines(q["shared"]["lines"]),
                "lines": q["shared"]["lines"],
                "visuals": q["shared"]["visuals"],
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
    outdir = Path("/tmp/espcex-work/extracted")
    outdir.mkdir(parents=True, exist_ok=True)
    for entry in manifest:
        if keys and entry["key"] not in keys:
            continue
        if not entry["textLayer"]:
            print(f"{entry['key']}: scanned, skipped (OCR path)")
            continue
        data = extract(entry)
        (outdir / f"{entry['key']}.json").write_text(json.dumps(data, ensure_ascii=False))
        qs = data["questions"]
        physical = 56 if entry["key"] == "2005-fisica-quimica-idioma" else entry["expected"]
        bad = [
            (q["number"], sorted(q["options"]))
            for q in qs
            if len(q["options"]) != entry["alternatives"]
        ]
        empty = [q["number"] for q in qs if not q["prompt"].strip()]
        print(
            f"{entry['key']}: {len(qs)}/{physical} questions, "
            f"{sum(len(q['options']) == entry['alternatives'] for q in qs)} full options, "
            f"{sum(bool(q['visuals']) for q in qs)} with visuals, "
            f"{sum(bool(q['shared']) for q in qs)} shared, "
            f"bad={bad[:10]} emptyPrompt={empty} sections={len(data['sections'])}"
        )
