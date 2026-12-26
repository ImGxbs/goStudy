#!/usr/bin/env python3
"""Assemble complete COTIL objective booklets into seed tuples.

Official COTIL PDFs are primary: text/emphasis/figure crops.
Scope: 2016-2019 (50 questions; 2016 5 alternatives, others 4;
180 min), 2023 (40/4/180), 2024-2026 (48/4/210). 2021/2022 had
no exam (histórico escolar); 2020 is absent from the official
archive. Gabaritos: gabarito.json (official com_respostas red
alternative 2016-2019, gabarito sheet 2023 with Q23 annulled,
image gabarito 2024/2025, prova comentada letters 2026; 2018
Q36 accepts a and b). Subject by structural range where the
booklet is ordered (2016-2018, 2023, 2024-2026 declared
12/12/8/8/8); 2019 is thematic/interdisciplinary and 46-50 in
2016-2018 are atualidades, classified by content keywords with
the old partial row subject winning when present. Graphic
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
for i in range(15):
    s = (ROOT / f"apps/mobile/src/practice/question-seed/chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    seed += [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]
OLD = {}
for r in seed:
    if r[9] != "COTIL":
        continue
    m = re.match(r"^(?:expanded|official):cotil-(\d{4})-q0*(\d+)(?:-|$)", r[1])
    if m:
        OLD[(int(m.group(1)), int(m.group(2)))] = r

CACHE_PATH = Path("/tmp/cotil-work/crop-cache.json")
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


def subject_for(year, num, expected, prompt="", options=None, old=None):
    if old and (year == 2019 or num >= 46):
        return old[11]
    if expected == 48:  # declared 12/12/8/8/8
        return (
            "portugues" if num <= 12 else "matematica" if num <= 24
            else "ciencias" if num <= 32 else "historia" if num <= 40
            else "geografia"
        )
    if expected == 40:  # 2023: PT / Humanas / Matemática / Ciências
        return (
            "portugues" if num <= 10 else "historia" if num <= 16
            else "matematica" if num <= 28 else "ciencias"
        )
    if year == 2019:
        if num <= 16:
            return "portugues"
        text = (prompt + " " + " ".join(options or [])).lower()
        if re.search(r"vacina|doença|saúde|água|esgoto|ambiente|poluição|reação|químic|bactéria|vírus|ecossistema|wetland|eta", text):
            return "ciencias"
        if re.search(r"velocidade|transformador|elétric|energia|potência|circuito|incêndio|combustível|litro", text) and num >= 42:
            return "ciencias"
        if num <= 32:
            return "matematica"
        if num <= 44:
            return "ciencias"
        return "matematica"
    # 2016-2018: 15 PT / 15 Matemática / 15 Ciências / 5 atualidades
    if num <= 15:
        return "portugues"
    if num <= 30:
        return "matematica"
    if num <= 45:
        return "ciencias"
    return "historia"


# Manual graphic-option grids (no text markers in the PDF):
# (year, number) -> (page, [(letter, bbox), ...], stem_visual_indexes)
MANUAL_GRIDS = {}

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
    expected = entry["expected"]
    alternatives = entry["alternatives"]
    letters = "ABCDE"[:alternatives]
    data = json.load(open(f"/tmp/cotil-work/extracted/{y}.json"))
    qs = data["questions"]
    assert len(qs) == expected, (y, len(qs), expected)
    gabarito = {str(i + 1): ch.upper() for i, ch in enumerate(GABARITO["keys"][str(y)])}
    doc = pymupdf.open(f"/tmp/cotil-work/pdfs/{y}-prova.pdf")
    for q in qs:
        num = q["number"]
        answer = gabarito[str(num)]
        old = OLD.get((y, num))
        if old:
            report["oldKeyTotal"] += 1
            old_correct = old[5][-1]
            if answer != "*" and old_correct == letters.index(answer):
                report["oldKeyAgree"] += 1
        positions = q.get("option_positions", {})
        max_opt_page = max((p["page"] for p in positions.values()), default=q["page"])
        visuals = [
            v
            for v in merge_visuals(q["visuals"])
            if not is_text_strip(v) and v["page"] <= max_opt_page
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
        manual = (y, num) in MANUAL_GRIDS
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
        if manual and MANUAL_GRIDS[(y, num)] is None:
            # 2010 Q15: five option visuals in reading order.
            ordered = sorted(visuals, key=lambda v: (v["page"], v["bbox"][1], v["bbox"][0]))
            for letter, v in zip(letters, ordered):
                option_visuals[letter] = [v]
            stem_visuals = []

        # Cap no-range shared blocks: TEXTO-sequence blocks serve
        # the Português range only (2024-2026: 1-12); other
        # no-range blocks serve only their first question.
        if shared and shared.get("to") == expected:
            heading = shared.get("heading", "")
            cap = 12 if expected == 48 else shared.get("from", num)
            if re.search(r"TEXTO", heading) and num > cap:
                shared = {}
                shared_visuals = []
            elif not re.search(r"TEXTO", heading) and num > shared.get("from", num):
                shared = {}
                shared_visuals = []
        prompt, figs = render_lines(doc, q["lines"], stem_visuals, report)
        report["figures"].update(figs)
        report["figureRefs"] += len(figs)
        if shared.get("heading") or shared.get("text") or shared_visuals:
            stext, sfigs = render_lines(doc, shared.get("lines", []), shared_visuals, report)
            # 2024 q11/12: drop the tail of the previous tirinha
            # text captured before the real heading.
            marker = "O TEXTO I e o TRECHO"
            if marker in stext:
                stext = stext[stext.index(marker):]
            # 2026 q1-7: textos 1-4 in one block; keep only the
            # TEXTO(s) the question references when identifiable.
            if y == 2026 and num <= 7 and "**TEXTO 2**" in stext:
                if "**TEXTO 1**" not in stext:
                    stext = "**TEXTO 1**\n" + stext
                refs = set(re.findall(r"TEXTO\s*([1-4])\b", prompt))
                refs |= set(re.findall(r"TEXTOS\s*([1-4])\s*e\s*([1-4])", prompt)[0]) if re.search(r"TEXTOS\s*[1-4]\s*e\s*[1-4]", prompt) else set()
                parts = re.split(r"(?=\*\*TEXTO [1-4]\*\*)", stext)
                picked = [pt for pt in parts if re.match(r"\*\*TEXTO ([1-4])\*\*", pt) and re.match(r"\*\*TEXTO ([1-4])\*\*", pt).group(1) in refs]
                if picked:
                    stext = "\n\n".join(picked)
            report["figures"].update(sfigs)
            report["figureRefs"] += len(sfigs)
            heading = clean_text(shared.get("heading", ""))
            if heading and heading in stext:
                heading = ""
            if "LEITURA OBRIGATÓRIA" in heading or heading.startswith("pela "):
                heading = ""
            parts = [heading, stext, prompt]
            prompt = "\n\n".join(p for p in parts if p).strip()

        # Options: text first; empty/duplicate/garbled options are
        # cropped from the official page (graphic alternatives).
        raw_options = {l: clean_text(q["options"].get(l, "")) for l in letters}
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
            if manual and MANUAL_GRIDS[(y, num)] is not None:
                page, cells = MANUAL_GRIDS[(y, num)]
                bbox = dict(cells)[letter]
                md, sha = fig_md(doc, page, bbox, pad=2)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["figureRefs"] += 1
                report["graphicOptions"] += 1
                report["repairs"].append((y, num, f"manual-grid-{letter}"))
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
                report["repairs"].append((y, num, f"visual-option-{letter}"))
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
                report["repairs"].append((y, num, f"crop-option-{letter}"))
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
                    report["repairs"].append((y, num, f"fallback-option-{letter}"))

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
                    report["repairs"].append((y, num, f"dedup-figure-{letter}"))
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
        # 2018 Q14 option D swallowed Q15's stem head; Q15's own
        # stem starts mid-sentence. Repair both from the booklet
        # text itself, nothing invented.
        if (y, num) == (2018, 14):
            options["D"] = options["D"].split(" Nos versos (1)")[0].strip()
        if (y, num) == (2018, 15):
            prompt = prompt.replace(
                "Assinale a opção",
                "Nos versos (1) “De onde vens, criança?”; (18) “Nego a esmola "
                "que me pedes”; (21) “Quisera escrever versos de fogo”, temos "
                "verbos irregulares. Segundo o padrão culto da língua, "
                "assinale a opção",
                1,
            )
        opts = [options[l] for l in letters]
        subject = subject_for(y, num, expected, prompt, opts, old)
        secondary = None
        if old:
            for cand in (old[11], old[17] if len(old) > 17 else None):
                if (
                    cand
                    and cand != subject
                    and cand in ("biologia", "quimica", "fisica", "literatura")
                    and (
                        (subject == "ciencias" and cand in ("biologia", "quimica", "fisica"))
                        or (subject == "portugues" and cand == "literatura")
                        or subject in ("historia", "geografia")
                    )
                ):
                    secondary = cand
                    break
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
            report["annulled"].append((y, num))
            correct = None
        else:
            correct = letters.index(answer)
        h = hashlib.sha256((prompt + "|".join(opts)).encode()).hexdigest()[:8]
        ext = f"official:cotil-{y}-q{num:03d}-{h}"
        also = GABARITO.get("alsoCorrect", {}).get(f"{y}-{num}")
        note = (
            "Prova completa reextraída do caderno oficial COTIL "
            f"{y} + gabarito oficial (2026-12-26); "
            "matéria pela faixa estrutural do caderno"
            + ("; disciplina específica do registro anterior como secundária" if secondary else "")
            + ("; questão anulada oficialmente" if annulled else "")
            + (f"; gabarito oficial aceita também a alternativa {also.upper()}" if also else "")
        )
        tuple_row = [
            4,
            ext,
            0,
            prompt,
            0,
            opts + [correct],
            f"COTIL {y}",
            9,
            entry["url"],
            "COTIL",
            y,
            subject,
            None,
            0,
            "COTIL",
            None,
            note,
            secondary,
        ]
        if annulled:
            tuple_row += [None, "annulled"]
        elif also:
            tuple_row += [None, None, [letters.index(also.upper())]]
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
    report["annulled"],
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
json.dump(rows, open("/tmp/cotil-work/cotil-rows.json", "w"), ensure_ascii=False)
json.dump(
    {**report, "figures": sorted(report["figures"]), "subjects": dict(report["subjects"])},
    open("/tmp/cotil-work/cotil-report.json", "w"),
    ensure_ascii=False,
    indent=1,
)
