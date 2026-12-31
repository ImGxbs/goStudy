#!/usr/bin/env python3
"""Assemble CEFET-MG pack rows from proto-YYYY.json extractions.

Rows replace the 444 partial embedded rows via tombstones
(official re-extraction, like prior board completions) and add
every missing slot. License index 2 (pack v1 must decode on
installed 0.4; index 12 CEFET-MG arrives with next APK).
Figures cropped from official PDFs to figures-local/<sha>.webp
+ .webp.b64.txt hosting copies; prompt refs use the hosted
figures/ path format already used by the app.
"""
import base64
import glob
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

import io

import pymupdf
from PIL import Image

HERE = Path(__file__).parent
FIGDIR = HERE / "figures-local"
FIGDIR.mkdir(exist_ok=True)
MIRROR = HERE.parent / "figure-rescue-2026-12-25-enem-encceja-cefet" / "pdfs"

SOURCE_URLS = {
    2005: "https://copeve.cefetmg.br/processos/20051_TEC/arquivos/provas/prova-ensino-tecnico-integrado-e-concomitancia-interna-2005-1/download",
    2006: "https://copeve.cefetmg.br/processos/20061_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2006-1/download",
    2007: "https://copeve.cefetmg.br/processos/20071_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2007-1/download",
    2008: "https://copeve.cefetmg.br/processos/20081_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2008-1/download",
    2009: "https://copeve.cefetmg.br/processos/20091_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2009-1/download",
    2010: "https://copeve.cefetmg.br/processos/20101_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2010-1/download",
    2011: "https://copeve.cefetmg.br/processos/20111_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2011-1/download",
    2012: "https://copeve.cefetmg.br/processos/2012_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2012/download",
    2013: "https://copeve.cefetmg.br/processos/2013_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2013/download",
    2014: "https://copeve.cefetmg.br/processos/2014_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2014/download",
    2015: "https://copeve.cefetmg.br/processos/2015_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2015/download",
    2016: "https://copeve.cefetmg.br/processos/2016_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2016/download",
    2017: "https://copeve.cefetmg.br/processos/2017_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2017/download",
    2018: "https://copeve.cefetmg.br/processos/2018_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2018/download",
    2019: "https://copeve.cefetmg.br/processos/2019_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2019/download",
    2020: "https://copeve.cefetmg.br/processos/2020_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2020/download",
    2022: "https://copeve.cefetmg.br/processos/2022_TEC/arquivos/provas/prova-ensino-tecnico-2022/download",
    2023: "https://copeve.cefetmg.br/processos/2023_TEC/arquivos/provas/prova-ensino-tecnico-2023/download",
    2024: "https://copeve.cefetmg.br/processos/2024_TEC/arquivos/provas/prova-ensino-tecnico-2024/download",
    2025: "https://copeve.cefetmg.br/processos/2025_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2025/download",
    2026: "https://copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026/download",
}

_cache = {}


def crop(doc, page, bbox, pad=6):
    key = (id(doc), page, tuple(round(v) for v in bbox))
    if key in _cache:
        return _cache[key]
    rect = pymupdf.Rect(*bbox)
    rect.x0 -= pad; rect.y0 -= pad; rect.x1 += pad; rect.y1 += pad
    pix = doc[page - 1].get_pixmap(clip=rect, dpi=200, alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=4)
    data = buf.getvalue()
    sha = hashlib.sha256(data).hexdigest()
    dest = FIGDIR / f"{sha}.webp"
    if not dest.exists():
        dest.write_bytes(data)
        (FIGDIR / f"{sha}.webp.b64.txt").write_text(
            base64.b64encode(data).decode())
    out = (sha, pix.width, pix.height)
    _cache[key] = out
    return out


def fig_md(doc, fig):
    sha, w, h = crop(doc, fig["page"], fig["bbox"])
    return f"![figura|{w}x{h}](https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/{sha}.webp)"


def find_pdf(year, name):
    for base in (HERE / "pdfs", MIRROR):
        p = base / name
        if p.exists():
            return p
    raise FileNotFoundError(name)


rows = []
report = {"years": {}, "subjects": Counter(), "figures": set(),
          "figureRefs": 0, "annulled": [], "double": [],
          "emphasis": Counter(), "problems": []}

