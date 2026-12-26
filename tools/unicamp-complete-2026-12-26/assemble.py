#!/usr/bin/env python3
"""Assemble UNICAMP 1ª fase 2011-2027 + Vestibular Indígena
2019-2026 into seed tuples + figures.

Official COMVEST PDFs are primary (text, emphasis, figure
crops, shared base texts); official gabaritos prove keys and
annulled slots. One canonical version per exam (version pairs
are the same questions permuted). 2018 gabarito is image-only:
OCR cross-checked transcription (see gabarito.py). Subject: no
fixed ranges assumed; classifier trained on non-UNICAMP seed
labels plus an English stopword rule, with the old partial
same-version label as an auxiliary vote — recorded per row in
the provenance note, never claimed as an editorial read.
Difficulty is hard (2) constant, like FUVEST.
"""
import base64
import gzip
import hashlib
import io
import json
import re
import sys
from pathlib import Path

import pymupdf
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from extract import join_lines
from gabarito import parse_gabarito
import subject as subj

ROOT = Path(__file__).resolve().parents[2]
FIGDIR = ROOT / "figures"
MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))

seed = []
for i in range(14):
    s = (ROOT / f"apps/mobile/src/practice/question-seed/chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    seed += [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]
OLD_GROUPS = {
    "2011": "unicamp-2011-f12011qz",
    "2012": "unicamp-2012-f12012qz",
    "2013": "unicamp-2013-f12013qz",
    "2014": "unicamp-2014-f12014qx",
    "2015": "unicamp-2015-f12015qw",
    "2016": "unicamp-2016-f12016qz",
    "2017": "unicamp-2017-f12017qy",
    "2024": "unicamp-2024-f12024q-y",
    "2025": "unicamp-2025-f12025q-z",
    "vi2019": "unicamp-2019-vi2019",
    "vi2020": "unicamp-2020-prova-indigena",
}
OLD = {}
for r in seed:
    # Only old partial expanded-bank rows of the same canonical
    # version vote / cross-check; assembled official-archive rows
    # must never feed back into a rerun.
    if r[9] != "UNICAMP" or r[0] == 4:
        continue
    m = re.match(r"^(?:expanded|official):(.*)-q0*(\d+)(?:-|$)", r[1])
    if not m:
        continue
    for key, group in OLD_GROUPS.items():
        if m.group(1) == group:
            OLD[(key, int(m.group(2)))] = r

CACHE = {}
try:
    CACHE = json.load(open("/tmp/unicamp-work/crop-cache.json"))
except Exception:
    pass


def crop(doc, page, bbox_raw, pad=6):
    key = f"{doc.name}|{page}|{[round(x, 1) for x in bbox_raw]}"
    if key in CACHE and (FIGDIR / f"{CACHE[key][0]}.webp").exists():
        return tuple(CACHE[key])
    p = doc[page - 1]
    r = pymupdf.Rect(bbox_raw)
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
    json.dump(CACHE, open("/tmp/unicamp-work/crop-cache.json", "w"))
    return sha, pix.width, pix.height


def fig_md(doc, v):
    sha, w, h = crop(doc, v["page"], v.get("bbox_raw") or v["bbox"])
    return (
        f"![figura|{w}x{h}](https://raw.githubusercontent.com/ImGxbs/goStudy/main/{sha}.webp)",
        sha,
    )


def fig_md_slice(doc, v, idx, total=4):
    """Distinct vertical slice of a shared option figure."""
    raw = list(v.get("bbox_raw") or v["bbox"])
    height = raw[3] - raw[1]
    raw[1] += height * idx / total
    raw[3] = raw[1] + height / total
    sha, w, h = crop(doc, v["page"], raw, pad=2)
    return (
        f"![figura|{w}x{h}](https://raw.githubusercontent.com/ImGxbs/goStudy/main/{sha}.webp)",
        sha,
    )


def inside(line, visuals):
    for v in visuals:
        if line.get("page") != v["page"]:
            continue
        x0, y0, x1, y1 = line["bbox"]
        vx0, vy0, vx1, vy1 = v["bbox"]
        if x0 >= vx0 - 2 and x1 <= vx1 + 2 and y0 >= vy0 - 2 and y1 <= vy1 + 2:
            return True
    return False


def render_lines(doc, lines, visuals):
    lines = [l for l in lines if not inside(l, visuals)]
    text = join_lines(lines)
    if not visuals:
        return text, []
    paras = text.split("\n") if text else []
    total = max(1, len(lines))
    figs = []
    for v in sorted(visuals, key=lambda v: v.get("after_lines", 0)):
        md, sha = fig_md(doc, v)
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
                v["bbox"][0] > m["bbox"][2] + 14
                or m["bbox"][0] > v["bbox"][2] + 14
                or v["bbox"][1] > m["bbox"][3] + 14
                or m["bbox"][1] > v["bbox"][3] + 14
            ):
                m["bbox"] = [
                    min(m["bbox"][0], v["bbox"][0]),
                    min(m["bbox"][1], v["bbox"][1]),
                    max(m["bbox"][2], v["bbox"][2]),
                    max(m["bbox"][3], v["bbox"][3]),
                ]
                raw_v = v.get("bbox_raw") or v["bbox"]
                raw_m = m.get("bbox_raw") or m["bbox"]
                m["bbox_raw"] = [
                    min(raw_m[0], raw_v[0]),
                    min(raw_m[1], raw_v[1]),
                    max(raw_m[2], raw_v[2]),
                    max(raw_m[3], raw_v[3]),
                ]
                placed = True
                break
        if not placed:
            merged.append({**v, "bbox": list(v["bbox"])})
    return merged


