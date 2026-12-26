#!/usr/bin/env python3
"""Assemble complete EsPCEx booklets 2005-2026 into seed tuples.

Official booklet text/emphasis/figure crops; gabarito.json from
official gabaritos (48 keys incl. 2005 Inglês/Espanhol variants;
12 annulled, no double answers). Subject by structural range;
combined Física/Química and Geografia/História ranges split in
halves (blocked subsections, validated against old rows).
2005 common Física/Química 1-28 stored once under
fisica-quimica; Inglês/Espanhol 29-42 as variant groups.
2023/2024 scanned booklets enter via OCR extraction with the
same schema (emphasis not recoverable there). Graphic
alternatives are cropped and labeled, never invented.
"""
import base64
import gzip
import hashlib
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path

import pymupdf
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from extract import join_lines

ROOT = Path(__file__).resolve().parents[2]
FIGDIR = ROOT / "figures"
MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))
GABARITO = json.load(open(Path(__file__).parent / "gabarito.json"))

# Old partial rows: gabarito cross-check + secondary discipline.
seed = []
for i in range(16):
    s = (ROOT / f"apps/mobile/src/practice/question-seed/chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    seed += [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]
OLD = {}
for r in seed:
    if r[9] != "EsPCEx":
        continue
    m = re.match(r"^(?:expanded|official):espcex-(.+)-q0*(\d+)(?:-|$)", r[1])
    if m:
        OLD[(m.group(1), int(m.group(2)))] = r

CACHE_PATH = Path("/tmp/espcex-work/crop-cache.json")
CACHE = {}
try:
    CACHE = json.load(open(CACHE_PATH))
except Exception:
    pass


def crop(doc, page, bbox, pad=6):
    key = f"{doc.name}|{page}|{[round(x, 1) for x in bbox]}|{pad}"
    if key in CACHE and (FIGDIR / f"{CACHE[key][0]}.webp").exists():
        return tuple(CACHE[key])
    p = doc[page - 1]
    r = pymupdf.Rect(bbox)
    r.x0 = max(0, r.x0 - pad)
    r.y0 = max(0, r.y0 - pad)
    r.x1 = min(p.rect.width, r.x1 + pad)
    r.y1 = min(p.rect.height, r.y1 + pad)
    zoom = min(2.8, 1200 / max(1, r.width))
    pix = p.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=r, alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=4)
    data = buf.getvalue()
    sha = hashlib.sha256(data).hexdigest()
    dest = FIGDIR / f"{sha}.webp"
    if not dest.exists():
        dest.write_bytes(data)
    CACHE[key] = [sha, pix.width, pix.height]
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    json.dump(CACHE, open(CACHE_PATH, "w"))
    return sha, pix.width, pix.height


def fig_md(doc, page, bbox, pad=6):
    sha, w, h = crop(doc, page, bbox, pad=pad)
    return (
        f"![figura|{w}x{h}](https://raw.githubusercontent.com/ImGxbs/goStudy/main/{sha}.webp)",
        sha,
    )


PUA = {
    "\uf02b": "+",
    "\uf02d": "-",
    "\uf03d": "=",
    "\uf03c": "<",
    "\uf03e": ">",
    "\uf0b1": "±",
    "\uf0b7": "•",
    "\uf0b9": "·",
    "\uf0d7": "×",
    "\uf070": "π",
    "\uf061": "α",
    "\uf062": "β",
    "\uf071": "θ",
    "\uf07b": "{",
    "\uf07d": "}",
    "\uf0c7": "∩",
    "\uf0c8": "∪",
    "\uf0ce": "∈",
    "\uf0c9": "∉",
    "\uf0cc": "⊂",
    "\uf040": "≅",
    "\uf0a7": "§",
}