for proto_path in sorted(glob.glob(str(HERE / "proto-*.json"))):
    d = json.load(open(proto_path))
    year = d["year"]
    doc = pymupdf.open(find_pdf(year, d["prova_pdf"]))
    key = (d.get("gabarito") or {}).get("key") or {}
    overrides = {}
    ov = HERE / "gabarito-overrides.json"
    if ov.exists():
        overrides = json.load(open(ov))
    if not key and str(year) in overrides:
        # Filled-bubble gabarito transcribed from the official
        # sheet image (2024/2026); * = ANULADA.
        key = {str(i + 1): {"letter": None if ch == "*" else ch,
                             "annulled": ch == "*", "also_correct": []}
               for i, ch in enumerate(overrides[str(year)])}
    if not d["cover"]["expected"] or len(key) < d["cover"]["expected"]:
        report["problems"].append((year, 0, "skipped-no-gabarito"))
        continue
    base_by_q = {}
    for g in d["base_groups"]:
        if g["kind"] != "explicit":
            continue
        mds = [fig_md(doc, f) for f in g.get("figures", [])]
        text = g.get("text", "").strip()
        joined = "\n\n".join([x for x in [text] + mds if x])
        for n in g["questions"]:
            base_by_q[n] = joined
    yrep = {"expected": d["cover"]["expected"], "rows": 0}
    for q in d["questions"]:
        num = q["number"]
        k = key.get(str(num))
        if not k:
            report["problems"].append((year, num, "no-gabarito"))
            continue
        opt_figs = {}
        for f in q.get("figures", []):
            ctx = f.get("context", "")
            if ctx.startswith("option:"):
                opt_figs.setdefault(ctx.split(":")[1], []).append(f)
        opts = []
        for letter in "ABCD":
            text = (q["alternatives"].get(letter) or "").strip()
            mds = [fig_md(doc, f) for f in opt_figs.get(letter, [])]
            report["figureRefs"] += len(mds)
            if mds:
                text = "\n\n".join(
                    [text or f"Alternativa {letter} — ver figura"] + mds)
            if not text:
                text = f"Alternativa {letter} — ver figura da questão"
                report["problems"].append((year, num, f"empty-alt-{letter}"))
            opts.append(text)
        prompt_parts = []
        if num in base_by_q and base_by_q[num]:
            prompt_parts.append(base_by_q[num])
        prompt_parts.append(q["stem"].strip())
        for f in q.get("figures", []):
            if f.get("context", "").startswith("option:"):
                continue
            prompt_parts.append(fig_md(doc, f))
            report["figureRefs"] += 1
        prompt = "\n\n".join(p for p in prompt_parts if p)
        for sha in re.findall(r"figures/([0-9a-f]{64})\.webp", prompt):
            report["figures"].add(sha)
        if len(prompt) > 10000:
            report["problems"].append((year, num, f"prompt-{len(prompt)}"))
            prompt = prompt[:10000]
        subject = q["subject"]
        if subject is None and year == 2026:
            subject = ("ciencias" if num <= 38 else
                       "geografia" if num <= 44 else "historia")
        if subject is None and year in (2022, 2023):
            # capa 2022/2023: 20 Linguagens + 20 Matematica
            subject = "portugues" if num <= 20 else "matematica"
        report["subjects"][subject] += 1
        joined = prompt + " ".join(opts)
        report["emphasis"]["bold"] += bool(re.search(r"\*\*[^*]", joined))
        report["emphasis"]["italic"] += bool(
            re.search(r"(?<!\*)\*[^*\n]+\*(?!\*)", joined))
        report["emphasis"]["underline"] += "<u>" in joined
        annulled = k["annulled"]
        also = [ "ABCD".index(x) for x in k.get("also_correct", [])]
        correct = None if annulled else "ABCD".index(k["letter"])
        if annulled:
            report["annulled"].append((year, num))
        if also:
            report["double"].append((year, num, k["letter"], k["also_correct"]))
        h = hashlib.sha256((prompt + "|".join(opts)).encode()).hexdigest()[:8]
        ext = f"official:cefetmg-{year}-q{num:03d}-{h}"
        note = (
            f"Prova completa reextraída do caderno oficial CEFET-MG {year} "
            "+ gabarito oficial (2026-12-30); matéria pela faixa "
            "estrutural do caderno; reprodução apenas para fins "
            "didáticos, citada a fonte"
            + ("; questão anulada oficialmente" if annulled else "")
            + (f"; gabarito oficial aceita também {k['also_correct']}" if also else "")
        )
        row = [4, ext, 0, prompt, 0, opts + [correct],
               f"CEFET-MG {year} · reprodução apenas para fins didáticos, citada a fonte",
               2, SOURCE_URLS.get(year), "CEFET-MG", year, subject,
               None, 0, "CEFET-MG", None, note, None]
        if annulled:
            row += [None, "annulled"]
        elif also:
            row += [None, None, also]
        rows.append(row)
        yrep["rows"] += 1
    report["years"][year] = yrep

with open(HERE / "rows.jsonl", "w") as fh:
    for r in rows:
        fh.write(json.dumps(r, ensure_ascii=False) + "\n")
report["figures"] = sorted(report["figures"])
report["subjects"] = dict(report["subjects"])
report["emphasis"] = dict(report["emphasis"])
json.dump(report, open(HERE / "assemble-report.json", "w"),
          ensure_ascii=False, indent=1)
print("rows", len(rows), "years", report["years"])
print("subjects", report["subjects"], "figures", len(report["figures"]),
      "refs", report["figureRefs"], "annulled", report["annulled"],
      "double", report["double"], "emphasis", report["emphasis"])
print("problems", report["problems"][:40], len(report["problems"]))
