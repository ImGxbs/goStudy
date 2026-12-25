#!/usr/bin/env python3
"""Extract question figures from official exam PDFs into a hosting bundle.

Gabriel (2026-12-24, correction): figures are NOT preinstalled in the
APK. They are hosted externally and the app downloads them on demand
into its permanent cache. Hosting decision (same day): open the
existing ImGxbs/goStudy repository and serve the crops from its ROOT
(raw.githubusercontent.com, jsDelivr mirror; verified live
2026-12-24: root URLs answer 200, figures/ path 404s).
himself in GitHub Settings > Danger Zone; this tool only *prepares*
the bundle locally, never publishes/uploads, and never edits app code
or the seed. See docs/QUESTION-FIGURE-HOSTING.md.

What it does
------------
1. Decodes the embedded seed (apps/mobile/src/practice/question-seed)
   and lists figure-reference candidates whose prompt depends on a
   figure that is not in the seed (candidates.json).
2. For every banca (Gabriel, 2026-12-24: extract from the respective
   official exam rather than quarantine, whenever the official PDF is
   accessible) downloads the
   official prova PDF from the exact `sourceUrl` recorded in the seed
   row (never a guessed URL), locates the question block by its
   header (`Questão NN` / `NN.` / `(NN)`), verifies the block text
   against the seed prompt, and crops the figure region only:
   rendered page ink that is not explained by text word boxes,
   bounded above by the question/base-text start and below by the
   first alternative line, so a crop can never contain the
   alternatives or a gabarito. Crops containing an alternative marker
   or answer-leak wording are rejected, not shipped.
3. Writes content-addressed WebP crops + manifest.json (hosted URL
   template placeholder + `![figura|WxH](url)` snippet per question)
   + failures.json with an exact reason per non-extracted candidate.

Dependencies: pdftotext/pdftoppm (poppler), Python 3, Pillow, numpy.
PDFs/page renders cache under ~/workspace/gostudy-figures/.cache.

Usage:
  python3 tools/extract-question-figures.py candidates
  python3 tools/extract-question-figures.py extract --all --include-quarantine
  python3 tools/extract-question-figures.py extract [--bancas ETEC,COTUCA] [--limit N]
  python3 tools/extract-question-figures.py contact-sheet
"""
import argparse
import base64
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"
STAGING = Path.home() / "workspace/gostudy-figures"
CACHE = Path(os.environ.get("GOSTUDY_FIGURE_CACHE",
                            Path.home() / ".cache/gostudy-figures-cache"))
# Gabriel (2026-12-24): host the crops at the ROOT of the public
# ImGxbs/goStudy repo (root URLs verified live; figures/ 404s). This
# tool never publishes: it prepares crops + manifest + a root-layout
# zip for upload. jsDelivr serves the same public repo as a mirror.
HOST_TEMPLATE = "https://raw.githubusercontent.com/ImGxbs/goStudy/main/{sha256}.webp"
MIRROR_TEMPLATE = "https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/{sha256}.webp"
DPI = 220

# Seed tuple indexes (see question-seed-logic.ts SeedCandidate).
P_PROVIDER, P_ID, P_TYPE, P_PROMPT, P_PAYLOAD = 0, 1, 2, 3, 5
P_SOURCE_URL, P_BANCA, P_YEAR, P_SUBJECT = 8, 9, 10, 11

FIGURE_NOUN = (
    r"(?:figura|imagem|gr[aá]fico|mapa|charge|tirinha|esquema|diagrama|"
    r"fotografia|infogr[aá]fico|cartum|quadrinho|desenho|ilustra[çc][aã]o|"
    r"tabela|quadro|cartograma)"
)
STRONG_PATTERNS = [
    # "figura abaixo / gráfico a seguir / mapa ao lado ..."
    re.compile(rf"\b{FIGURE_NOUN}\b[^.\n]{{0,60}}\b(abaixo|acima|a seguir|ao lado|seguinte|anterior)\b", re.I),
    # "de acordo com o gráfico / na figura / observe a imagem / leia a charge ..."
    re.compile(
        rf"\b(de acordo com|com base n[ao]|observando|analisando|a partir d[ao]|"
        rf"na|no|da|do|pela|pelo|considere|observe|leia|analise|segundo)\s+"
        rf"(a\s+|o\s+|as\s+|os\s+)?{FIGURE_NOUN}\b",
        re.I,
    ),
    # "figura 2 / gráfico 1 / tabela 3 ..."
    re.compile(rf"\b{FIGURE_NOUN}\s+(?:\d+|i{{1,3}}|iv|v)\b", re.I),
    # "a figura mostra/ilustra/representa", "conforme mostra a figura", "como na figura"
    re.compile(rf"\b{FIGURE_NOUN}\s+(mostra|ilustra|representa|apresenta|indica)\b", re.I),
    re.compile(rf"\b(conforme|como|segundo)\s+(mostra\s+|indicado\s+n[ao]\s+)?(a\s+|o\s+)?{FIGURE_NOUN}\b", re.I),
    re.compile(rf"\brepresentad[oa]s?\s+(n[ao]|pela|pelo)\s+{FIGURE_NOUN}\b", re.I),
    re.compile(rf"\brefere-se\s+(ao|à|a)\s+{FIGURE_NOUN}\b", re.I),
]
BROAD_NOUN = re.compile(rf"\b{FIGURE_NOUN}\b", re.I)
EXCLUSIONS = [
    re.compile(r"figura de linguagem", re.I),
    re.compile(r"tabela peri[oó]dica", re.I),
    re.compile(r"conjunto imagem", re.I),
    re.compile(r"imagem e semelhan[çc]a", re.I),
    re.compile(r"desenho animado", re.I),
    re.compile(r"figura (materna|paterna|publica|central)", re.I),
]
IMAGE_MARKUP = re.compile(r"!\[|https?://\S+\.(?:png|jpe?g|webp|gif)", re.I)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def decode_seed():
    rows = []
    for f in sorted(SEED_DIR.glob("chunk-*.ts")):
        b64 = re.search(r'"([A-Za-z0-9+/=]+)"', f.read_text()).group(1)
        raw = gzip.decompress(base64.b64decode(b64)).decode("utf8")
        # Rows are newline-joined JSON tuples, but some prompts carry
        # literal newlines inside strings: decode a stream instead.
        decoder = json.JSONDecoder(strict=False)
        pos = 0
        while pos < len(raw):
            while pos < len(raw) and raw[pos] in " \t\r\n":
                pos += 1
            if pos >= len(raw):
                break
            row, pos = decoder.raw_decode(raw, pos)
            rows.append(row)
    return rows


def figure_kind(prompt: str) -> str:
    m = BROAD_NOUN.search(prompt)
    if not m:
        return "figura"
    noun = norm(m.group(0))
    return {"grafico": "grafico", "mapa": "mapa", "cartograma": "mapa",
            "tabela": "tabela", "quadro": "tabela"}.get(noun, noun)