def clean_text(t):
    for k, v in PUA.items():
        t = t.replace(k, v)
    # Remaining private-use glyphs are equation brace fragments.
    t = re.sub(r"[\ue000-\uf8ff]", "", t)
    t = t.replace("𝐸𝐸", "E").replace("𝑥𝑥", "x").replace("𝑦𝑦", "y")
    t = re.sub(r"([A-Za-z])\1(?=[=<>+\-*/() ])", r"\1", t)
    lines = []
    for line in t.split("\n"):
        if re.search(r"Provas? de .+[Mm]odelo [A-D]\b", line):
            continue
        if re.fullmatch(r"Pág\.\s*\d+", line.strip()):
            continue
        line = re.sub(r"\s*Pág\.\s*\d+\s*$", "", line)
        line = re.sub(r"\s*Provas? de .+[Mm]odelo [A-D]\s*$", "", line)
        line = re.sub(r"\s*\*{0,2}Final da Prova de [^*]+\*{0,2}\s*$", "", line)
        if re.search(r"\.pmd\b", line):
            continue
        line = re.sub(r"[ \t]+", " ", line).strip()
        if re.fullmatch(r"[\{\}\[\]\(\)\s]*", line) and len(line) > 2:
            continue
        lines.append(line)
    return "\n".join(lines).strip()


def inside(line, visuals):
    for v in visuals:
        if line.get("page") != v["page"]:
            continue
        x0, y0, x1, y1 = line["bbox"]
        vx0, vy0, vx1, vy1 = v["bbox"]
        if x0 >= vx0 - 2 and x1 <= vx1 + 2 and y0 >= vy0 - 2 and y1 <= vy1 + 2:
            return True
    return False


def render_lines(doc, lines, visuals, report):
    lines = [l for l in lines if not inside(l, visuals)]
    text = clean_text(join_lines(lines))
    if not visuals:
        return text, []
    paras = text.split("\n") if text else []
    total = max(1, len(lines))
    figs = []
    for v in sorted(visuals, key=lambda v: (v["page"], v.get("after_lines", 0), v["bbox"][1])):
        md, sha = fig_md(doc, v["page"], v.get("bbox_raw") or v["bbox"])
        if sha in figs:
            continue
        figs.append(sha)
        pos = min(len(paras), round(v.get("after_lines", 0) / total * len(paras))) if paras else 0
        paras.insert(pos, "\n" + md + "\n")
    return "\n".join(paras).strip(), figs


def merge_visuals(visuals):
    merged = []
    for v in visuals:
        placed = False
        for m in merged:
            if m["page"] == v["page"] and not (
                v["bbox"][0] > m["bbox"][2] + 4
                or m["bbox"][0] > v["bbox"][2] + 4
                or v["bbox"][1] > m["bbox"][3] + 4
                or m["bbox"][1] > v["bbox"][3] + 4
            ):
                for key in ("bbox", "bbox_raw"):
                    a = m.get(key) or m["bbox"]
                    b = v.get(key) or v["bbox"]
                    m[key] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                if v.get("after_option"):
                    m["after_option"] = v["after_option"]
                placed = True
                break
        if not placed:
            merged.append({**v, "bbox": list(v["bbox"])})
    return merged


def is_text_strip(v):
    x0, y0, x1, y1 = v["bbox"]
    return (x1 - x0) > 450 and (y1 - y0) < 55


SUBJECT_IDS = {
    "Português": "portugues", "Matemática": "matematica",
    "Física": "fisica", "Química": "quimica",
    "Geografia": "geografia", "História": "historia",
    "Inglês": "ingles", "Espanhol": "espanhol",
}
COMBINED = {
    "Física e Química": ("fisica", "quimica"),
    "Física/Química": ("fisica", "quimica"),
    "Geografia e História": ("geografia", "historia"),
    "Geografia/História": ("geografia", "historia"),
    "Geografia-História": ("geografia", "historia"),
}


def subject_for(entry, num):
    for part in entry["subjects"]:
        m = re.match(r"(\d+)-(\d+)", part["range"])
        lo, hi = int(m.group(1)), int(m.group(2))
        if lo <= num <= hi:
            if part["subject"] in COMBINED:
                a, b = COMBINED[part["subject"]]
                return a if num < lo + (hi - lo + 1) // 2 else b
            return SUBJECT_IDS[part["subject"]]
    raise ValueError((entry["key"], num))


