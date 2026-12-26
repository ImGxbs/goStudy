#!/usr/bin/env python3
"""Extract UNICAMP 1ª fase + Vestibular Indígena booklets (2026-12-26).

Adapted from the FUVEST pipeline: two-column PDF block order is
the booklet reading order, styled lines (bold/italic/underline
from font metadata + drawn rules), shared base texts attached to
every dependent question, figure regions (embedded images +
vector clusters). UNICAMP specifics: every question is headed
"QUESTÃO N", alternatives are "a)".."d)", shared texts are
headed "Texto (comum) para/às questões X e Y" (variants), the
2011-2014 booklets carry the Redação proposals before QUESTÃO 1
and the Indígena booklets carry them after QUESTÃO 50 — both
are stripped by only collecting between QUESTÃO 1 and the last
expected question. Soft hyphens (U+00AD) at line ends rejoin
without a space ("tem­" + "-se" -> "tem-se").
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
    # Mathematical alphanumeric glyphs (𝑥, 𝑅) -> plain letters;
    # a few fonts encode ()+-=< as Ethiopic/Malayalam codepoints.
    s = "".join(
        unicodedata.normalize("NFKC", ch) if 0x1D400 <= ord(ch) <= 0x1D7FF else ch
        for ch in s
    )
    s = (
        s.replace("ሺ", "(")
        .replace("ሻ", ")")
        .replace("൅", "+")
        .replace("ൌ", "=")
        .replace("െ", "-")
        .replace("൏", "<")
        .replace("\uf8f1", "{")
        .replace("\uf8f2", "")
        .replace("\uf8f3", "}")
        .replace("\uf8f4", "")
    )
    s = s.replace("\x02", "-").replace("\x04", "-").replace("\x05", "–")
    s = "".join(ch if ord(ch) >= 32 or ch in "\t" else " " for ch in s)
    s = (
        s.replace("\xa0", " ")
        .replace("\u2010", "-")
        .replace("\uf02d", "-")
        .replace("\uf0b7", "•")
        .replace("\uf0a7", "§")
        .replace("\uf070", "π")
        .replace("\uf0d6", "√")
        .replace("\uf0b1", "±")
        .replace("\uf0b3", "≥")
        .replace("\uf0a3", "≤")
        .replace("\uf0b9", "≠")
        .replace("\uf0b4", "×")
        .replace("\uf0b8", "÷")
        .replace("\uf061", "α")
        .replace("\uf062", "β")
        .replace("\uf067", "γ")
        .replace("\uf06c", "λ")
        .replace("\uf06d", "μ")
        .replace("\uf071", "θ")
        .replace("\uf044", "Δ")
        .replace("\uf057", "Ω")
        .replace("\uf0a5", "∞")
        .replace("\uf0ae", "→")
        # Symbol-font private use: ASCII slots are literal,
        # bracket pieces collapse to [ ], arrows/bullets map.
        .replace("\uf03d", "=")
        .replace("\uf02b", "+")
        .replace("\uf020", " ")
        .replace("\uf028", "(")
        .replace("\uf029", ")")
        .replace("\uf03b", ";")
        .replace("\uf0b0", "°")
        .replace("\uf0bb", "≈")
        .replace("\uf0bd", "–")
        .replace("\uf0e0", "→")
        .replace("\uf0ce", "∈")
        .replace("\uf0a1", "ℝ")
        .replace("\uf0a2", "ℕ")
        .replace("\uf051", "Θ")
        .replace("\uf098", "•")
        .replace("\uf09b", "•")
        .replace("\uf0d7", "·")
        .replace("\uf8e7", "—")
    )
    s = re.sub(r"[\uf0e6\uf0e9\uf0ec\uf8e6-\uf8ef]", "[", s)
    s = re.sub(r"[\uf0e8\uf0eb\uf0ee\uf8f0-\uf8f8]", "]", s)
    s = re.sub(r"[\uf0e7\uf0ea\uf0ed\uf0f6-\uf0fb\uf8f9-\uf8fb]", "", s)
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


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
    spans = [s for s in line["spans"] if clean(s["text"]) or s["text"] in (" ", "\xa0")]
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

    prev_span = None
    for s in spans:
        text = clean(s["text"].replace("\u00ad", ""))
        if (
            prev_span is not None
            and text
            and clean(prev_span["text"])
            and s["bbox"][0] - prev_span["bbox"][2] > 1.5
            and not text[:1].isspace()
        ):
            text = " " + text
        prev_span = s
        if s["text"] in (" ", "\xa0"):
            text = " "
        elif text and s["text"][:1] in (" ", "\xa0"):
            text = " " + text
        if text.strip() and s["text"][-1:] in (" ", "\xa0"):
            text = text + " "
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
            cur = style
            buf += text
        else:
            flush()
            cur = style
            buf = text
    flush()
    return clean("".join(out))


HEADER_PATTERNS = [
    re.compile(r"^VESTIBULAR INDÍGENA(\s*\d{4})?$", re.I),
    re.compile(r"^UNICAMP\s+VESTIBULAR", re.I),
    re.compile(r"^VESTIBULAR UNICAMP", re.I),
    re.compile(r"^CONHECIMENTOS GERAIS(\s*[–-].*)?$", re.I),
    re.compile(r"^RASCUNHO$", re.I),
    re.compile(r"^\d{1,3}$"),  # page number (bottom center)
]


def page_lines(page):
    underlines = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height < 1.2 and r.width > 8:
            underlines.append((r.x0, (r.y0 + r.y1) / 2, r.x1))
    lines = []
    for block_no, block in enumerate(page.get_text("dict")["blocks"]):
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            raw = clean("".join(s["text"] for s in line["spans"]).replace("\u00ad", ""))
            if not raw:
                continue
            maxsize = max(s["size"] for s in line["spans"])
            if maxsize < 6.5:
                continue
            if any(p.search(raw) for p in HEADER_PATTERNS):
                continue
            x0, y0, x1, y1 = line["bbox"]
            if y0 > 800:
                continue  # footer/page-number zone
            soft_hyphen = any(s["text"].rstrip().endswith("\u00ad") for s in line["spans"])
            lines.append(
                {
                    "kind": "line",
                    "block": block_no,
                    "bbox": (x0, y0, x1, y1),
                    "raw": raw,
                    "text": styled_line(line, underlines),
                    "fonts": " ".join(s["font"] for s in line["spans"]),
                    "size": maxsize,
                    "soft_hyphen": soft_hyphen,
                }
            )
    return lines


def page_visuals(page):
    visuals = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] == 1:
            x0, y0, x1, y1 = block["bbox"]
            if x0 > 480 and y1 < 100:
                continue  # COMVEST/Unicamp logo, top right
            if x1 - x0 > 25 and y1 - y0 > 12:
                visuals.append(
                    {"kind": "visual", "bbox": block["bbox"], "bbox_raw": block["bbox"], "source": "image"}
                )
    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.width < 3 or r.height < 3:
            continue
        if r.height < 4 and r.width > 25:
            continue  # underline/rule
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
        if c.x0 > 480 and c.y1 < 100:
            continue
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


def order_items(items):
    """PDF block order is the booklet reading order, except
    pages whose QUESTÃO headings are out of sequence in block
    order (2023/2024 right column first) — those pages use
    spatial left-then-right column order. Same-baseline
    fragments in one block merge; visuals insert before the
    first line below them in-column."""
    lines = [it for it in items if it["kind"] == "line"]
    headings = [
        int(m.group(1))
        for it in lines
        if (m := re.match(r"^QUESTÃO\s+0*(\d{1,3})\b", it["raw"], re.I))
    ]
    if headings != sorted(headings):
        # Block order is not reading order on this page
        # (2023/2024 right column first): fall back to spatial
        # left-column-then-right-column order for this page.
        lines = sorted(
            lines,
            key=lambda it: (
                0 if (it["bbox"][0] + it["bbox"][2]) / 2 < 300 else 1,
                it["bbox"][1],
                it["bbox"][0],
            ),
        )
    visuals = [it for it in items if it["kind"] == "visual"]
    merged = []
    for it in lines:
        if (
            merged
            and merged[-1].get("block") == it.get("block")
            and abs(merged[-1]["bbox"][1] - it["bbox"][1]) < 3
            and it["bbox"][0] >= merged[-1]["bbox"][0]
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
            prev["soft_hyphen"] = it.get("soft_hyphen", False)
        else:
            merged.append(dict(it))
    out = []
    pending = sorted(visuals, key=lambda v: (v["bbox"][1], v["bbox"][0]))
    for it in merged:
        still = []
        for v in pending:
            same_col = (v["bbox"][0] + v["bbox"][2]) / 2 < 300
            line_col = (it["bbox"][0] + it["bbox"][2]) / 2 < 300
            if same_col == line_col and it["bbox"][1] > v["bbox"][3] - 6:
                out.append(v)
            else:
                still.append(v)
        pending = still
        out.append(it)
    out.extend(pending)
    return out


def join_lines(lines):
    out = []
    prev_soft = False
    prev = None
    for entry in lines:
        text = (entry["text"] if isinstance(entry, dict) else entry).strip()
        soft = entry.get("soft_hyphen", False) if isinstance(entry, dict) else False
        if not text:
            prev_soft = soft
            continue
        # Wrapped line: previous line reaches its column edge and
        # the vertical gap is ordinary leading (not a paragraph
        # break). Verse/short lines keep their line breaks.
        wrapped = False
        if prev is not None and isinstance(entry, dict) and entry.get("bbox") and prev.get("bbox"):
            px0, py0, px1, py1 = prev["bbox"]
            x0, y0, x1, y1 = entry["bbox"]
            full = px1 > 262 if px0 < 300 else px1 > 540
            wrapped = (
                entry.get("page") == prev.get("page")
                and full
                and -4 < y0 - py0 < 16
                and abs(x0 - px0) < 40
            )
        if out and prev_soft:
            # "tem­" + "-se" / "informa­" + "ções": rejoin whole.
            out[-1] += text
        elif out and out[-1].endswith("-") and text[:1].islower():
            out[-1] = out[-1][:-1] + text
        elif out and wrapped:
            out[-1] += " " + text
        elif out and not out[-1].endswith(("\n\n", ":")) and len(out[-1]) > 55 and text[:1].islower():
            out[-1] += " " + text
        else:
            out.append(text)
        prev_soft = soft
        prev = entry if isinstance(entry, dict) else None
    return "\n".join(out).strip()


SHARED_RE = re.compile(
    r"(?:texto|textos|charge|figura|imagem|poema|trecho|canção|para as|para responder)"
    r"[^.]{0,70}?quest(?:ões|ão)\s+(\d{1,3})"
    r"((?:\s*(?:,|e|a|à)\s*\d{1,3})*)",
    re.I,
)


def extract(path, expected):
    doc = pymupdf.open(path)
    questions = []
    shared = None
    current = None
    next_number = 1
    started = False

    def finish():
        nonlocal current
        if current:
            questions.append(current)
            current = None

    for pno, page in enumerate(doc, 1):
        items = order_items(page_lines(page) + page_visuals(page))
        for item in items:
            if item["kind"] == "visual":
                if not started:
                    continue
                target = shared if shared and not current else current
                if target is not None and not any(
                    v["page"] == pno and v["bbox"] == item["bbox"] for v in target["visuals"]
                ):
                    target["visuals"].append(
                        {
                            "page": pno,
                            "bbox": item["bbox"],
                            "source": item["source"],
                            "after_lines": len(target["lines"]),
                            "after_option": target.get("current_option") if target is current else None,
                        }
                    )
                continue
            raw = item["raw"]
            m = re.match(r"^QUESTÃO\s+0*(\d{1,3})\b\s*(.*)$", raw, re.I)
            if m and int(m.group(1)) == next_number and next_number <= expected:
                finish()
                started = True
                num = next_number
                current = {
                    "number": num,
                    "page": pno,
                    "lines": [],
                    "options": {},
                    "visuals": [],
                    "shared": shared if shared and shared["from"] <= num <= shared["to"] else None,
                }
                if shared and num >= shared["to"]:
                    shared = None
                next_number += 1
                rest = (m.group(2) or "").strip()
                if rest:
                    rest_text = re.sub(r"^\*\*QUESTÃO\s+\d+\*\*\s*", "", item["text"]).strip()
                    current["lines"].append(
                        {"text": rest_text or rest, "page": pno, "bbox": item["bbox"], "soft_hyphen": item.get("soft_hyphen", False)}
                    )
                continue
            if not started or next_number > expected + 1:
                continue
            if current is not None and current["number"] == expected and len(current["options"]) == 4:
                # Past the last question: Indígena Redação proposals
                # and closing pages never enter the last slot. Lines
                # of the last option itself are short continuations
                # handled below only while options are incomplete;
                # a heading-like line ends collection.
                if re.match(r"^(Atenção|REDAÇÃO|Proposta|Texto \d|TEXTO \d)", raw):
                    finish()
                    started = False
                    continue
            sm = SHARED_RE.search(raw)
            if sm and int(sm.group(1)) == next_number and len(raw) < 130 and next_number <= expected:
                finish()
                nums = [int(sm.group(1))] + [int(x) for x in re.findall(r"\d{1,3}", sm.group(2) or "")]
                shared = {
                    "from": min(nums),
                    "to": max(nums),
                    "lines": [],
                    "visuals": [],
                    "heading": item["text"],
                }
                continue
            if current is None:
                if shared is not None:
                    shared["lines"].append(
                        {"text": item["text"], "page": pno, "bbox": item["bbox"], "soft_hyphen": item.get("soft_hyphen", False)}
                    )
                continue
            # Stem and first alternative on one extracted line
            # ("... é igual a a) 0 ou 1.", 2018 math questions).
            if not current["options"] and not current.get("current_option"):
                inline = re.search(r"\s([a-d])\)\s+(.+)$", raw)
                if inline and inline.group(1) == "a" and len(raw[: inline.start()]) > 8:
                    stem_text = item["text"][: item["text"].rfind("a) ")].strip()
                    if stem_text:
                        current["lines"].append(
                            {"text": stem_text, "page": pno, "bbox": item["bbox"], "soft_hyphen": False}
                        )
                    item = {**item, "raw": f"a) {inline.group(2)}", "text": f"a) {inline.group(2)}"}
                    raw = item["raw"]
            letter_m = re.match(r"^([a-d])\)\s*", raw)
            letter = letter_m.group(1).upper() if letter_m else None
            want = "ABCD"[len(current["options"])] if len(current["options"]) < 4 else None
            exact_marker = bool(re.fullmatch(r"[a-d]\)", raw))
            if letter and letter not in current["options"] and (letter == want or current["options"] or exact_marker):
                text = re.sub(rf"^{letter.lower()}\)\s*", "", item["text"])
                text = re.sub(rf"^\*\*{letter.lower()}\)\*\*\s*", "", text).strip()
                current["options"][letter] = (
                    [{"text": text, "page": pno, "bbox": item["bbox"], "soft_hyphen": item.get("soft_hyphen", False)}]
                    if text
                    else []
                )
                current.setdefault("option_positions", {})[letter] = {
                    "page": pno,
                    "bbox": item["bbox"],
                }
                current["current_option"] = letter
            elif current.get("current_option"):
                current["options"][current["current_option"]].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"], "soft_hyphen": item.get("soft_hyphen", False)}
                )
            else:
                current["lines"].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"], "soft_hyphen": item.get("soft_hyphen", False)}
                )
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
    return {"pages": len(doc), "questions": questions}


if __name__ == "__main__":
    manifest = json.load(open(Path(__file__).parent / "manifest.json"))
    keys = sys.argv[1:] or [e["key"] for e in manifest]
    outdir = Path("/tmp/unicamp-work/extracted")
    outdir.mkdir(parents=True, exist_ok=True)
    by_key = {e["key"]: e for e in manifest}
    for key in keys:
        entry = by_key[key]
        data = extract(f"/tmp/unicamp-work/pdfs/{key}-pv.pdf", entry["expected"])
        (outdir / f"{key}.json").write_text(json.dumps(data, ensure_ascii=False))
        qs = data["questions"]
        bad = [(q["number"], sorted(q["options"])) for q in qs if len(q["options"]) != 4]
        print(
            f"{key}: {len(qs)}/{entry['expected']} questions, "
            f"{sum(len(q['options']) == 4 for q in qs)} with 4 options, "
            f"{sum(bool(q['visuals']) for q in qs)} with visuals, "
            f"{sum(bool(q['shared']) for q in qs)} shared, bad={bad[:12]}"
        )