def is_candidate(prompt: str, broad: bool = False) -> bool:
    if IMAGE_MARKUP.search(prompt):
        return False
    if any(p.search(prompt) for p in EXCLUSIONS) and not STRONG_PATTERNS[0].search(prompt):
        # "tabela periódica" etc. only counts with an explicit deictic.
        if not re.search(rf"\b{FIGURE_NOUN}\b[^.\n]{{0,40}}\b(abaixo|a seguir|ao lado)\b", prompt, re.I):
            return False
    if any(p.search(prompt) for p in STRONG_PATTERNS):
        return True
    return broad and bool(BROAD_NOUN.search(prompt))


def question_number(external_id: str):
    m = re.search(r"-q0*(\d+)[a-z]?(?:-|$)", external_id)
    if m:
        return int(m.group(1))
    m = re.search(r"[_-]0*(\d{1,3})$", external_id)
    return int(m.group(1)) if m else None


DRAWABLE = {"figura", "imagem", "grafico", "mapa", "charge", "tirinha",
            "esquema", "diagrama", "fotografia", "infografico", "cartum",
            "quadrinho", "desenho", "ilustracao", "cartograma"}


def candidate_tier(prompt: str) -> str:
    """drawable = needs the picture; table = tabela/quadro reference;
    transcribed-data-likely = figure ref but the prompt itself carries
    >=8 numeric tokens after it (values likely transcribed in text)."""
    kind = figure_kind(prompt)
    m = BROAD_NOUN.search(prompt)
    after = prompt[m.start():] if m else prompt
    nums = len(re.findall(r"\d+[.,]?\d*", after))
    if kind in ("tabela",):
        return "table"
    if nums >= 8 and kind in ("grafico", "tabela"):
        return "transcribed-data-likely"
    return "drawable" if kind in DRAWABLE else "other"


def cmd_candidates(_args):
    rows = decode_seed()
    cands = []
    for r in rows:
        if not is_candidate(r[P_PROMPT]):
            continue
        cands.append({
            "externalId": r[P_ID], "banca": r[P_BANCA], "year": r[P_YEAR],
            "subject": r[P_SUBJECT], "sourceUrl": r[P_SOURCE_URL],
            "questionNumber": question_number(r[P_ID]),
            "figureKind": figure_kind(r[P_PROMPT]), "tier": candidate_tier(r[P_PROMPT]),
            "promptExcerpt": re.sub(r"\s+", " ", r[P_PROMPT])[:240],
        })
    cands.sort(key=lambda c: (str(c["banca"]), c["year"] or 0, c["externalId"]))
    STAGING.mkdir(parents=True, exist_ok=True)
    by_banca = {}
    for c in cands:
        by_banca[str(c["banca"])] = by_banca.get(str(c["banca"]), 0) + 1
    by_tier = {}
    for c in cands:
        by_tier[c["tier"]] = by_tier.get(c["tier"], 0) + 1
    out = {"seedRows": len(rows), "candidateCount": len(cands), "byTier": by_tier,
           "byBanca": dict(sorted(by_banca.items(), key=lambda kv: -kv[1])),
           "detector": "strong figure-reference patterns (see tool docstring); "
                       "rows already carrying image markup excluded",
           "candidates": cands}
    (STAGING / "candidates.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"seed={len(rows)} candidates={len(cands)} byTier={by_tier} byBanca={out['byBanca']}")
    return cands


# ---------------------------------------------------------------- PDFs
def download_pdf(url: str):
    """Exact seed/manifest URL only. Returns (path, sha256) or raises.

    Google Drive file links (OBMEP) resolve through Drive's download
    endpoint for the same file id; .zip exam bundles (Escola Naval)
    yield their prova PDF (never a gabarito member); .rar bundles and
    dataset landing pages are not an accessible official PDF and fail
    with that exact reason instead of being guessed around.
    """
    CACHE.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(url.encode()).hexdigest()[:24]
    path = CACHE / f"{key}.pdf"
    if path.exists() and path.stat().st_size > 10000:
        data = path.read_bytes()
        if data[:4] == b"%PDF":
            return path, hashlib.sha256(data).hexdigest()
    if "huggingface.co/datasets/" in url:
        raise RuntimeError("source-is-dataset-page-not-official-pdf")
    if url.lower().split("?")[0].endswith(".rar"):
        raise RuntimeError("source-is-rar-archive-not-accessible-pdf")
    fetch_url = url
    drive = re.search(r"drive\.google\.com/file/d/([\w-]+)", url)
    if drive:
        fetch_url = f"https://drive.google.com/uc?export=download&id={drive.group(1)}"
    fail_marker = CACHE / f"{key}.failed"
    if fail_marker.exists():
        import time
        if time.time() - fail_marker.stat().st_mtime < 86400:
            raise RuntimeError(fail_marker.read_text().strip() + " (cached<24h)")
    raw_path = CACHE / f"{key}.download"
    proc = subprocess.run(
        ["curl", "-sL", "--connect-timeout", "15", "--max-time", "90", "-A", "Mozilla/5.0",
         "-o", str(raw_path), fetch_url],
        capture_output=True, text=True)
    if proc.returncode != 0 or not raw_path.exists():
        reason = f"download-failed curl-exit-{proc.returncode}"
        fail_marker.write_text(reason)
        raise RuntimeError(reason)
    data = raw_path.read_bytes()
    if data[:2] == b"PK":  # zip bundle: take the prova, never gabarito
        import io
        import zipfile
        try:
            bundle = zipfile.ZipFile(io.BytesIO(data))
        except Exception:
            fail_marker.write_text("download-zip-unreadable")
            raise RuntimeError("download-zip-unreadable")
        members = [n for n in bundle.namelist()
                   if n.lower().endswith(".pdf")
                   and not re.search(r"gabarito|resposta", n, re.I)]
        if not members:
            fail_marker.write_text("download-zip-no-prova-pdf")
            raise RuntimeError("download-zip-no-prova-pdf")
        members.sort(key=lambda n: bundle.getinfo(n).file_size, reverse=True)
        data = bundle.read(members[0])
    if data[:4] != b"%PDF" or len(data) < 10000:
        raw_path.unlink(missing_ok=True)
        reason = f"download-not-pdf bytes={len(data)} head={data[:40]!r}"
        fail_marker.write_text(reason)
        raise RuntimeError(reason)
    path.write_bytes(data)
    raw_path.unlink(missing_ok=True)
    return path, hashlib.sha256(data).hexdigest()


def parse_bbox(pdf: Path):
    """Pages -> [{width,height,words:[(x0,y0,x1,y1,text)]}] in PDF points."""
    out = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"],
                         capture_output=True, text=True).stdout
    # Some cadernos embed control glyphs (e.g. \x03) that break XML.
    out = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", out)
    root = ET.fromstring(out)
    ns = {"x": "http://www.w3.org/1999/xhtml"}
    pages = []
    for page in root.iter("{http://www.w3.org/1999/xhtml}page"):
        words = [(float(w.get("xMin")), float(w.get("yMin")),
                  float(w.get("xMax")), float(w.get("yMax")), w.text or "")
                 for w in page.iter("{http://www.w3.org/1999/xhtml}word")]
        pages.append({"width": float(page.get("width")),
                      "height": float(page.get("height")), "words": words})
    return pages


