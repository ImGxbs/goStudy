#!/usr/bin/env python3
"""Assemble complete UPE SSA booklets 2013-2027 into seed tuples.

Official booklet text/emphasis/figure crops; gabarito.json from
official definitive gabaritos. Dia1 foreign-language variants:
common slots stored once in the base group, Inglês/Espanhol
slots in variant groups (catalog joins base+variant). Subject
by structural section range pre-integration, area-restricted
classifier after. Graphic alternatives cropped and labeled,
never invented; annulled slots ship with no gabarito.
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

CACHE_PATH = Path("/tmp/upe-work/crop-cache.json")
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
    t = re.sub(r"([a-z])\1(?=[=<>+\-*/() ])", r"\1", t)  # roman numerals (II/III) are not doubled glyphs
    lines = []
    for line in t.split("\n"):
        if re.fullmatch(r"(Página|Pág\.)\s*\d+", line.strip()):
            continue
        if re.fullmatch(r"SSA\b.*", line.strip()) and len(line) < 60:
            continue
        if re.fullmatch(r"[12]º Dia", line.strip()):
            continue
        line = re.sub(r"\s*(Página|Pág\.)\s*\d+\s*$", "", line)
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



MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))
GABARITO_RAW = json.load(open(Path(__file__).parent / "gabarito.json"))


def normalize_gabarito(raw):
    """Accept {key: {num: letter}} / {key: "ABC.."} / sub-objects
    {key: {comum/ingles/espanhol: {...}}} and "25-ingles" keys.
    Returns {key: {(num, variant|None): letter}}."""
    out = {}
    src = raw.get("keys", raw) if isinstance(raw, dict) else raw
    for key, value in src.items():
        entries = {}
        if isinstance(value, str):
            for i, ch in enumerate(value.strip(), 1):
                entries[(i, None)] = ch.upper()
        elif isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, dict):
                    variant = (
                        "ingles" if "ingl" in k.lower()
                        else "espanhol" if "espanh" in k.lower()
                        else None
                    )
                    for n, letter in v.items():
                        entries[(int(n), variant)] = str(letter).upper()
                else:
                    m = re.match(r"(\d+)(?:-(ingles|espanhol))?$", str(k))
                    if m:
                        value = str(v).upper()
                        combined = re.match(
                            r"ING=([A-E/]+|NULA);ESP=([A-E/]+|NULA)$", value
                        )
                        if combined:
                            entries[(int(m.group(1)), "ingles")] = combined.group(1)
                            entries[(int(m.group(1)), "espanhol")] = combined.group(2)
                        else:
                            entries[(int(m.group(1)), m.group(2))] = value
        out[key] = entries
    return out


GABARITO = normalize_gabarito(GABARITO_RAW)

# Old partial rows: gabarito cross-check + secondary discipline.
seed = []
for i in range(17):
    s = (ROOT / f"apps/mobile/src/practice/question-seed/chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    seed += [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]
OLD = {}
for r in seed:
    if r[9] != "UPE":
        continue
    m = re.match(r"^expanded:upe-(\d{4})-ssa(\d)-dia(\d)-q0*(\d+)(b?)$", r[1])
    if m:
        year, ssa, day, num, b = m.groups()
        variant = "espanhol" if b else (r[11] if r[11] in ("ingles", "espanhol") else None)
        OLD[(int(year), int(ssa), int(day), int(num), variant)] = r
        OLD.setdefault((int(year), int(ssa), int(day), int(num), None), r)

SUBJECT_IDS = {
    "Português": "portugues", "Língua Portuguesa": "portugues",
    "Literatura": "literatura", "Matemática": "matematica",
    "Física": "fisica", "Química": "quimica", "Biologia": "biologia",
    "Geografia": "geografia", "História": "historia",
    "Inglês": "ingles", "Espanhol": "espanhol",
    "Filosofia": "filosofia", "Sociologia": "sociologia",
    "Artes": "artes",
}
AREA_CLASSES = {
    "linguagens": ["portugues", "literatura", "ingles", "espanhol", "artes"],
    "humanas": ["historia", "geografia", "filosofia", "sociologia"],
    "matematica": ["matematica"],
    "natureza": ["fisica", "quimica", "biologia"],
}


def range_of(part):
    raw = part.get("range")
    if isinstance(raw, list) and len(raw) == 2:
        return int(raw[0]), int(raw[1])
    m = re.match(r"(\d+)-(\d+)", str(raw or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def structural_subject(entry, num, variant):
    if variant:
        return variant
    for part in entry.get("subjects") or []:
        rng = range_of(part)
        if rng and rng[0] <= num <= rng[1]:
            name = part.get("subject") or part.get("area") or part.get("name") or ""
            if name in SUBJECT_IDS:
                return SUBJECT_IDS[name]
    # 2027 gabaritos list exact História/Geografia question
    # numbers inside Ciências Humanas.
    for area in entry.get("areas") or []:
        for part in area.get("subjects") or []:
            if num in (part.get("questions") or []):
                name = part.get("name") or ""
                if name in SUBJECT_IDS:
                    return SUBJECT_IDS[name]
    return None


def area_for(entry, num):
    for part in entry.get("areas") or entry.get("subjects") or []:
        rng = range_of(part)
        if not rng or not (rng[0] <= num <= rng[1]):
            continue
        name = (part.get("area") or part.get("subject") or part.get("name") or "").lower()
        if "linguag" in name:
            return "linguagens"
        if "humana" in name:
            return "humanas"
        if "matem" in name:
            return "matematica"
        if "natureza" in name:
            return "natureza"
    # Integrated-era default split (dia1 linguagens/humanas,
    # dia2 matematica/natureza); manifest areas override.
    if entry["day"] == 1:
        return "linguagens" if num <= 23 else "humanas"
    return "matematica" if num <= (23 if str(entry["ssa"]).removeprefix("ssa") == "3" else 22) else "natureza"


rows = []
report = {
    "figures": set(),
    "figureRefs": 0,
    "repairs": [],
    "annulled": [],
    "double": [],
    "emphasis": {"bold": 0, "italic": 0, "underline": 0, "any": 0},
    "graphicOptions": 0,
    "shared": 0,
    "oldKeyAgree": 0,
    "oldKeyTotal": 0,
    "oldKeyDisagree": [],
    "subjects": Counter(),
    "subjectMethod": Counter(),
    "secondary": 0,
}

_classifier = None


def classify(prompt, opts, allowed):
    global _classifier
    if _classifier is None:
        import subject as subj

        _classifier = subj
    return _classifier.predict(prompt, opts, allowed=allowed)


for entry in MANIFEST:
    if not entry.get("provaUrl") or not entry.get("localFile"):
        report["repairs"].append((entry["key"], 0, "missing-booklet"))
        continue
    key, year, day = entry["key"], entry["year"], entry["day"]
    ssa = int(str(entry["ssa"]).removeprefix("ssa"))
    expected = entry["expected"]
    alternatives = entry.get("alternatives") or 5
    letters = "ABCDE"[:alternatives]
    data = json.load(open(f"/tmp/upe-work/extracted/{key}.json"))
    qs = data["questions"]
    variant = None
    if entry.get("languageVariantRange"):
        m = re.match(r"(\d+)-(\d+)", entry["languageVariantRange"])
        variant = (int(m.group(1)), int(m.group(2)))
    physical = expected + (variant[1] - variant[0] + 1 if variant else 0)
    if len(qs) != physical:
        # Only the server-truncated booklet and the two
        # image-only scans whose OCR could not recover every
        # header may ship partial; catalog shows missing numbers.
        assert key in {
            "2022-ssa2-dia2",
            "2025-ssa3-dia1",
            "2026-ssa2-dia2",
        } and len(qs) < physical, (key, len(qs), physical)
        report["repairs"].append((key, 0, f"partial-booklet-{len(qs)}-of-{physical}"))
    doc = pymupdf.open(f"/tmp/upe-work/{entry['localFile']}")
    gab = GABARITO.get(key, {})
    for qi, q in enumerate(qs):
        num = q["number"]
        qvariant = q.get("variant")
        answer = gab.get((num, qvariant)) or gab.get((num, None))
        assert answer, (key, num, qvariant, "missing gabarito")
        old = OLD.get((year, ssa, day, num, qvariant)) or OLD.get((year, ssa, day, num, None))
        if old and answer not in ("NULA", "*") and "/" not in answer:
            report["oldKeyTotal"] += 1
            if old[5][-1] == letters.index(answer):
                report["oldKeyAgree"] += 1
            else:
                report["oldKeyDisagree"].append((key, num, qvariant, answer, old[5][-1]))
        positions = q.get("option_positions", {})
        max_opt_page = max((p["page"] for p in positions.values()), default=q["page"])
        all_visuals = merge_visuals(q["visuals"])
        visuals = [v for v in all_visuals if not is_text_strip(v) and v["page"] <= max_opt_page]
        shared = q.get("shared") or {}
        shared_visuals = []
        if shared.get("heading") or shared.get("text") or shared.get("visuals"):
            shared_visuals = [
                v for v in merge_visuals(shared.get("visuals", [])) if not is_text_strip(v)
            ]
            report["shared"] += 1
        option_visuals = {l: [] for l in letters}
        stem_visuals = []
        for v in visuals:
            letter = v.get("after_option")
            if letter in option_visuals and (
                not q["options"].get(letter, "").strip()
                or v["bbox"][1] >= positions.get(letter, {"bbox": [0, 0]})["bbox"][1] - 80
            ):
                option_visuals[letter].append(v)
            elif positions and any(not q["options"].get(l, "").strip() for l in letters):
                cand = [
                    l for l in letters
                    if l in positions and positions[l]["page"] == v["page"]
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
            # Instruction-only headings are not base text.
            if re.match(r"^(Questões de|As questões de)\b", heading):
                heading = ""
                if not stext and not shared_visuals:
                    stext = ""
            parts = [heading, stext, prompt]
            prompt = "\n\n".join(p for p in parts if p).strip()
        raw_options = {}
        for l in letters:
            text = clean_text(q["options"].get(l, ""))
            # Stacked fraction extracted as two numeric lines.
            text = re.sub(r"^(\d+[a-z]?)\n(\d+)$", r"\1/\2", text)
            raw_options[l] = text
        # Split leaked sequential markers inside an option.
        for l in list(letters):
            parts = re.split(r"(?<![A-Za-zÀ-ÿ(])([a-e])\)\s+", raw_options[l])
            if len(parts) > 2:
                first = parts[1].upper()
                if first != l and not raw_options.get(first, "").strip():
                    raw_options[l] = parts[0].strip()
                    for i in range(1, len(parts), 2):
                        letter = parts[i].upper()
                        if not raw_options.get(letter, "").strip():
                            raw_options[letter] = parts[i + 1].strip()
                            report["repairs"].append((key, num, f"split-option-{letter}"))
        norm = {l: " ".join(raw_options[l].lower().split()) for l in letters}
        options = {}
        for letter in letters:
            text = raw_options[letter]
            garbled = bool(re.search(r"[\ue000-\uf8ff]", q["options"].get(letter, "")))
            duplicate = bool(text) and list(norm.values()).count(norm[letter]) > 1
            if option_visuals[letter] and (not text or garbled or duplicate):
                mds = []
                for v in merge_visuals(option_visuals[letter]):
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
                    p["bbox"][0] for l2, p in positions.items()
                    if l2 != letter and p["page"] == pos["page"] and abs(p["bbox"][1] - y0) < 8 and p["bbox"][0] > x0
                ]
                below = [
                    p["bbox"][1] for l2, p in positions.items()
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
            if option_visuals[letter] and text:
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
        options = {k: (v if "![" in v else " ".join(v.split())) for k, v in options.items()}
        # Contamination guards: redação/instructions never belong
        # to a question (2026-12-26 lesson).
        for marker in ("PROPOSTA DE TEMA PARA A REDAÇÃO", "INSTRUÇÕES PARA A REDAÇÃO",
                       "REDAÇÃO - RASCUNHO", "ATENÇÃO!"):
            if marker in prompt:
                prompt = prompt.split(marker)[0].strip()
                report["repairs"].append((key, num, "truncate-prompt-contamination"))
            for letter in letters:
                if marker in options[letter]:
                    options[letter] = options[letter].split(marker)[0].strip()
                    report["repairs"].append((key, num, f"truncate-option-{letter}"))
        # Shared-text headings name their own slot ("Texto 2
        # (questão 08)"); the parenthetical is not a swallowed
        # neighbour, and the merged-row gate reads it as one.
        prompt = re.sub(
            r"(?i)(Textos?[^\n*]{0,60}?)\*{0,3}\s*\*{0,3}\(\s*questão\s*\d+\s*\)\*{0,3}",
            r"\1",
            prompt,
        )
        for letter in letters:
            # Next question's shared-text heading swallowed into
            # the last option (UPE dia1 Texto N (questão NN)).
            cleaned = re.split(
                r"(?i)\s*\*{0,3}Textos?\b[^\n*]{0,60}\*{0,3}\s*\*{0,3}\(\s*questão\s*\d+\s*\)",
                options[letter],
            )[0].strip()
            cleaned = re.split(r"\n\s*Texto\s+\d+\s*(?:\n|$)", cleaned)[0].strip()
            cleaned = re.split(
                r"\s*\*{2,3}\d+\*{2,3}\s*\*\*O Texto\b", cleaned
            )[0].strip()
            cleaned = re.split(
                r"(?i)\s+\d+º Dia(?=\s+(?:Página|Textos))\b.*$|\s+\*{0,2}O Texto \d+ serve de base\b.*$"
                r"|\s+O \*{0,2}Texto \d+\*{0,2}, a seguir\b.*$"
                r"|\n\*{2}\d+\*{2}\n(?=[\s\S]*(?:questão \d|serve de base))[\s\S]*$",
                cleaned,
            )[0].strip()
            cleaned = re.split(
                r"(?i)\.\s+[^.]*\bserve de base [àa] \*{0,2}questão\s*\d+",
                cleaned,
            )[0].strip()
            if cleaned and cleaned != options[letter]:
                options[letter] = cleaned
                report["repairs"].append((key, num, f"truncate-next-texto-{letter}"))
        for letter in letters:
            if len(options[letter]) > 2000 and "\n" in options[letter]:
                first = options[letter].split("\n")[0].strip()
                if 0 < len(first) <= 2000:
                    options[letter] = first
                    report["repairs"].append((key, num, f"truncate-long-option-{letter}"))
        prompt = re.sub(r"^\*{0,2}<u>\d{1,2}\.\s*", "", prompt)
        prompt = re.sub(r"^\*\*\d{1,2}\*\*\.\s*", "", prompt)
        prompt = re.sub(r"(?m)^\(([A-E])\) ", r"\1 – ", prompt)
        prompt = re.sub(r"(?m)^([a-e])\. ", r"\1 – ", prompt)
        prompt = re.sub(r"(?m)^([A-E])\. ", r"\1 – ", prompt)
        seen_fig = set()

        def _dedup_fig(m):
            if m.group(1) in seen_fig:
                return ""
            seen_fig.add(m.group(1))
            return m.group(0)

        prompt = re.sub(r"!\[[^\]]*\]\([^)]*main/([0-9a-f]{64})\.webp\)", _dedup_fig, prompt)
        prompt = re.sub(r"\n{3,}", "\n\n", prompt).strip()
        if len(prompt) < 10 and positions:
            first_opt_y = min(p["bbox"][1] for p in positions.values())
            top = max(35, first_opt_y - 90)
            md, sha = fig_md(doc, q["page"], [40, top, 556, first_opt_y - 4], pad=2)
            prompt = f"Ver figura da questão\n\n{md}"
            report["figures"].add(sha)
            report["figureRefs"] += 1
            report["repairs"].append((key, num, "short-prompt-figure"))
        if all("ver figura da questão" in options[l] for l in letters) and not stem_visuals:
            # Markerless graphic options with no detected visual:
            # crop the region below the stem so the alternatives
            # are visible in the prompt figure.
            line_boxes = [l["bbox"] for l in q.get("lines", []) if l["page"] == q["page"]]
            if line_boxes:
                top = max(b[3] for b in line_boxes) + 4
                bottom = top + 280
                if qi + 1 < len(qs) and qs[qi + 1]["page"] == q["page"]:
                    next_boxes = [
                        l["bbox"] for l in qs[qi + 1].get("lines", [])
                        if l["page"] == q["page"]
                    ]
                    if next_boxes:
                        bottom = min(bottom, min(b[1] for b in next_boxes) - 6)
                if bottom - top > 40:
                    md, sha = fig_md(doc, q["page"], [36, top, 560, bottom], pad=2)
                    prompt = prompt + "\n\n" + md
                    report["figures"].add(sha)
                    report["figureRefs"] += 1
                    report["repairs"].append((key, num, "options-region-figure"))
        opts = [options[l] for l in letters]
        subject = structural_subject(entry, num, qvariant)
        method = "faixa estrutural do caderno"
        secondary = None
        if subject is None:
            area = area_for(entry, num)
            allowed = AREA_CLASSES[area]
            if qvariant:
                subject = qvariant
                method = "variante de língua estrangeira"
            else:
                pred = classify(prompt, opts, allowed)
                subject, prob = pred[0]
                method = f"classificador restrito à área ({area})"
                if old and old[11] in allowed and old[11] != subject:
                    secondary = subject
                    subject = old[11]
                    method = "rótulo do banco anterior dentro da área"
                elif len(pred) > 1 and pred[1][1] >= 0.25:
                    secondary = pred[1][0]
        if old and old[11] != subject and old[11] in SUBJECT_IDS.values() and not secondary:
            secondary = old[11]
        if secondary == subject:
            secondary = None
        if secondary:
            report["secondary"] += 1
        report["subjects"][subject] += 1
        report["subjectMethod"][method] += 1
        joined = prompt + " ".join(opts)
        has_bold = bool(re.search(r"\*\*[^*]", joined))
        has_italic = bool(re.search(r"(?<!\*)\*[^*\n]+\*(?!\*)", joined))
        has_underline = "<u>" in joined
        report["emphasis"]["bold"] += has_bold
        report["emphasis"]["italic"] += has_italic
        report["emphasis"]["underline"] += has_underline
        report["emphasis"]["any"] += has_bold or has_italic or has_underline
        annulled = answer in ("NULA", "*")
        also = None
        if annulled:
            report["annulled"].append((key, num, qvariant))
            correct = None
        elif "/" in answer:
            first, second = answer.split("/", 1)
            correct = letters.index(first)
            also = letters.index(second)
            report["double"].append((key, num, qvariant, answer))
        else:
            correct = letters.index(answer)
        h = hashlib.sha256((prompt + "|".join(opts)).encode()).hexdigest()[:8]
        group = f"upe-{year}-ssa{ssa}-dia{day}" + (f"-{qvariant}" if qvariant else "")
        ext = f"official:{group}-q{num:03d}-{h}"
        note = (
            f"Prova completa reextraída do caderno oficial UPE SSA{ssa} "
            f"{year} dia {day} + gabarito definitivo oficial (2026-12-26); "
            f"matéria: {method}"
            + ("; questão anulada oficialmente" if annulled else "")
            + ("; dupla resposta oficial" if also is not None else "")
            + ("; caderno escaneado, texto via OCR" if not entry.get("textLayer", True) else "")
            + ("; páginas-imagem via OCR" if key == "2025-ssa2-dia2" else "")
            + ("; PDF oficial truncado no servidor, caderno parcial" if key == "2022-ssa2-dia2" else "")
            + ("; caderno parcial, slots não recuperados via OCR ausentes" if key in {"2025-ssa3-dia1", "2026-ssa2-dia2"} else "")
        )
        tuple_row = [
            4,
            ext,
            0,
            prompt,
            1,
            opts + [correct],
            f"UPE SSA{ssa} {year}",
            11,
            entry.get("provaUrl"),
            "UPE",
            year,
            subject,
            None,
            0,
            "UPE",
            None,
            note,
            secondary,
        ]
        if annulled:
            tuple_row += [None, "annulled"]
        elif also is not None:
            tuple_row += [None, None, [also]]
        # No figure URL repeats across prompt/options in a row.
        opt_figs = set()
        for i in range(alternatives):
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
    "rows", len(rows),
    "figures", len(report["figures"]),
    "refs", report["figureRefs"],
    "emphasis", report["emphasis"],
    "annulled", sorted(set(report["annulled"])),
    "double", report["double"],
    "shared", report["shared"],
    "graphicOptions", report["graphicOptions"],
    "oldKey", f"{report['oldKeyAgree']}/{report['oldKeyTotal']}",
    "disagree", report["oldKeyDisagree"][:20],
    "subjects", dict(report["subjects"]),
    "subjectMethod", dict(report["subjectMethod"]),
    "secondary", report["secondary"],
)
print("repairs", len(report["repairs"]), Counter(x[2].split("-")[0] for x in report["repairs"]))
print(report["repairs"][:80])
json.dump(rows, open("/tmp/upe-work/upe-rows.json", "w"), ensure_ascii=False)
json.dump(
    {
        **report,
        "figures": sorted(report["figures"]),
        "subjects": dict(report["subjects"]),
        "subjectMethod": dict(report["subjectMethod"]),
    },
    open("/tmp/upe-work/upe-report.json", "w"),
    ensure_ascii=False,
    indent=1,
    default=str,
)