# Manual graphic-option grids (no text markers in the PDF):
# (year, number) -> (page, [(letter, bbox), ...], stem_visual_indexes)
MANUAL_GRIDS = {
    ("2007-matematica-geografia-historia", 6): (
        3,
        [
            ("A", [65, 740, 150, 795]),
            ("B", [155, 740, 240, 795]),
            ("C", [245, 740, 340, 795]),
            ("D", [345, 740, 455, 795]),
            ("E", [460, 740, 540, 795]),
        ],
    ),
}

rows = []
report = {
    "figures": set(),
    "figureRefs": 0,
    "repairs": [],
    "annulled": [],
    "emphasis": {"bold": 0, "italic": 0, "underline": 0, "any": 0},
    "graphicOptions": 0,
    "shared": 0,
    "oldKeyAgree": 0,
    "oldKeyTotal": 0,
    "subjects": Counter(),
    "secondary": 0,
}

for entry in MANIFEST:
    y = entry["year"]
    key = entry["key"]
    suffix = entry["suffix"]
    expected = entry["expected"]
    alternatives = entry["alternatives"]
    letters = "ABCDE"[:alternatives]
    import os
    if not os.path.exists(f"/tmp/espcex-work/extracted/{key}.json"):
        report["repairs"].append((key, 0, "missing-extraction"))
        continue
    data = json.load(open(f"/tmp/espcex-work/extracted/{key}.json"))
    qs = data["questions"]
    physical = 56 if key == "2005-fisica-quimica-idioma" else expected
    assert len(qs) == physical, (key, len(qs), physical)
    doc = pymupdf.open(f"/tmp/espcex-work/{entry['localFile']}")
    for q in qs:
        pnum = q["number"]
        # 2005 idioma: 1-28 common, 29-42 Inglês, 43-56 Espanhol
        # renumbered 29-42 in its variant group.
        if key == "2005-fisica-quimica-idioma":
            if pnum <= 28:
                row_suffix, num = "fisica-quimica", pnum
                gab_key = "2005-fisica-quimica-ingles"
            elif pnum <= 42:
                row_suffix, num = "fisica-quimica-ingles", pnum
                gab_key = "2005-fisica-quimica-ingles"
            else:
                row_suffix, num = "fisica-quimica-espanhol", pnum - 14
                gab_key = "2005-fisica-quimica-espanhol"
        else:
            row_suffix, num, gab_key = suffix, pnum, key
        gabarito = GABARITO["keys"][gab_key]
        answer = gabarito[num - 1].upper()
        old = OLD.get((f"{y}-{suffix}", num)) or OLD.get((key, num))
        if old:
            report["oldKeyTotal"] += 1
            old_correct = old[5][-1]
            if answer != "*" and old_correct == letters.index(answer):
                report["oldKeyAgree"] += 1
        positions = q.get("option_positions", {})
        max_opt_page = max((p["page"] for p in positions.values()), default=q["page"])
        all_visuals = merge_visuals(q["visuals"])
        visuals = [
            v for v in all_visuals if not is_text_strip(v) and v["page"] <= max_opt_page
        ]
        shared = q.get("shared") or {}
        shared_visuals = []
        if shared.get("heading") or shared.get("text") or shared.get("visuals"):
            shared_visuals = [
                v for v in merge_visuals(shared.get("visuals", [])) if not is_text_strip(v)
            ]
            report["shared"] += 1

        # Option visuals: assigned by the extractor, or nearest
        # marker for unassigned visuals sitting in the option zone.
        option_visuals = {l: [] for l in letters}
        stem_visuals = []
        manual = (key, num) in MANUAL_GRIDS
        for v in visuals:
            if manual:
                continue
            letter = v.get("after_option")
            if letter in option_visuals and (
                not q["options"].get(letter, "").strip()
                or v["bbox"][1] >= positions.get(letter, {"bbox": [0, 0]})["bbox"][1] - 80
            ):
                option_visuals[letter].append(v)
            elif positions and any(not q["options"].get(l, "").strip() for l in letters):
                # Nearest empty-option marker on the same page.
                cand = [
                    l
                    for l in letters
                    if l in positions
                    and positions[l]["page"] == v["page"]
                    and not q["options"].get(l, "").strip()
                ]
                if cand:
                    cx = (v["bbox"][0] + v["bbox"][2]) / 2
                    cy = (v["bbox"][1] + v["bbox"][3]) / 2
                    best = min(
                        cand,
                        key=lambda l: abs(cx - positions[l]["bbox"][0])
                        + abs(cy - positions[l]["bbox"][1]),
                    )
                    option_visuals[best].append(v)
                else:
                    stem_visuals.append(v)
            else:
                stem_visuals.append(v)
        if manual and MANUAL_GRIDS[(key, num)] is None:
            # 2010 Q15: five option visuals in reading order.
            ordered = sorted(visuals, key=lambda v: (v["page"], v["bbox"][1], v["bbox"][0]))
            for letter, v in zip(letters, ordered):
                option_visuals[letter] = [v]
            stem_visuals = []

        prompt, figs = render_lines(doc, q["lines"], stem_visuals, report)
        report["figures"].update(figs)
        report["figureRefs"] += len(figs)
        if shared.get("heading") or shared.get("text") or shared_visuals:
            stext, sfigs = render_lines(doc, shared.get("lines", []), shared_visuals, report)
            report["figures"].update(sfigs)
            report["figureRefs"] += len(sfigs)
            heading = clean_text(shared.get("heading", ""))
            if heading and heading in stext:
                heading = ""
            parts = [heading, stext, prompt]
            prompt = "\n\n".join(p for p in parts if p).strip()

        # Graphic option zone with no text markers: split the
        # option strip/column visual into five labeled cells.
        grid_cells = {}
        if sum(1 for l in letters if not q["options"].get(l, "").strip()) >= 3:
            for v in list(q["visuals"]):
                x0, y0, x1, y1 = v["bbox"]
                w, h = x1 - x0, y1 - y0
                if w > 300 and h < 95:
                    cw = w / 5
                    grid_cells = {
                        l: (v["page"], [x0 + i * cw, y0, x0 + (i + 1) * cw, y1])
                        for i, l in enumerate(letters)
                    }
                    if v in stem_visuals:
                        stem_visuals.remove(v)
                    break
                if h > 120 and w < 240:
                    ch = h / 5
                    grid_cells = {
                        l: (v["page"], [x0, y0 + i * ch, x1, y0 + (i + 1) * ch])
                        for i, l in enumerate(letters)
                    }
                    if v in stem_visuals:
                        stem_visuals.remove(v)
                    break
        # Options: text first; empty/duplicate/garbled options are
        # cropped from the official page (graphic alternatives).
        raw_options = {l: clean_text(q["options"].get(l, "")) for l in letters}
        for l in list(letters):
            parts = re.split(r"\[\s*([A-E])\s*[\]\[]\s*|(?<![A-Za-z])([A-E])\]\s+", raw_options[l])
            if len(parts) > 3:
                raw_options[l] = parts[0].strip()
                for i in range(1, len(parts), 3):
                    letter = parts[i] or parts[i + 1]
                    if letter and not raw_options.get(letter, "").strip():
                        raw_options[letter] = parts[i + 2].strip()
                        report["repairs"].append((key, num, f"split-option-{letter}"))
        # Strip leaked next-option markers from continuation text.
        for l in letters:
            raw_options[l] = re.sub(
                r"(?m)^\*{0,2}[a-e]\s*\)\*{0,2}\s*", "", raw_options[l]
            ).strip()
        norm = {l: " ".join(raw_options[l].lower().split()) for l in letters}
        options = {}
        for letter in letters:
            text = raw_options[letter]
            garbled = bool(re.search(r"[\ue000-\uf8ff]", q["options"].get(letter, "")))
            duplicate = bool(text) and list(norm.values()).count(norm[letter]) > 1
            if letter in grid_cells and not text:
                page, bbox = grid_cells[letter]
                md, sha = fig_md(doc, page, bbox, pad=2)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["figureRefs"] += 1
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"grid-option-{letter}"))
                continue
            if manual and MANUAL_GRIDS[(key, num)] is not None:
                page, cells = MANUAL_GRIDS[(key, num)]
                bbox = dict(cells)[letter]
                md, sha = fig_md(doc, page, bbox, pad=2)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["figureRefs"] += 1
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"manual-grid-{letter}"))
                continue
            if option_visuals[letter] and (not text or garbled or duplicate):
                merged = merge_visuals(option_visuals[letter])
                mds = []
                for v in merged:
                    md, sha = fig_md(doc, v["page"], v.get("bbox_raw") or v["bbox"])
                    mds.append(md)
                    report["figures"].add(sha)
                    report["figureRefs"] += 1
                options[letter] = f"Alternativa {letter} — ver figura\n\n" + "\n\n".join(mds)
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"visual-option-{letter}"))
                continue
            if (not text or garbled or duplicate) and letter in positions:
                pos = positions[letter]
                x0, y0, x1, y1 = pos["bbox"]
                same_row = [
                    p["bbox"][0]
                    for l2, p in positions.items()
                    if l2 != letter and p["page"] == pos["page"] and abs(p["bbox"][1] - y0) < 8 and p["bbox"][0] > x0
                ]
                below = [
                    p["bbox"][1]
                    for l2, p in positions.items()
                    if l2 != letter and p["page"] == pos["page"] and p["bbox"][1] > y0 + 8
                ]
                right = min(same_row) - 6 if same_row else 556
                bottom = min(below) - 4 if below else y0 + 42
                bottom = min(bottom, y0 + 130)
                bbox = [max(40, x0 - 4), max(35, y0 - 4), right, bottom]
                md, sha = fig_md(doc, pos["page"], bbox, pad=2)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["figureRefs"] += 1
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"crop-option-{letter}"))
                continue
            if not text and letter not in positions and positions:
                # Marker missed by extraction/OCR: crop the cell
                # offset from the nearest present marker.
                idx = letters.index(letter)
                present = sorted(positions, key=lambda l: abs(letters.index(l) - idx))
                ref = present[0]
                pos = positions[ref]
                others = [p for l2, p in positions.items() if l2 != ref and p["page"] == pos["page"]]
                same_row = [p for p in others if abs(p["bbox"][1] - pos["bbox"][1]) < 8]
                if same_row:
                    dx = min(abs(p["bbox"][0] - pos["bbox"][0]) for p in same_row)
                    x0 = pos["bbox"][0] + (idx - letters.index(ref)) * dx
                    bbox = [x0 - 4, pos["bbox"][1] - 16, x0 + dx - 6, pos["bbox"][1] + 34]
                else:
                    below = [p["bbox"][1] for p in others if p["bbox"][1] > pos["bbox"][1] + 8]
                    dy = (min(below) - pos["bbox"][1]) if below else 28
                    y0 = pos["bbox"][1] + (idx - letters.index(ref)) * dy
                    bbox = [max(40, pos["bbox"][0] - 4), y0 - 4, 556, y0 + dy - 4]
                md, sha = fig_md(doc, pos["page"], bbox, pad=2)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["figureRefs"] += 1
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"neighbor-crop-{letter}"))
                continue
            if option_visuals[letter] and text:
                # Text option with its own figure (e.g. labelled
                # diagram beside the text).
                mds = []
                for v in merge_visuals(option_visuals[letter]):
                    md, sha = fig_md(doc, v["page"], v.get("bbox_raw") or v["bbox"])
                    if sha not in report["figures"]:
                        mds.append(md)
                        report["figures"].add(sha)
                        report["figureRefs"] += 1
                options[letter] = text + ("\n\n" + "\n\n".join(mds) if mds else "")
            else:
                options[letter] = text or f"Alternativa {letter} — ver figura da questão"
                if not text:
                    report["repairs"].append((key, num, f"fallback-option-{letter}"))

        options = {
            k: (v if "![" in v else " ".join(v.split())) for k, v in options.items()
        }
        # No figure URL repeats within a row.
        seen = set(re.findall(r"main/([0-9a-f]{64})\.webp", prompt))
        for letter in letters:
            urls = re.findall(r"main/([0-9a-f]{64})\.webp", options[letter])
            if urls and any(u in seen for u in urls):
                pos = positions.get(letter)
                if pos:
                    x0, y0 = pos["bbox"][0], pos["bbox"][1]
                    md, sha = fig_md(
                        doc, pos["page"], [max(40, x0 - 4), max(35, y0 - 4), 556, y0 + 60], pad=2
                    )
                    options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                    report["figures"].add(sha)
                    report["figureRefs"] += 1
                    report["repairs"].append((key, num, f"dedup-figure-{letter}"))
                    urls = [sha]
            seen.update(urls)

        # Legitimate association subitems in a stem (A./a. lists)
        # trip the merged-row heuristic; render them with a dash.
        prompt = re.sub(r"^\*{0,2}<u>\d{1,2}\.\s*", "", prompt)
        prompt = re.sub(r"^\*\*\d{1,2}\*\*\.\s*", "", prompt)
        prompt = re.sub(r"(?m)^\(([A-E])\) ", r"\1 – ", prompt)
        prompt = re.sub(r"(?m)^([a-e])\. ", r"\1 – ", prompt)
        prompt = re.sub(r"(?m)^([A-E])\. ", r"\1 – ", prompt)
        prompt = re.sub(r"(?m)^<u>([a-e])\. ", r"<u>\1 – ", prompt)
        # Shared heading split across lines by extraction.
        prompt = re.sub(r"para responder à\s+questão", "para responder à questão", prompt)
        # A leaked next-question base-text heading at the end of
        # the last option is not part of the alternative.
        for letter in letters:
            options[letter] = re.sub(
                r"\s*\*{0,2}O texto abaixo servirá de base para responder[^*]*\*{0,2}\s*$",
                "",
                options[letter],
            ).strip()
        # No figure URL repeats within the prompt (shared visual
        # also captured as a stem visual).
        seen_fig = set()
        def _dedup_fig(m):
            if m.group(1) in seen_fig:
                return ""
            seen_fig.add(m.group(1))
            return m.group(0)
        prompt = re.sub(r"!\[[^\]]*\]\([^)]*main/([0-9a-f]{64})\.webp\)", _dedup_fig, prompt)
        prompt = re.sub(r"\n{3,}", "\n\n", prompt).strip()
        # Option markers leaked into the stem tail (grid rows
        # read before their markers): drop from the first marker
        # when every option is already accounted for.
        if all(options[l].strip() for l in letters):
            if re.search(r"\[\s*[A-E]\s*\]", prompt):
                prompt = re.split(r"\n[^\n]*\[\s*[A-E]\s*\]", prompt)[0].strip()
        missing = [l for l in letters if "ver figura da questão" in options[l]]
        if missing:
            parts = re.split(r"\[\s*([A-E])\s*\]\s*", prompt)
            if len(parts) > 2:
                prompt = parts[0].strip()
                for i in range(1, len(parts), 2):
                    if parts[i] in missing:
                        options[parts[i]] = parts[i + 1].strip() or options[parts[i]]
                        report["repairs"].append((key, num, f"split-prompt-{parts[i]}"))
        if len(prompt) < 10 and positions:
            first_opt_y = min(p["bbox"][1] for p in positions.values())
            top = max(35, first_opt_y - 90)
            md, sha = fig_md(doc, q["page"], [40, top, 556, first_opt_y - 4], pad=2)
            prompt = f"Ver figura da questão\n\n{md}"
            report["figures"].add(sha)
            report["figureRefs"] += 1
            report["repairs"].append((key, num, "short-prompt-figure"))
        opts = [options[l] for l in letters]
        subject = "espanhol" if row_suffix.endswith("espanhol") else subject_for(entry, num)
        secondary = None
        if old and old[11] != subject and old[11] in SUBJECT_IDS.values():
            secondary = old[11]
            report["repairs"].append((key, num, f"subject-old-{old[11]}-vs-{subject}"))
        if secondary:
            report["secondary"] += 1
        report["subjects"][subject] += 1
        joined = prompt + " ".join(opts)
        has_bold = bool(re.search(r"\*\*[^*]", joined))
        has_italic = bool(re.search(r"(?<!\*)\*[^*\n]+\*(?!\*)", joined))
        has_underline = "<u>" in joined
        report["emphasis"]["bold"] += has_bold
        report["emphasis"]["italic"] += has_italic
        report["emphasis"]["underline"] += has_underline
        report["emphasis"]["any"] += has_bold or has_italic or has_underline
        annulled = answer == "*"
        if annulled:
            report["annulled"].append((key, num))
            correct = None
        else:
            correct = letters.index(answer)
        h = hashlib.sha256((prompt + "|".join(opts)).encode()).hexdigest()[:8]
        ext = f"official:espcex-{y}-{row_suffix}-q{num:03d}-{h}"
        also = GABARITO.get("alsoCorrect", {}).get(f"{key}-{num}")
        note = (
            "Prova completa reextraída do caderno oficial EsPCEx "
            f"{y} + gabarito oficial (2026-12-26); "
            "matéria pela faixa estrutural do caderno"
            + ("; questão anulada oficialmente" if annulled else "")
            + ("; caderno escaneado, texto via OCR" if not entry["textLayer"] else "")
        )
        if annulled:
            report["annulled"].append((key, num))
            correct = None
        else:
            correct = letters.index(answer)
        tuple_row = [
            4,
            ext,
            0,
            prompt,
            1,
            opts + [correct],
            f"EsPCEx {y}",
            10,
            entry.get("provaUrl") or entry.get("transportUrl"),
            "EsPCEx",
            y,
            subject,
            None,
            0,
            "EsPCEx",
            None,
            note,
            secondary,
        ]
        if annulled:
            report["annulled"].append((key, num))
        if annulled:
            tuple_row += [None, "annulled"]
        elif also:
            tuple_row += [None, None, [letters.index(also.upper())]]
        opt_figs = set()
        for i in range(5):
            urls = re.findall(r"main/([0-9a-f]{64})\.webp", tuple_row[5][i])
            for u in urls:
                if u in opt_figs:
                    tuple_row[5][i] = re.sub(
                        r"!\[[^\]]*\]\([^)]*main/" + u + r"\.webp\)", "", tuple_row[5][i]
                    ).strip()
                opt_figs.add(u)
        if opt_figs:
            def _strip_opt_fig(m):
                return "" if m.group(1) in opt_figs else m.group(0)
            tuple_row[3] = re.sub(
                r"!\[[^\]]*\]\([^)]*main/([0-9a-f]{64})\.webp\)", _strip_opt_fig, tuple_row[3]
            )
            tuple_row[3] = re.sub(r"\n{3,}", "\n\n", tuple_row[3]).strip()
        rows.append(tuple_row)

print(
    "rows",
    len(rows),
    "figures",
    len(report["figures"]),
    "refs",
    report["figureRefs"],
    "emphasis",
    report["emphasis"],
    "annulled",
    sorted(set(report["annulled"])),
    "shared",
    report["shared"],
    "graphicOptions",
    report["graphicOptions"],
    "oldKey",
    f"{report['oldKeyAgree']}/{report['oldKeyTotal']}",
    "subjects",
    dict(report["subjects"]),
    "secondary",
    report["secondary"],
)
print("repairs", len(report["repairs"]), Counter(x[2].split("-")[0] for x in report["repairs"]))
print(report["repairs"][:80])
json.dump(rows, open("/tmp/espcex-work/espcex-rows.json", "w"), ensure_ascii=False)
json.dump(
    {**report, "figures": sorted(report["figures"]), "subjects": dict(report["subjects"])},
    open("/tmp/espcex-work/espcex-report.json", "w"),
    ensure_ascii=False,
    indent=1,
)