def lines_of(page):
    """Group words into lines: [{y0,y1,x0,x1,text,words}] top->bottom."""
    lines = []
    for w in sorted(page["words"], key=lambda w: (round(w[1] / 3), w[0])):
        # A large horizontal gap is a column gutter (ENEM/FUVEST
        # two-column cadernos): never merge columns into one line.
        if lines and abs(w[1] - lines[-1]["y0"]) < 4 and w[0] - lines[-1]["x1"] < 42:
            ln = lines[-1]
            ln["words"].append(w)
            ln["y0"] = min(ln["y0"], w[1]); ln["y1"] = max(ln["y1"], w[3])
            ln["x0"] = min(ln["x0"], w[0]); ln["x1"] = max(ln["x1"], w[2])
        else:
            lines.append({"y0": w[1], "y1": w[3], "x0": w[0], "x1": w[2], "words": [w]})
    for ln in lines:
        ln["words"].sort(key=lambda w: w[0])
        ln["text"] = " ".join(w[4] for w in ln["words"])
    return lines


HEADER_RES = [
    re.compile(r"^quest[aã]o\s*0*(\d{1,3})\b", re.I),          # ETEC/ENEM
    re.compile(r"^\(0*(\d{1,3})\)\s"),                          # CEFET-MG "(49) ..."
    re.compile(r"^0*(\d{1,3})\.\s+\S"),                         # COTUCA/COTIL "17. ..."
    re.compile(r"^0*(\d{1,3})\)\s+\S"),                         # "17) ..."
    re.compile(r"^0*(\d{1,3})\s*[-–]\s+\S"),                    # "17 - ..."
]
ALT_RE = re.compile(r"^\(?([a-eA-E])\)\s|^\(([a-eA-E])\)")


def find_headers(pages):
    """Sequential question headers: [(number, page_idx, y0, x0)].

    Keeps only a strictly increasing run (instruction lists restart at
    1 and are dropped once real questions advance past them; a later
    restart is ignored). Two-column cadernos still order by page/y,
    which is the reading order for the priority bancas.
    """
    raw = []
    for pi, page in enumerate(pages):
        for ln in lines_of(page):
            for style, rx in enumerate(HEADER_RES):
                m = rx.match(ln["text"].strip())
                if m:
                    raw.append((int(m.group(1)), pi, ln["y0"], ln["x0"], style))
                    break
    # Best increasing sequence starting at a Q1. "Questão NN" headers
    # score 3, bare "NN." score 1: ETEC instruction lists (1..15, bare)
    # otherwise tie with the real questions and steal the low numbers.
    # Reading order: page, then column (left half before right), then y.
    raw.sort(key=lambda it: (it[1], 0 if it[3] < pages[it[1]]["width"] * 0.5 else 1, it[2]))
    best, best_score = [], -1
    for start in range(len(raw)):
        if raw[start][0] != 1:
            continue
        seq, expect = [], 1
        for item in raw[start:]:
            if item[0] == expect:
                seq.append(item); expect += 1
            elif item[0] > expect and item[0] - expect <= 3:
                seq.append(item); expect = item[0] + 1
        score = sum(3 if it[4] == 0 else 1 for it in seq)
        if (score, len(seq)) > (best_score, len(best)):
            best, best_score = seq, score
    if not best:  # no Q1 seen (partial caderno): greedy increasing
        expect = 0
        for item in raw:
            if item[0] > expect:
                best.append(item); expect = item[0]
    return [it[:4] for it in best]


def block_region(pages, headers, qnum):
    """(start, end, base_start) as (page_idx, y) bounds for a question.

    start = its header; end = first alternative line or next header;
    base_start = end of previous question's alternatives (texto-base
    zone, where a shared figure usually sits).
    """
    idx = next((i for i, h in enumerate(headers) if h[0] == qnum), None)
    if idx is None:
        return None
    _, sp, sy, _ = headers[idx]
    if idx + 1 < len(headers):
        _, ep, ey, _ = headers[idx + 1]
    else:
        ep, ey = len(pages) - 1, pages[-1]["height"]
    # First alternative line after the header, before next header.
    alt = None
    for pi in range(sp, ep + 1):
        for ln in lines_of(pages[pi]):
            if pi == sp and ln["y0"] <= sy + 2:
                continue
            if pi == ep and ln["y0"] >= ey:
                break
            if ALT_RE.match(ln["text"].strip()):
                alt = (pi, ln["y0"])
                break
        if alt:
            break
    # No alternatives found (last question / odd layout): never let
    # the zone run to the end of the document (portaria/answer sheet).
    end = alt or (min(ep, sp + 1), pages[min(ep, sp + 1)]["height"])
    # Last alternative line end (extended-zone figures must straddle
    # the alternatives, not sit wholly after them = next base text).
    alt_end = end
    if alt:
        for pi in range(alt[0], ep + 1):
            for ln in lines_of(pages[pi]):
                if pi == ep and ln["y0"] >= ey:
                    break
                if ALT_RE.match(ln["text"].strip()):
                    alt_end = (pi, ln["y1"])
    # Base zone: after previous question's last alternative line.
    if idx == 0:
        base_start = (sp, max(0.0, sy - pages[sp]["height"] * 0.55))
    else:
        _, pp, py, _ = headers[idx - 1]
        last_alt_end = None
        for pi in range(pp, sp + 1):
            for ln in lines_of(pages[pi]):
                if pi == pp and ln["y0"] <= py + 2:
                    continue
                if pi == sp and ln["y0"] >= sy:
                    break
                if ALT_RE.match(ln["text"].strip()):
                    last_alt_end = (pi, ln["y1"])
        base_start = last_alt_end or (pp, py)
    return {"start": (sp, sy), "end": end, "altEnd": alt_end,
            "baseStart": base_start, "nextHeader": (ep, ey)}


def region_text(pages, a, b):
    words = []
    for pi in range(a[0], b[0] + 1):
        for w in pages[pi]["words"]:
            if pi == a[0] and w[3] < a[1]:
                continue
            if pi == b[0] and w[1] > b[1]:
                continue
            words.append(w[4])
    return " ".join(words)


def prompt_overlap(prompt: str, text: str) -> float:
    pw = [w for w in norm(prompt).split() if len(w) >= 4]
    if not pw:
        return 0.0
    tw = set(norm(text).split())
    return sum(1 for w in pw if w in tw) / len(pw)


# ------------------------------------------------------------ ink crop
def render_page(pdf: Path, page_idx: int) -> Image.Image:
    prefix = CACHE / f"page-{hashlib.sha256(str(pdf).encode()).hexdigest()[:12]}-{page_idx}"
    out = Path(str(prefix) + ".png")
    if not out.exists():
        subprocess.run(["pdftoppm", "-png", "-r", str(DPI), "-f", str(page_idx + 1),
                        "-l", str(page_idx + 1), "-singlefile", str(pdf), str(prefix)],
                       check=True, capture_output=True)
    return Image.open(out).convert("RGB")


