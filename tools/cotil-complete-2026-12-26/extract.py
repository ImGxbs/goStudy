#!/usr/bin/env python3
"""Extract COTUCA objective booklets from official PDFs (2026-12-26).

Scope (cover-verified): 2009-2020 = 36 questions, 5 alternatives,
210 min; 2022 = 24 questions, 4 alternatives, 150 min;
2023/2024/2025/2027 = 36 questions, 4 alternatives, 210 min.
2007/2008 are discursive (expectativa de resposta), 2021 had no
exam, and 2026 is absent from the official archive list.

Single-column layout: lines sort by y then x (PDF block order
interleaves base texts after the question they precede). Styled
lines preserve bold/italic/underline from font metadata + drawn
rules; shared base texts attach to every dependent question.
"""
import json
import re
import sys
from pathlib import Path

import pymupdf

SUP = str.maketrans("0123456789+-=()ni x", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ ˣ")
SUB = str.maketrans("0123456789+-=()aeoxn", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₙ")


def clean(s):
    s = "".join(ch if ord(ch) >= 32 or ch in "\t" else " " for ch in s)
    s = (
        s.replace("\xa0", " ")
        .replace("\u00ad", "")
        .replace("\u2010", "-")
        .replace("\uf061", "a) ")
        .replace("\uf062", "b) ")
        .replace("\uf063", "c) ")
        .replace("\uf064", "d) ")
        .replace("\uf065", "e) ")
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


def page_lines(page):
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
            if origin_y < 38 or origin_y > 792:
                continue  # running header / footer (math fonts inflate bbox)
            if re.match(r"^(Processo Seletivo COTIL \d{4}|UNIVERSIDADE ESTADUAL DE CAMPINAS|COLÉGIO TÉCNICO DE LIMEIRA)$", raw):
                continue
            if re.fullmatch(r"\d{1,2}\.?", raw) and origin_y < 70 and x0 > 200:
                continue  # printed page number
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
    # Single column: reading order is top-to-bottom; same-baseline
    # fragments (table cells, option rows) merge left-to-right.
    lines.sort(key=lambda it: (round(it["bbox"][1] / 4), it["bbox"][0]))
    merged = []
    for it in lines:
        if (
            merged
            and abs(merged[-1]["bbox"][1] - it["bbox"][1]) < 3
            and  -2 <= it["bbox"][0] - merged[-1]["bbox"][2] < 25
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
            if x1 - x0 > 25 and y1 - y0 > 12 and y0 > 35 and y1 < 795:
                visuals.append(
                    {"kind": "visual", "bbox": block["bbox"], "bbox_raw": block["bbox"], "source": "image"}
                )
    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.y0 < 35 or r.y1 > 795 or r.width < 3 or r.height < 3:
            continue
        if r.height < 4 and r.width > 25:
            continue  # rules / underlines
        if r.width > 500 and r.height > 650:
            continue  # page frame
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
        elif out and not out[-1].endswith(("\n\n", ":")) and len(out[-1]) > 55 and text[:1].islower():
            out[-1] += " " + text
        else:
            out.append(text)
    return "\n".join(out).strip()


RANGE_RE = re.compile(
    r"quest(?:ões|ão|ôes)\s+(?:de\s+)?(\d{1,2})\s*(?:,\s*\d{1,2}\s*)?(?:a|e|à|-)\s*(\d{1,2})", re.I
)
STRONG_SHARED_RE = re.compile(
    r"^(\*{0,2}(TEXTO|Texto|Textos)\b|Leia\b|Observe\b|Considere\b|Informações para|O texto\b|As imagens\b|As questões\b|O gráfico\b|O TEXTO\b)",
    re.I,
)
SINGLE_RE = re.compile(r"questão\s+(\d{1,2})\b", re.I)
SHARED_HINT = re.compile(
    r"(questões|questão|texto|leia|observe|analise|considere|charge|tirinha|poema|trecho|imagem|gráfico|tabela|quadro|anúncio|cartaz|letra da canção|fragmento)",
    re.I,
)



def extract(path, year, expected, alternatives, start_page=2):
    doc = pymupdf.open(path)
    questions, pending_log = [], []
    current = None
    pending = None  # shared/base block awaiting its question(s)
    shared = None  # active shared block with a parsed range
    started = True
    in_redacao_proposal = False
    next_number = 1
    letters = "ABCDE"[:alternatives]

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
        if re.search(r"próxima questão", text, re.I):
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
            # No range stated (TEXTO I/II sequence): the block
            # serves the following questions until the next base
            # block replaces it; assemble caps by subject range
            # and manual overrides.
            pending["from"], pending["to"] = next_number, expected
            shared = pending
        else:
            pending_log.append(
                {"year": year, "before": next_number, "range": [pending["from"], pending["to"]],
                 "heading": pending["heading"][:120]}
            )
            shared = pending if pending["from"] <= next_number else None
        pending = None

    pending = new_pending()
    for pno, page in enumerate(doc, 1):
        if pno < start_page:
            continue  # cover, instructions, redação proposal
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
        for item in items:
            if item["kind"] == "visual":
                if not started:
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
            if re.match(r"^(PROPOSTA DE (PRODUÇÃO DE TEXTO|REDAÇÃO)|PRODUÇÃO DE TEXTO \(REDAÇÃO\))", raw, re.I):
                in_redacao_proposal = True
                continue
            if in_redacao_proposal:
                if raw.upper() == "QUESTÕES":
                    in_redacao_proposal = False
                continue
            if raw.upper() in ("QUESTÕES", "RASCUNHO") or re.match(r"^OS TEXTOS A SEGUIR.*REDAÇÃO", raw, re.I):
                continue
            # Question header: "N." at the left margin, sequential.
            m = re.match(r"^0*(\d{1,2})\s*[.)\-]\s*(.*)$", raw)
            if (
                m
                and int(m.group(1)) == next_number
                and item["bbox"][0] < 82
                and next_number <= expected
            ):
                finish()
                if pending is not None:
                    resolve_pending_range()
                num = next_number
                rest = re.sub(r"^\*{0,2}0*\d{1,2}\s*[.)\-]\*{0,2}\s*", "", item["text"])
                current = {
                    "number": num,
                    "page": pno,
                    "lines": [{"text": rest, "page": pno, "bbox": item["bbox"]}] if rest else [],
                    "options": {},
                    "visuals": [],
                    "shared": shared if shared and shared["from"] <= num <= shared["to"] else None,
                }
                if shared and num >= shared["to"]:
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
            # Inline alternatives on one line (math rows, two-
            # column option grids): "a) 10 b) 20 c) 30 ..." or
            # marker-only rows "a) d)" for graphic options.
            parts = re.split(r"\*{0,2}([a-e])\s*\)\*{0,2}\s*", item["text"])
            inline = [parts[i].upper() for i in range(1, len(parts), 2)] if len(parts) > 2 else []
            if (
                len(inline) >= 2
                and all(l in letters and l not in current["options"] for l in inline)
                and (not parts[0].strip() or current["options"])
            ):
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
            am = re.match(r"^([a-e])\s*\)\s*(.*)$", raw)
            if (
                am
                and am.group(1).upper() in letters
                and am.group(1).upper() not in current["options"]
                and (current["options"] or am.group(1).upper() == "A" or len(raw) <= 3)
            ):
                letter = am.group(1).upper()
                text = re.sub(rf"^\*{{0,2}}{letter.lower()}\s*\)\*{{0,2}}\s*", "", item["text"])
                current["options"][letter] = (
                    [{"text": text, "page": pno, "bbox": item["bbox"]}] if text else []
                )
                current.setdefault("option_positions", {})[letter] = {
                    "page": pno, "bbox": item["bbox"],
                }
                current["current_option"] = letter
                continue
            complete = len(current["options"]) == alternatives
            # After the last alternative, a left-margin line that
            # opens a new block (instruction / base text for the
            # next question) starts a pending shared block instead
            # of corrupting the last option. Option continuations
            # are indented (x>=58) in these cadernos.
            if complete and pending is None and (
                (SHARED_HINT.search(raw) and item["bbox"][0] < 82)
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
                same_col = [
                    l for l, pos in positions.items()
                    if (pos["bbox"][0] >= 290) == (item["bbox"][0] >= 290)
                ]
                if same_col:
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
        "year": year,
        "pages": len(doc),
        "gabarito": {},
        "questions": questions,
        "pendingLog": pending_log,
    }


if __name__ == "__main__":
    manifest = {e["year"]: e for e in json.load(open(Path(__file__).parent / "manifest.json"))}
    years = [int(a) for a in sys.argv[1:]] or sorted(manifest)
    outdir = Path("/tmp/cotil-work/extracted")
    outdir.mkdir(parents=True, exist_ok=True)
    for year in years:
        entry = manifest[year]
        data = extract(
            f"/tmp/cotil-work/pdfs/{year}-prova.pdf", year, entry["expected"], entry["alternatives"], entry.get("startPage", 2)
        )
        (outdir / f"{year}.json").write_text(json.dumps(data, ensure_ascii=False))
        qs = data["questions"]
        bad = [
            (q["number"], sorted(q["options"]))
            for q in qs
            if len(q["options"]) != entry["alternatives"]
        ]
        empty = [q["number"] for q in qs if not q["prompt"].strip()]
        print(
            f"{year}: {len(qs)}/{entry['expected']} questions, "
            f"{sum(len(q['options']) == entry['alternatives'] for q in qs)} full options, "
            f"{sum(bool(q['visuals']) for q in qs)} with visuals, "
            f"{sum(bool(q['shared']) for q in qs)} shared, "
            f"bad={bad[:12]} emptyPrompt={empty} pendingLog={data['pendingLog']}"
        )