EN_STOP = set(
    "the of and to in is you that it he was for on are as with his they i at be this have from or one had by word but not what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see number no way could people my than first water been call who oil its now find long down day did get come made may part".split()
)


def english_ratio(text):
    words = re.findall(r"[a-z']+", text.lower())
    if len(words) < 25:
        return 0
    return sum(w in EN_STOP for w in words) / len(words)


def clean_footer(t):
    out = []
    for line in t.split("\n"):
        if re.search(r"1ª Fase\s*[-−–]\s*Conhecimentos Gerais", line):
            continue
        if re.fullmatch(r"\s*\*\*BOX \d+\*\*\s*", line):
            continue
        if re.fullmatch(r"\s*\d{3}/\d{3}\s*", line):
            continue
        if re.search(r"UNICAMP VESTIBULAR|VESTIBULAR INDÍGENA", line, re.I):
            continue
        out.append(line)
    return "\n".join(out).strip()


rows = []
report = {
    "figures": set(),
    "repairs": [],
    "annulled": [],
    "double": [],
    "emphasis": {"bold": 0, "italic": 0, "underline": 0, "any": 0},
    "subjectMethod": {},
    "graphicOptions": 0,
    "crossCheck": {"agree": 0, "total": 0, "disagree": []},
    "shared": 0,
}
for entry in MANIFEST:
    y = entry["year"]
    key = entry["key"]
    data = json.load(open(f"/tmp/unicamp-work/extracted/{key}.json"))
    qs = data["questions"]
    assert len(qs) == entry["expected"], (key, len(qs), entry["expected"])
    doc = pymupdf.open(f"/tmp/unicamp-work/pdfs/{key}-pv.pdf")
    gab = parse_gabarito(
        f"/tmp/unicamp-work/pdfs/{key}-gb.pdf",
        entry.get("pair", ""),
        entry["expected"],
    )
    for q in qs:
        num = q["number"]
        answer = gab[num]
        q["visuals"] = merge_visuals(q["visuals"])
        if q.get("shared"):
            q["shared"]["visuals"] = merge_visuals(q["shared"]["visuals"])
            report["shared"] += 1
        prompt, figs = render_lines(
            doc, q["lines"], [v for v in q["visuals"] if not v.get("after_option")]
        )
        report["figures"].update(figs)
        if q.get("shared"):
            stext, sfigs = render_lines(doc, q["shared"]["lines"], q["shared"]["visuals"])
            report["figures"].update(sfigs)
            prompt = f"{q['shared']['heading']}\n\n{stext}\n\n{prompt}".strip()
        options = {}
        for letter in "ABCD":
            olines = q.get("option_lines", {}).get(letter, [])
            ovis = [v for v in q["visuals"] if v.get("after_option") == letter]
            text, ofigs = render_lines(doc, olines, ovis)
            report["figures"].update(ofigs)
            if text:
                options[letter] = text
        # Graphic alternatives: missing letters take unassigned
        # visuals (option figures the extractor could not label),
        # in reading order; never invent text for them.
        if len(options) < 4:
            missing = [l for l in "ABCD" if l not in options]
            cand = [
                v
                for v in q["visuals"]
                if not v.get("after_option") and v not in (q.get("shared") or {}).get("visuals", [])
            ]
            # Stem figures are already in the prompt; option
            # figures sit after the stem lines. Prefer visuals
            # whose after_lines reaches the stem end.
            stem_end = len(q["lines"])
            cand = [v for v in cand if v.get("after_lines", 0) >= stem_end - 1] or cand
            for letter, v in zip(missing, cand[-len(missing) :] if cand else []):
                md, sha = fig_md(doc, v)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"visual-option-{letter}"))
        if len(options) < 4:
            pos = q.get("option_positions", {})
            for letter in "ABCD":
                if letter in options or letter not in pos:
                    continue
                p = pos[letter]
                scale = doc[p["page"] - 1].rect.width / 595.0
                x0, y0, x1, y1 = [v * scale for v in p["bbox"]]
                v = {
                    "page": p["page"],
                    "bbox": p["bbox"],
                    "bbox_raw": [
                        max(0, x0 - 8 * scale),
                        max(0, y0 - 4 * scale),
                        min(doc[p["page"] - 1].rect.width, x0 + 270 * scale),
                        min(doc[p["page"] - 1].rect.height, y0 + 110 * scale),
                    ],
                }
                md, sha = fig_md(doc, v)
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"crop-option-{letter}"))
        if len(options) < 4:
            for letter in [l for l in "ABCD" if l not in options]:
                if q["visuals"]:
                    md, sha = fig_md_slice(doc, q["visuals"][-1], "ABCD".index(letter))
                    options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                    report["figures"].add(sha)
                else:
                    options[letter] = f"Alternativa {letter}"
                report["graphicOptions"] += 1
                report["repairs"].append((key, num, f"fallback-option-{letter}"))
        # Legit A.-D. subitems in a stem trip the merged-row
        # heuristic; render them with a dash .
        prompt, n_sub = re.subn(r"(?m)^([A-D])\. (?=[“\"])", r"\1 – ", prompt)
        if n_sub:
            report["repairs"].append((key, num, "subitem-dash"))
        # Shared heading variant "Para responder questão 19"
        # trips the merged-row heuristic; the booklet meaning is
        # "à questão" (2025 Q19).
        prompt = re.sub(
            r"Para responder questão (\d+)", r"Para responder à questão \1", prompt
        )
        prompt = clean_footer(prompt)
        options = {
            k: (clean_footer(v) or f"Alternativa {k} — ver figura da questão")
            for k, v in options.items()
        }
        options = {
            k: (v if "![" in v else " ".join(v.split())) for k, v in options.items()
        }
        # Duplicate option text: distinguishing content is
        # graphical; crop each duplicate option region.
        norm = {l: " ".join(options[l].lower().split()) for l in "ABCD"}
        for letter in "ABCD":
            if list(norm.values()).count(norm[letter]) > 1 and "![" not in options[letter]:
                pos = q.get("option_positions", {}).get(letter)
                if pos:
                    scale = doc[pos["page"] - 1].rect.width / 595.0
                    x0, y0, x1, y1 = [v * scale for v in pos["bbox"]]
                    v = {
                        "page": pos["page"],
                        "bbox": pos["bbox"],
                        "bbox_raw": [
                            max(0, x0 - 8 * scale),
                            max(0, y0 - 4 * scale),
                            min(doc[pos["page"] - 1].rect.width, x0 + 270 * scale),
                            min(doc[pos["page"] - 1].rect.height, y0 + 110 * scale),
                        ],
                    }
                    md, sha = fig_md(doc, v)
                    options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                    report["figures"].add(sha)
                    report["graphicOptions"] += 1
                else:
                    options[letter] = f"Alternativa {letter} — {options[letter]}"
                report["repairs"].append((key, num, f"duplicate-option-{letter}"))
        # Seed invariant: no figure URL repeats within a row.
        # A reused option figure becomes a distinct slice crop.
        seen_urls = set(
            re.findall(r"main/([0-9a-f]{64})\.webp", prompt)
        )
        for letter in "ABCD":
            urls = re.findall(r"main/([0-9a-f]{64})\.webp", options[letter])
            if urls and any(u in seen_urls for u in urls) and (q["visuals"] or q.get("option_positions", {}).get(letter)):
                if q["visuals"]:
                    md, sha = fig_md_slice(doc, q["visuals"][-1], "ABCD".index(letter))
                else:
                    pos = q["option_positions"][letter]
                    scale = doc[pos["page"] - 1].rect.width / 595.0
                    x0, y0, x1, y1 = [v * scale for v in pos["bbox"]]
                    v = {
                        "page": pos["page"],
                        "bbox": pos["bbox"],
                        "bbox_raw": [
                            max(0, x0 - 8 * scale),
                            max(0, y0 - 4 * scale),
                            min(doc[pos["page"] - 1].rect.width, x0 + 270 * scale),
                            min(doc[pos["page"] - 1].rect.height, y0 + 110 * scale),
                        ],
                    }
                    md, sha = fig_md_slice(doc, v, "ABCD".index(letter))
                options[letter] = f"Alternativa {letter} — ver figura\n\n{md}"
                report["figures"].add(sha)
                report["repairs"].append((key, num, f"dedup-figure-{letter}"))
                urls = [sha]
            seen_urls.update(urls)
        opts = [options[l] for l in "ABCD"]
        old = OLD.get((key, num))
        if english_ratio(prompt) > 0.16:
            subject, secondary, method = "ingles", None, "texto em inglês (regra de stopwords)"
        else:
            pred = subj.predict(prompt, opts)
            subject, prob = pred[0]
            method = "classificador treinado fora da UNICAMP"
            if old and old[11] in subj.CLASSES and old[11] != subject:
                old_prob = dict(pred).get(old[11], 0)
                if old_prob >= 0.18 and prob < 0.45:
                    subject = old[11]
                    method = "classificador + rótulo anterior concordando"
            secondary = None
            for cand, cprob in pred:
                if cand != subject and cprob >= 0.25:
                    secondary = cand
                    break
        report["subjectMethod"][method] = report["subjectMethod"].get(method, 0) + 1
        difficulty = 2
        joined = prompt + " ".join(opts)
        has_bold = bool(re.search(r"\*\*[^*]", joined))
        has_italic = bool(re.search(r"(?<!\*)\*[^*\n]+\*(?!\*)", joined))
        has_underline = "<u>" in joined
        report["emphasis"]["bold"] += has_bold
        report["emphasis"]["italic"] += has_italic
        report["emphasis"]["underline"] += has_underline
        report["emphasis"]["any"] += has_bold or has_italic or has_underline
        annulled = answer is None
        also = []
        if annulled:
            report["annulled"].append((key, num))
            correct = None
        else:
            correct = "ABCD".index(answer[0])
            also = ["ABCD".index(c) for c in answer[1:]]
            if also:
                report["double"].append((key, num, answer))
        if old is not None and isinstance(old[5][-1], int):
            report["crossCheck"]["total"] += 1
            if correct is not None and old[5][-1] == correct:
                report["crossCheck"]["agree"] += 1
            else:
                report["crossCheck"]["disagree"].append(
                    (key, num, old[5][-1], correct)
                )
        h = hashlib.sha256((prompt + "|".join(opts)).encode()).hexdigest()[:8]
        ext = f"official:{entry['groupKey']}-q{num:03d}-{h}"
        edition_label = (
            "Vestibular Indígena"
            if entry["edition"] == "indigena"
            else "1ª fase"
            + (" dia 1" if entry["edition"].endswith("dia1") else "")
            + (" dia 2" if entry["edition"].endswith("dia2") else "")
        )
        note = (
            f"Prova completa reextraída do caderno oficial COMVEST "
            f"({edition_label} {y}"
            + (f", provas {entry['pair']}" if entry.get("pair") else "")
            + ") + gabarito oficial (2026-12-26); matéria por "
            + method
        )
        if key == "2018":
            note += "; gabarito oficial em imagem, transcrição conferida por OCR"
        if also:
            note += "; gabarito oficial aceita duas alternativas"
        tuple_row = [
            4,
            ext,
            0,
            prompt,
            difficulty,
            opts + [correct],
            (
                f"Comvest / Vestibular Indígena Unicamp {y}"
                if entry["edition"] == "indigena"
                else f"Comvest / Vestibular Unicamp {y}"
            ),
            8,
            entry["provaUrl"],
            "UNICAMP",
            y,
            subject,
            None,
            0,
            "UNICAMP",
            None,
            note,
            secondary,
        ]
        if annulled:
            tuple_row += [None, "annulled"]
        elif also:
            tuple_row += [None, None, also]
        rows.append(tuple_row)

print(
    "rows",
    len(rows),
    "figures",
    len(report["figures"]),
    "emphasis",
    report["emphasis"],
    "annulled",
    report["annulled"],
    "double",
    report["double"],
    "shared",
    report["shared"],
    "graphicOptions",
    report["graphicOptions"],
)
print("subjectMethod", report["subjectMethod"])
print("crossCheck", report["crossCheck"]["agree"], "/", report["crossCheck"]["total"], report["crossCheck"]["disagree"][:20])
print("repairs", len(report["repairs"]))
print(report["repairs"][:100])
json.dump(rows, open("/tmp/unicamp-work/unicamp-rows.json", "w"), ensure_ascii=False)
json.dump(
    {**report, "figures": sorted(report["figures"])},
    open("/tmp/unicamp-work/unicamp-report.json", "w"),
    ensure_ascii=False,
    indent=1,
)