def components(mask: np.ndarray):
    """Connected components (4-connectivity): scipy if present, else
    a two-pass union-find fallback with identical output boxes."""
    try:
        from scipy import ndimage
    except ImportError:
        ndimage = None
    if ndimage is not None:
        labels, n = ndimage.label(mask)
        if n == 0:
            return []
        objs = ndimage.find_objects(labels)
        counts = np.bincount(labels.ravel(), minlength=n + 1)
        return [[sl[1].start, sl[0].start, sl[1].stop - 1, sl[0].stop - 1,
                 int(counts[i + 1])] for i, sl in enumerate(objs) if sl]
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    parent = [0]

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    nxt = 1
    for y in range(h):
        row = mask[y]
        for x in range(w):
            if not row[x]:
                continue
            left = labels[y, x - 1] if x else 0
            up = labels[y - 1, x] if y else 0
            if left and up and left != up:
                labels[y, x] = min(left, up)
                parent[max(find(left), find(up))] = min(find(left), find(up))
            elif left or up:
                labels[y, x] = left or up
            else:
                labels[y, x] = nxt
                parent.append(nxt)
                nxt += 1
    boxes = {}
    ys, xs = np.nonzero(labels)
    for y, x in zip(ys.tolist(), xs.tolist()):
        r = find(int(labels[y, x]))
        b = boxes.get(r)
        if b is None:
            boxes[r] = [x, y, x, y, 1]
        else:
            b[0] = min(b[0], x); b[1] = min(b[1], y)
            b[2] = max(b[2], x); b[3] = max(b[3], y); b[4] += 1
    return list(boxes.values())


def figure_clusters(pdf, pages, pi, y_top_pt, y_bot_pt):
    """Non-text ink clusters on a page between y bounds (PDF points).

    Returns [{x0,y0,x1,y1,ink}] in points, merged across small gaps.
    """
    page = pages[pi]
    img = render_page(pdf, pi)
    scale = img.width / page["width"]
    arr = np.asarray(img).astype(np.int16)
    ink = (arr.min(axis=2) < 205) | ((arr.max(axis=2) - arr.min(axis=2)) > 45)
    # Mask every text word box (dilated): what remains is figure ink.
    for (x0, y0, x1, y1, _t) in page["words"]:
        a, b = int((x0 - 2.5) * scale), int((y0 - 2.5) * scale)
        c, d = int((x1 + 2.5) * scale), int((y1 + 2.5) * scale)
        ink[max(0, b):d, max(0, a):c] = False
    top, bot = int(y_top_pt * scale), int(y_bot_pt * scale)
    ink[:max(0, top)] = False
    ink[bot:] = False
    # Downsample x2 for component speed; boxes scaled back after.
    small = ink[::2, ::2]
    boxes = []
    for (x0, y0, x1, y1, n) in components(small):
        b = {"x0": x0 * 2 / scale, "y0": y0 * 2 / scale,
             "x1": (x1 * 2 + 1) / scale, "y1": (y1 * 2 + 1) / scale,
             "ink": n * 4}
        w_pt, h_pt = b["x1"] - b["x0"], b["y1"] - b["y0"]
        if n < 25 or w_pt < 12 or h_pt < 8:
            continue
        if h_pt < 5 and w_pt > page["width"] * 0.5:
            continue  # horizontal rule / footer line
        if w_pt > page["width"] * 0.92 and h_pt > page["height"] * 0.85:
            continue  # page border/background
        boxes.append(b)
    # Merge clusters separated by small gaps (figure parts, masked labels).
    merged = True
    while merged:
        merged = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                gap_x = max(a["x0"], b["x0"]) - min(a["x1"], b["x1"])
                gap_y = max(a["y0"], b["y0"]) - min(a["y1"], b["y1"])
                # (Anisotropic wider merging was tried and reverted:
                # it fused figures with stem text boxes in QA.)
                if gap_x < 26 and gap_y < 26:
                    boxes[i] = {"x0": min(a["x0"], b["x0"]), "y0": min(a["y0"], b["y0"]),
                                "x1": max(a["x1"], b["x1"]), "y1": max(a["y1"], b["y1"]),
                                "ink": a["ink"] + b["ink"]}
                    del boxes[j]
                    merged = True
                    break
            if merged:
                break
    return [b for b in boxes
            if b["x1"] - b["x0"] >= 34 and b["y1"] - b["y0"] >= 20 and b["ink"] >= 350]


def crop_figure(pdf, pages, pi, box, y_top_pt, y_bot_pt):
    """Crop box (+labels inside, padded, clamped to region) -> PIL image."""
    page = pages[pi]
    x0, y0, x1, y1 = box["x0"], box["y0"], box["x1"], box["y1"]
    # Grow to include word boxes mostly inside the figure (axis labels,
    # legend, speech balloons) — but never a full text line that starts
    # at the left margin outside the figure horizontally.
    for (wx0, wy0, wx1, wy1, _t) in page["words"]:
        cx, cy = (wx0 + wx1) / 2, (wy0 + wy1) / 2
        # Grow to figure labels only: inside the ink box, short side
        # labels aligned with figure rows (axis years), or title/
        # caption words horizontally inside the figure's span. Stem
        # lines (full width, starting at the margin) stay out.
        inside = x0 - 5 <= cx <= x1 + 5 and y0 - 5 <= cy <= y1 + 5
        side = (y0 <= cy <= y1 and x0 - 72 <= cx <= x1 + 72
                and wx1 - wx0 < 72)
        if inside or side:
            x0, y0 = min(x0, wx0), min(y0, wy0)
            x1, y1 = max(x1, wx1), max(y1, wy1)
    # Title/caption: whole short lines horizontally inside the span,
    # just above/below the ink (a stem line extends past the span).
    for ln in lines_of(page):
        if ln["x0"] >= box["x0"] - 8 and ln["x1"] <= box["x1"] + 8 and \
                box["y0"] - 34 <= (ln["y0"] + ln["y1"]) / 2 <= box["y1"] + 34:
            x0, y0 = min(x0, ln["x0"]), min(y0, ln["y0"])
            x1, y1 = max(x1, ln["x1"]), max(y1, ln["y1"])
    pad = 7
    x0 = max(0, x0 - pad); x1 = min(page["width"], x1 + pad)
    y0 = max(y_top_pt, y0 - pad); y1 = min(y_bot_pt, y1 + pad)
    img = render_page(pdf, pi)
    scale = img.width / page["width"]
    crop = img.crop((int(x0 * scale), int(y0 * scale),
                     int(x1 * scale), int(y1 * scale)))
    # Trim near-white border, keep a small margin.
    gray = np.asarray(crop.convert("L"))
    rows = np.where(gray.min(axis=1) < 245)[0]
    cols = np.where(gray.min(axis=0) < 245)[0]
    if len(rows) and len(cols):
        m = 10
        crop = crop.crop((max(0, cols[0] - m), max(0, rows[0] - m),
                          min(crop.width, cols[-1] + m + 1),
                          min(crop.height, rows[-1] + m + 1)))
    if crop.width > 1200:
        crop = crop.resize((1200, round(crop.height * 1200 / crop.width)),
                           Image.LANCZOS)
    words_inside = [w[4] for w in page["words"]
                    if x0 <= (w[0] + w[2]) / 2 <= x1 and y0 <= (w[1] + w[3]) / 2 <= y1]
    # Words sliced by the crop edge = truncated figure/table fragment.
    cut_words = sum(
        1 for w in page["words"]
        if w[0] < x1 and w[2] > x0 and w[1] < y1 and w[3] > y0
        and not (x0 <= (w[0] + w[2]) / 2 <= x1 and y0 <= (w[1] + w[3]) / 2 <= y1))
    return crop, words_inside, (round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)), cut_words


LEAK_RE = re.compile(
    r"gabarito|alternativa correta|resposta correta|"
    r"respostas de \d|n[aã]o amasse|folha de respostas", re.I)


def extract_one(row, pdf, pdf_sha, pages, headers):
    qnum = question_number(row[P_ID])
    if qnum is None:
        raise RuntimeError("question-number-not-in-externalId")
    region = block_region(pages, headers, qnum)
    if region is None:
        raise RuntimeError(f"header-q{qnum}-not-found")
    text = region_text(pages, region["baseStart"], region["nextHeader"])
    overlap = prompt_overlap(row[P_PROMPT], text)
    if overlap < 0.35:
        raise RuntimeError(f"prompt-mismatch overlap={overlap:.2f}")
    # Region A: header -> alternatives. Region B: texto-base zone.
    # Region C: header -> next header, for layouts where the figure
    # sits beside/below the alternatives column (COTIL 2025 q17);
    # guarded below by rejecting crops containing alternative markers.
    zones = [("question", region["start"], region["end"]),
             ("base-text", region["baseStart"], region["start"]),
             ("question-extended", region["start"], region["nextHeader"])]
    prompt_words = set(norm(row[P_PROMPT]).split())
    fig_num = re.search(r"\bfigura\s+(\d+)\b", row[P_PROMPT], re.I)
    last_reason = "no-figure-ink-found"
    # Zone priority: question, then texto-base, then extended. Base
    # clusters competing on ink stole the previous question's figure
    # in QA (COTUCA 2018 q26), so they only win when the question
    # zone itself has no passing figure.
    for zone_group in ([zones[0]], [zones[1]], [zones[2]]):
        trials = []
        for zone_name, (pa, ya), (pb, yb) in zone_group:
            for pi in range(pa, pb + 1):
                top = ya if pi == pa else 0
                bot = yb if pi == pb else pages[pi]["height"]
                if bot - top < 30:
                    continue
                for box in figure_clusters(pdf, pages, pi, top, bot):
                    caption = 0
                    if fig_num:
                        # A standalone "Figura N" caption line inside or
                        # just beside the cluster (not a stem sentence
                        # mentioning figura N, which misled QA once).
                        for ln in lines_of(pages[pi]):
                            if re.fullmatch(rf"figura\s*{fig_num.group(1)}\.?",
                                            ln["text"].strip(), re.I) and \
                                    box["x0"] - 24 <= ln["x0"] <= box["x1"] and \
                                    box["y0"] - 24 <= ln["y0"] <= box["y1"] + 24:
                                caption = 1
                                break
                    trials.append((caption, box["ink"], zone_name, pi, top, bot, box))
        trials.sort(key=lambda t: (t[0], t[1]), reverse=True)
        for _cap, _ink, zone_name, pi, top, bot, box in trials:
            if zone_name == "question" and box["y1"] >= bot - 3:
                # Ink runs past the alternatives line: figure continues
                # beside the alternatives; the extended zone gets it whole.
                last_reason = "figure-truncated-by-alternatives-line"
                continue
            if zone_name == "question-extended" and \
                    (pi, box["y0"]) >= region["altEnd"]:
                last_reason = "extended-figure-after-alternatives-next-base"
                continue
            crop, words, bbox, cut_words = crop_figure(pdf, pages, pi, box, top, bot)
            joined = " ".join(words)
            if LEAK_RE.search(joined):
                last_reason = "crop-contains-answer-leak-wording"
                continue
            if bbox[3] - bbox[1] < 82 and bbox[2] - bbox[0] > 430 and \
                    re.search(r"quest[aã]o\s*\d|leia (o texto|a imagem|a tirinha|a charge)",
                              joined, re.I):
                last_reason = "crop-is-banner-or-stem-strip"
                continue
            if bbox[3] - bbox[1] < 55 and bbox[2] - bbox[0] > 240 and \
                    len(words) >= 4 and not any(ch.isdigit() for ch in joined):
                last_reason = "crop-is-table-header-fragment"
                continue
            alt_markers = {w.strip("()").lower() for w in words
                           if re.fullmatch(r"\([a-eA-E]\)", w)}
            if len(alt_markers) >= 3:
                last_reason = "crop-contains-alternatives"
                continue
            if cut_words >= 24:
                # Only egregious slicing; small counts are neighbouring
                # stem words touching the padded edge (QA-verified).
                last_reason = f"crop-truncated cut-words={cut_words}"
                continue
            if len(words) >= 40:
                in_prompt = sum(1 for w in words
                                if norm(w) in prompt_words) / len(words)
                if in_prompt >= 0.92:
                    last_reason = "crop-is-texto-base-box-not-figure"
                    continue
            if zone_name == "question-extended" and any(
                    re.fullmatch(r"\(?[a-eA-E]\)", w) for w in words):
                last_reason = "extended-crop-contains-alternative-marker"
                continue
            if crop.width < 90 or crop.height < 55:
                last_reason = f"crop-too-small {crop.width}x{crop.height}"
                continue
            return {"crop": crop, "page": pi + 1, "zone": zone_name,
                    "bboxPt": bbox, "overlap": round(overlap, 2),
                    "wordsInCrop": words[:40]}
    raise RuntimeError(last_reason)


# Visual QA rejects (contact sheets inspected 2026-12-24): the
# extractor's best cluster for these is not the question's figure.
QA_REJECT = {
    "official:etec-2015-2015/2-q28-1k04nzu":
        "qa-rejected crop is the 'Lembre' formula box, not the aqueduto figure",
    "official:etec-2015-2015/2-q49-1sh7egj":
        "qa-rejected crop is the FAT logo page, question has no figure",
    # Contact-sheet QA 2026-12-24 (all-banca + ENEM API run):
    "expanded:upe-2021-ssa2-dia2-q012":
        "qa-rejected crop is a truncated constants box, not a figure",
    "expanded:unicamp-2013-f12013qz-q018":
        "qa-rejected crop is the UNICAMP 2013 logo, not the figure",
    "expanded:unicamp-2013-f12013ry-q018":
        "qa-rejected crop is the UNICAMP 2013 logo, not the figure",
    "expanded:unicamp-2013-f12013sx-q018":
        "qa-rejected crop is the UNICAMP 2013 logo, not the figure",
    "official:etec-2013-2013/1-q31-2dtlaf":
        "qa-rejected globe crop truncated (label cut)",
    "expanded:upe-2018-ssa2-dia1-q026":
        "qa-rejected p-V diagram cut at top/right (values missing)",
    "expanded:upe-2016-ssa3-dia2-q022":
        "qa-rejected graph x-axis labels cut off",
    "expanded:cotil-2017-q045":
        "qa-rejected graph y-axis labels cut off",
    "expanded:obmep-2008-1fase-n1-q008b":
        "qa-rejected crop is the BRASIL/Governo Federal logo",
    "official:etec-2017-2017/2-q33-107ulpf":
        "qa-rejected crop contains alternative (E) text",
    "official:etec-2014-2014/2-q22-1p6bgvk":
        "qa-rejected crop is the 'Adote sen/cos' box, not a figure",
    "expanded:cotuca-2010-q021":
        "qa-rejected crop contains alternatives b/c/d",
    "official:etec-2014-2014/1-q35-ri5oge":
        "qa-rejected crop contains the next question (Questao 36)",
    "expanded:upe-2016-ssa2-dia1-q018":
        "qa-rejected crop is the 'Adote sqrt(5)' box, not a figure",
    "expanded:cotil-2016-q042":
        "qa-rejected graph axis labels cut off",
}


def quarantine_rows():
    """Figure-missing quarantined rows (docs/FIGURE-QUARANTINE.md).

    They are out of the seed, so the doc table (externalId, banca,
    year, subject, sourceUrl, prompt excerpt) is the pool record;
    the excerpt is enough for the prompt-overlap verification.
    Merged/missing-context rows are not figure rescues and stay out.
    """
    doc = (ROOT / "docs/FIGURE-QUARANTINE.md").read_text()
    rows = []
    for m in re.finditer(
            r"^\| `([^`]+)` \| ([^|]+) \| (\d+) \| ([^|]+) \| "
            r"figure-reference-missing \| (\S+) \| ([^|]+) \|", doc, re.M):
        row = [None] * 17
        row[P_ID] = m.group(1)
        row[P_BANCA] = m.group(2).strip()
        row[P_YEAR] = int(m.group(3))
        row[P_SUBJECT] = m.group(4).strip()
        row[P_SOURCE_URL] = m.group(5)
        row[P_PROMPT] = m.group(6).strip()
        rows.append(row)
    return rows


def load_existing_figures():
    """Merge base: staging manifest, else the repo manifest."""
    for path in (STAGING / "manifest.json",
                 ROOT / "tools/figure-rescue-manifest.json"):
        if path.exists():
            data = json.loads(path.read_text())
            figures = {}
            for fig in data.get("figures", []):
                fig = dict(fig)
                fig["file"] = f"{fig['sha256']}.webp"  # repo ROOT layout
                # Older manifests carried /main/figures/ URLs (404);
                # hosting is the repo root, normalize on merge.
                fig["hostedUrl"] = HOST_TEMPLATE.format(sha256=fig["sha256"])
                fig["mirrorUrl"] = MIRROR_TEMPLATE.format(sha256=fig["sha256"])
                for q in fig.get("questions", []):
                    q["markdown"] = q["markdown"].replace(
                        "/main/figures/", "/main/")
                figures[fig["sha256"]] = fig
            return figures
    return {}


def load_ids_file(path):
    """Exact external IDs from a JSON list or audit objects.

    The 2026-12-25 full-seed semantic audit classifies rows that a
    keyword detector cannot safely decide (transcribed data versus a
    truly missing visual). Extraction must follow that reviewed list,
    not rediscover a different pool with regexes.
    """
    if not path:
        return None
    data = json.loads(Path(path).read_text())
    if isinstance(data, dict):
        data = data.get("ids") or data.get("questions") or []
    ids = set()
    for item in data:
        if isinstance(item, str):
            ids.add(item)
        elif isinstance(item, dict):
            value = item.get("id") or item.get("externalId")
            if value:
                ids.add(value)
    return ids


def cmd_extract(args):
    rows = decode_seed()
    exact_ids = load_ids_file(args.ids_file)
    bancas = None if args.all or exact_ids is not None else [
        b.strip() for b in args.bancas.split(",")]
    # --all: every strong figure-reference seed row without an image,
    # any banca (Gabriel: extract rather than quarantine). The
    # priority-banca mode keeps the old broad pool for ETEC/COTUCA/
    # COTIL/CEFET-MG. Already-imaged rows are never re-extracted.
    # --ids-file: only the semantically audited missing/uncertain IDs.
    pool = [r for r in rows
            if (bancas is None or r[P_BANCA] in bancas)
            and (exact_ids is None or r[P_ID] in exact_ids)
            and (exact_ids is not None
                 or is_candidate(r[P_PROMPT], broad=bancas is not None))
            and not IMAGE_MARKUP.search(r[P_PROMPT])]
    if args.include_quarantine:
        seed_ids = {r[P_ID] for r in rows}
        pool += [r for r in quarantine_rows()
                 if r[P_ID] not in seed_ids
                 and (exact_ids is None or r[P_ID] in exact_ids)
                 and (bancas is None or r[P_BANCA] in bancas)]
    figures = load_existing_figures() if args.merge else {}
    done_ids = {q["externalId"] for f in figures.values()
                for q in f.get("questions", [])}
    pool = [r for r in pool if r[P_ID] not in done_ids]
    pool.sort(key=lambda r: (str(r[P_BANCA]), r[P_YEAR] or 0, r[P_ID]))
    if args.limit:
        pool = pool[:args.limit]
    print(f"extraction pool={len(pool)} bancas={bancas or 'ALL'} "
          f"merge-existing={len(done_ids)}", flush=True)

    fig_dir = STAGING / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)
    pdf_cache, page_cache, header_cache = {}, {}, {}
    failures = []
    for row in pool:
        url = row[P_SOURCE_URL]
        try:
            if row[P_ID] in QA_REJECT:
                raise RuntimeError(QA_REJECT[row[P_ID]])
            if not url:
                raise RuntimeError("no-sourceUrl")
            if url not in pdf_cache:
                try:
                    pdf_cache[url] = download_pdf(url)
                except Exception as e:  # noqa: BLE001 - recorded per candidate
                    pdf_cache[url] = e
            if isinstance(pdf_cache[url], Exception):
                raise pdf_cache[url]
            pdf, pdf_sha = pdf_cache[url]
            if url not in page_cache:
                page_cache[url] = parse_bbox(pdf)
                header_cache[url] = find_headers(page_cache[url])
            got = extract_one(row, pdf, pdf_sha, page_cache[url], header_cache[url])
        except Exception as e:  # noqa: BLE001
            failures.append({"externalId": row[P_ID], "banca": row[P_BANCA],
                             "year": row[P_YEAR], "sourceUrl": url,
                             "reason": str(e)})
            print(f"FAIL {row[P_ID]}: {e}", flush=True)
            continue
        crop = got.pop("crop")
        tmp = CACHE / "crop.webp"
        crop.save(tmp, "WEBP", quality=82, method=6)
        data = tmp.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        dest = fig_dir / f"{sha}.webp"
        if not dest.exists():
            dest.write_bytes(data)
        entry = figures.setdefault(sha, {
            "sha256": sha, "file": f"{sha}.webp",
            "width": crop.width, "height": crop.height, "bytes": len(data),
            "hostedUrlTemplate": HOST_TEMPLATE,
            "hostedUrl": HOST_TEMPLATE.format(sha256=sha),
            "mirrorUrl": MIRROR_TEMPLATE.format(sha256=sha),
            "questions": []})
        entry["questions"].append({
            "externalId": row[P_ID], "banca": row[P_BANCA], "year": row[P_YEAR],
            "subject": row[P_SUBJECT], "questionNumber": question_number(row[P_ID]),
            "figureKind": figure_kind(row[P_PROMPT]),
            "sourcePdfUrl": url, "sourcePdfSha256": pdf_sha,
            "sourcePdfPage": got["page"], "zone": got["zone"],
            "bboxPt": got["bboxPt"], "promptOverlap": got["overlap"],
            "markdown": f"![figura|{crop.width}x{crop.height}]"
                        f"({HOST_TEMPLATE.format(sha256=sha)})"})
        print(f"OK   {row[P_ID]} p.{got['page']} {crop.width}x{crop.height} "
              f"{len(data)//1024}KB zone={got['zone']}", flush=True)

    manifest = {
        "schema": 1,
        "status": "prepared-locally-not-published",
        "hostedUrlTemplate": HOST_TEMPLATE,
        "mirrorUrlTemplate": MIRROR_TEMPLATE,
        "repoPath": "<sha256>.webp at ImGxbs/goStudy ROOT (main)",
        "note": "Gabriel: host crops at the GitHub repo ROOT; the app "
                "downloads on demand, never preinstalled. File names "
                "are content-addressed (sha256 of the WebP bytes), "
                "immutable, cache-forever. jsDelivr mirror serves the "
                "same public repo if raw.githubusercontent is slow/"
                "rate-limited. Root layout verified live 2026-12-24 "
                "(figures/ path 404s).",
        "figureCount": len(figures),
        "questionCount": sum(len(f["questions"]) for f in figures.values()),
        "totalBytes": sum(f["bytes"] for f in figures.values()),
        "figures": sorted(figures.values(), key=lambda f: f["sha256"]),
    }
    (STAGING / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1))
    (STAGING / "failures.json").write_text(
        json.dumps({"failureCount": len(failures), "failures": failures},
                   ensure_ascii=False, indent=1))
    print(f"figures={manifest['figureCount']} questions={manifest['questionCount']} "
          f"bytes={manifest['totalBytes']} failures={len(failures)}")
    return manifest


def cmd_enem_api(args):
    """ENEM figures from api.enem.dev when INEP PDFs are unreachable.

    download.inep.gov.br closes the connection from this network
    (curl 52, every ENEM/ENCCEJA PDF), so the official-PDF crop path
    cannot run for ENEM. The ENEM API serves the same exam's figure
    files per question; a file is attached only when the API
    question text overlaps the seed/quarantine prompt (same question,
    verified) and the file is a renderable https raster. Alternative
    files are never attached to the prompt. Crops are re-hosted as
    content-addressed WebP at the repo root like PDF crops.
    """
    import io
    import urllib.request
    rows = decode_seed()
    exact_ids = load_ids_file(args.ids_file)
    pool = [r for r in rows if r[P_BANCA] == "ENEM"
            and (exact_ids is None or r[P_ID] in exact_ids)
            and (exact_ids is not None or is_candidate(r[P_PROMPT]))
            and not IMAGE_MARKUP.search(r[P_PROMPT])]
    seed_ids = {r[P_ID] for r in rows}
    if exact_ids is None:
        pool += [r for r in quarantine_rows()
                 if r[P_BANCA] == "ENEM" and r[P_ID] not in seed_ids]
    figures = load_existing_figures()
    done_ids = {q["externalId"] for f in figures.values()
                for q in f.get("questions", [])}
    pool = [r for r in pool if r[P_ID] not in done_ids]
    print(f"enem-api pool={len(pool)} merge-existing={len(done_ids)}", flush=True)
    fig_dir = STAGING / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)
    by_year = {}
    failures = []
    for row in pool:
        year, qnum = row[P_YEAR], question_number(row[P_ID])
        try:
            if not year or qnum is None:
                raise RuntimeError("enem-year-or-question-number-missing")
            if year not in by_year:
                # API caps limit at 50; page through the whole exam.
                items = {}
                for offset in (0, 50, 100, 150):
                    url = (f"https://api.enem.dev/v1/exams/{year}/questions"
                           f"?limit=50&offset={offset}")
                    req = urllib.request.Request(
                        url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=60) as resp:
                        body = json.loads(resp.read().decode("utf8"))
                    for q in body.get("questions", []):
                        # Language variants share indexes 1-5; the
                        # language-neutral copy wins.
                        if q.get("index") not in items or not q.get("language"):
                            items[q.get("index")] = q
                by_year[year] = items
            item = by_year[year].get(qnum)
            if not item:
                raise RuntimeError(f"enem-api-no-question-{year}-q{qnum}")
            api_text = " ".join(filter(None, [
                item.get("context"), item.get("alternativesIntroduction")]))
            overlap = prompt_overlap(row[P_PROMPT], api_text)
            if overlap < 0.35:
                raise RuntimeError(f"enem-api-prompt-mismatch overlap={overlap:.2f}")
            files = [f for f in (item.get("files") or [])
                     if isinstance(f, str)
                     and re.match(r"https://", f)
                     and re.search(r"\.(png|jpe?g|gif|webp|bmp)(\?|$)", f, re.I)
                     and "broken-image" not in f]
            # Figures embedded as markdown in the API context count too.
            for m in re.finditer(r"!\[[^\]]*\]\((https://[^)\s]+)\)",
                                 item.get("context") or ""):
                if m.group(1) not in files and \
                        re.search(r"\.(png|jpe?g|gif|webp|bmp)(\?|$)", m.group(1), re.I):
                    files.append(m.group(1))
            if not files:
                alt_files = [a.get("file") for a in item.get("alternatives", [])
                             if a.get("file")]
                raise RuntimeError(
                    "enem-api-no-prompt-figure"
                    + ("-alternatives-only" if alt_files else ""))
            for file_url in files:
                req = urllib.request.Request(
                    file_url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=60) as resp:
                    raw = resp.read()
                img = Image.open(io.BytesIO(raw)).convert("RGB")
                if img.width > 1200:
                    img = img.resize(
                        (1200, round(img.height * 1200 / img.width)),
                        Image.LANCZOS)
                tmp = CACHE / "crop.webp"
                img.save(tmp, "WEBP", quality=82, method=6)
                data = tmp.read_bytes()
                sha = hashlib.sha256(data).hexdigest()
                dest = fig_dir / f"{sha}.webp"
                if not dest.exists():
                    dest.write_bytes(data)
                entry = figures.setdefault(sha, {
                    "sha256": sha, "file": f"{sha}.webp",
                    "width": img.width, "height": img.height,
                    "bytes": len(data),
                    "hostedUrlTemplate": HOST_TEMPLATE,
                    "hostedUrl": HOST_TEMPLATE.format(sha256=sha),
                    "mirrorUrl": MIRROR_TEMPLATE.format(sha256=sha),
                    "questions": []})
                if any(q["externalId"] == row[P_ID]
                       for q in entry["questions"]):
                    continue
                entry["questions"].append({
                    "externalId": row[P_ID], "banca": "ENEM", "year": year,
                    "subject": row[P_SUBJECT], "questionNumber": qnum,
                    "figureKind": figure_kind(row[P_PROMPT]),
                    "sourcePdfUrl": row[P_SOURCE_URL],
                    "sourceImageUrl": file_url,
                    "sourcePdfSha256": None, "sourcePdfPage": None,
                    "zone": "enem-api-file", "bboxPt": None,
                    "promptOverlap": round(overlap, 2),
                    "markdown": f"![figura|{img.width}x{img.height}]"
                                f"({HOST_TEMPLATE.format(sha256=sha)})"})
            print(f"OK   {row[P_ID]} files={len(files)} overlap={overlap:.2f}",
                  flush=True)
        except Exception as e:  # noqa: BLE001
            failures.append({"externalId": row[P_ID], "banca": "ENEM",
                             "year": year, "sourceUrl": row[P_SOURCE_URL],
                             "reason": str(e)})
            print(f"FAIL {row[P_ID]}: {e}", flush=True)
    manifest = {
        "schema": 1,
        "status": "prepared-locally-not-published",
        "hostedUrlTemplate": HOST_TEMPLATE,
        "mirrorUrlTemplate": MIRROR_TEMPLATE,
        "repoPath": "<sha256>.webp at ImGxbs/goStudy ROOT (main)",
        "note": "Gabriel: host crops at the GitHub repo ROOT; the app "
                "downloads on demand, never preinstalled.",
        "figureCount": len(figures),
        "questionCount": sum(len(f["questions"]) for f in figures.values()),
        "totalBytes": sum(f["bytes"] for f in figures.values()),
        "figures": sorted(figures.values(), key=lambda f: f["sha256"]),
    }
    (STAGING / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1))
    (STAGING / "enem-api-failures.json").write_text(
        json.dumps({"failureCount": len(failures), "failures": failures},
                   ensure_ascii=False, indent=1))
    print(f"figures={manifest['figureCount']} questions={manifest['questionCount']} "
          f"bytes={manifest['totalBytes']} failures={len(failures)}")
    return manifest


def cmd_prune(_args):
    """Drop QA_REJECT questions from the staging manifest + orphan files."""
    manifest = json.loads((STAGING / "manifest.json").read_text())
    removed_q = removed_f = 0
    figures = []
    for fig in manifest["figures"]:
        keep = [q for q in fig["questions"]
                if q["externalId"] not in QA_REJECT]
        removed_q += len(fig["questions"]) - len(keep)
        if keep:
            fig["questions"] = keep
            figures.append(fig)
        else:
            removed_f += 1
            (STAGING / "figures" / f"{fig['sha256']}.webp").unlink(
                missing_ok=True)
    for fig in figures:
        fig["file"] = f"{fig['sha256']}.webp"
        fig["hostedUrl"] = HOST_TEMPLATE.format(sha256=fig["sha256"])
        fig["mirrorUrl"] = MIRROR_TEMPLATE.format(sha256=fig["sha256"])
        for q in fig["questions"]:
            q["markdown"] = q["markdown"].replace("/main/figures/", "/main/")
    manifest["figures"] = figures
    manifest["figureCount"] = len(figures)
    manifest["questionCount"] = sum(len(f["questions"]) for f in figures)
    manifest["totalBytes"] = sum(f["bytes"] for f in figures)
    (STAGING / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1))
    print(f"pruned questions={removed_q} figures={removed_f} "
          f"figures={manifest['figureCount']} "
          f"questions={manifest['questionCount']} "
          f"bytes={manifest['totalBytes']}")


def cmd_zip(_args):
    """Root-layout zip for binary upload: webp at zip root + manifest."""
    import zipfile
    manifest = json.loads((STAGING / "manifest.json").read_text())
    out = Path.home() / "workspace/gostudy-figures-root.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as bundle:
        for fig in manifest["figures"]:
            bundle.write(STAGING / "figures" / f"{fig['sha256']}.webp",
                         arcname=f"{fig['sha256']}.webp")
        bundle.writestr("figure-rescue-manifest.json",
                        json.dumps(manifest, ensure_ascii=False, indent=1))
    print(f"{out} figures={manifest['figureCount']} "
          f"questions={manifest['questionCount']} bytes={out.stat().st_size}")
    return out


def cmd_contact_sheet(_args):
    manifest = json.loads((STAGING / "manifest.json").read_text())
    items = []
    for fig in manifest["figures"]:
        for q in fig["questions"]:
            items.append((fig, q))
    cols, cell_w, cell_h, label_h = 4, 420, 340, 34
    sheets = []
    for s in range(0, len(items), cols * 5):
        chunk = items[s:s + cols * 5]
        sheet = Image.new("RGB", (cols * cell_w, 5 * (cell_h + label_h)), "white")
        draw = ImageDraw.Draw(sheet)
        for i, (fig, q) in enumerate(chunk):
            x, y = (i % cols) * cell_w, (i // cols) * (cell_h + label_h)
            img = Image.open(STAGING / "figures" / f"{fig['sha256']}.webp").convert("RGB")
            img.thumbnail((cell_w - 12, cell_h - 12))
            sheet.paste(img, (x + 6, y + label_h + 6))
            draw.rectangle([x, y, x + cell_w - 1, y + cell_h + label_h - 1],
                           outline=(180, 180, 180))
            draw.text((x + 8, y + 6),
                      f"{q['banca']} {q['year']} q{q['questionNumber']} "
                      f"{fig['width']}x{fig['height']} p.{q['sourcePdfPage']}",
                      fill=(0, 0, 0))
            draw.text((x + 8, y + 19), q["externalId"][:58], fill=(90, 90, 90))
        path = STAGING / f"contact-sheet-{s // (cols * 5) + 1}.png"
        sheet.save(path)
        sheets.append(str(path))
        print(path)
    return sheets


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("candidates")
    ex = sub.add_parser("extract")
    ex.add_argument("--bancas", default="ETEC,COTUCA,COTIL,CEFET-MG")
    ex.add_argument("--all", action="store_true",
                    help="every banca, strong figure-reference pool")
    ex.add_argument("--include-quarantine", action="store_true",
                    help="also extract figure-missing quarantined rows")
    ex.add_argument("--merge", action="store_true",
                    help="merge into the existing manifest, skip done ids")
    ex.add_argument("--limit", type=int, default=0)
    ex.add_argument("--ids-file",
                    help="JSON list/audit objects with exact external IDs")
    sub.add_parser("contact-sheet")
    sub.add_parser("zip")
    enem = sub.add_parser("enem-api")
    enem.add_argument("--ids-file",
                      help="JSON list/audit objects with exact external IDs")
    sub.add_parser("prune")
    args = ap.parse_args()
    {"candidates": cmd_candidates, "extract": cmd_extract,
     "contact-sheet": cmd_contact_sheet, "zip": cmd_zip,
     "enem-api": cmd_enem_api, "prune": cmd_prune}[args.cmd](args)
