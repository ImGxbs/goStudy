#!/usr/bin/env python3
"""Apply hosted figure crops to the embedded seed (Gabriel, 2026-12-24).

Rescue rather than quarantine: every question listed in the figure
manifest gets its hosted crop markdown appended to the prompt
(download on demand from the goStudy repo ROOT, never preinstalled).
Rows already in the seed are enriched in place. Quarantined expanded
rows (out of the seed) are reinstated from their source dataset row
(bsvaz/banco-de-questoes, fetched by id) only when the row still
passes the official-gabarito/confidence/alternatives gates; anything
else is reported, never guessed. Seed counts in
question-seed-logic.ts are updated to the exact new totals.

Usage:
  python3 tools/apply-figure-rescue.py [--manifest PATH] [--dry-run]
"""
import argparse
import base64
import gzip
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"
LOGIC = ROOT / "apps/mobile/src/practice/question-seed-logic.ts"
P_ID, P_PROMPT = 1, 3


def decode_seed():
    files = sorted(SEED_DIR.glob("chunk-*.ts"),
                   key=lambda f: int(re.search(r"chunk-(\d+)", f.name).group(1)))
    rows = []
    for f in files:
        b64 = re.search(r'"([A-Za-z0-9+/=]+)"', f.read_text()).group(1)
        raw = gzip.decompress(base64.b64decode(b64)).decode("utf8")
        decoder = json.JSONDecoder(strict=False)
        pos = 0
        while pos < len(raw):
            while pos < len(raw) and raw[pos] in " \t\r\n":
                pos += 1
            if pos >= len(raw):
                break
            row, pos = decoder.raw_decode(raw, pos)
            rows.append(row)
    return files, rows


def write_seed(files, rows):
    per_chunk = -(-len(rows) // len(files))
    for i, f in enumerate(files):
        slice_rows = rows[i * per_chunk:(i + 1) * per_chunk]
        raw = "\n".join(json.dumps(r, ensure_ascii=False) for r in slice_rows) + "\n"
        b64 = base64.b64encode(gzip.compress(raw.encode("utf8"), 9)).decode()
        f.write_text(
            "// Generated seed data (base64 gzip, tuple rows). Do not edit; "
            "see docs/IMAGE-CACHE.md.\n"
            f'export const SEED_CHUNK_{i} =\n  "{b64}";\n')
        print(f.name, len(slice_rows), "rows")


def fetch_expanded_rows(ids):
    """Dataset rows by id (without the expanded: prefix), batched."""
    wanted = [i.removeprefix("expanded:") for i in ids
              if i.startswith("expanded:")]
    found = {}
    for start in range(0, len(wanted), 20):
        batch = wanted[start:start + 20]
        # datasets-server rejects IN lists; OR chain (verified in
        # expanded-bank.ts buildExpandedBankWhere).
        where = "(" + " OR ".join('"id" = ' + "'" + i + "'" for i in batch) + ")"
        params = urllib.parse.urlencode({
            "dataset": "bsvaz/banco-de-questoes", "config": "texto",
            "split": "train", "where": where, "offset": 0, "length": 100})
        url = f"https://datasets-server.huggingface.co/filter?{params}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = json.loads(resp.read().decode("utf8"))
        if "rows" not in body:
            raise RuntimeError(f"dataset filter failed: {str(body)[:200]}")
        for entry in body["rows"]:
            row = entry.get("row") or {}
            if row.get("id"):
                found[f"expanded:{row['id']}"] = row
    return found


MARKER_STRATEGIES = [
    re.compile(r"(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.|[ \t]-[ \t])[ \t]*"),
    re.compile(r"\[([a-eA-E])\][ \t]*"),
    re.compile(r"\(([a-eA-E])\)[ \t]+"),
    re.compile(r"[ \t]([a-eA-E])\)[ \t]+"),
    re.compile(r"(?:^|\n)[ \t]*([A-E])[ \t]+(?=[A-ZÀ-Þ0-9\"“'(])"),
]


def parse_alternatives(texto, expected):
    """Mirror of parseEmbeddedAlternatives (last viable 'a' wins)."""
    text = texto.replace("\r\n", "\n").strip()
    for pattern in MARKER_STRATEGIES:
        markers = [(m.group(1).lower(), m.start(), m.end())
                   for m in pattern.finditer(text)]
        starts = [i for i, m in enumerate(markers) if m[0] == expected[0]]
        for s in reversed(starts):
            chosen = [markers[s]]
            cursor = markers[s][2]
            complete = True
            for letter in expected[1:]:
                nxt = next((m for m in markers
                            if m[0] == letter and m[1] >= cursor), None)
                if nxt is None:
                    complete = False
                    break
                chosen.append(nxt)
                cursor = nxt[2]
            if not complete:
                continue
            statement = text[:chosen[0][1]].strip()
            statement = re.sub(
                r"^\s*(?:quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\s*[-–—:.]?\s+|"
                r"0*\d{1,3}\s*[-–.)]\s+)", "", statement, flags=re.I).strip()
            if len(statement) < 20:
                continue
            if re.search(r"\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b",
                         statement, re.I):
                continue  # merged neighbour header
            options = []
            valid = True
            for i, marker in enumerate(chosen):
                end = chosen[i + 1][1] if i + 1 < len(chosen) else len(text)
                option = text[marker[2]:end].strip()
                if not (1 <= len(option) <= 2000):
                    valid = False
                    break
                options.append(option)
            if valid and len(set(o.lower() for o in options)) == len(options):
                return statement, options
    return None


BANCA_NOME = {
    "enem_inep": "ENEM", "encceja": "ENCCEJA", "fuvest": "FUVEST",
    "unicamp": "UNICAMP", "upe": "UPE", "cotuca": "COTUCA",
    "cotil": "COTIL", "cefetmg": "CEFET-MG", "etec": "ETEC",
    "obmep": "OBMEP", "obf": "OBF", "ime": "IME", "ita": "ITA",
    "afa": "AFA", "epcar": "EPCAR", "espcex": "EsPCEx",
    "pas_unb": "PAS UnB", "unb": "UnB", "cp2": "Colégio Pedro II",
    "ifes": "IFES", "efomm": "EFOMM",
}
DIFFICULTY = {"ingresso_tecnico": 0, "encceja": 0, "ime_ita": 2,
              "olimpiada": 2}


def expanded_row_to_tuple(external_id, row, markdowns, banca_nome_hint, subject_hint=None):
    """Gate + map a dataset row to a seed tuple, or raise with reason."""
    if row.get("tem_gabarito") is not True:
        raise RuntimeError("no-gabarito")
    if str(row.get("gabarito_situacao", "")).lower() != "oficial":
        raise RuntimeError("gabarito-not-official")
    if (row.get("confianca_texto") or 0) < 80:
        raise RuntimeError("low-confidence")
    if row.get("duplicata_de"):
        raise RuntimeError("duplicate")
    formato = str(row.get("formato", "")).lower()
    texto = str(row.get("texto") or "")
    if re.search(r"https?://", texto):
        raise RuntimeError("link-in-texto")
    gabarito = str(row.get("gabarito") or "").lower()
    banca = str(row.get("banca") or "").lower()
    banca_nome = banca_nome_hint or BANCA_NOME.get(banca) or banca.upper()
    materias = row.get("materias") or []
    subject = (str(materias[0]).lower().replace(" ", "_")
               if materias else (subject_hint or "geral"))
    difficulty = DIFFICULTY.get(str(row.get("nivel") or "").lower(), 1)
    if formato == "certo_errado":
        if gabarito not in ("c", "e"):
            raise RuntimeError("gabarito-letter")
        statement = re.sub(r"(?i)(\(\s*\)\s*)?certo\b.{0,40}\berrado\s*$",
                           "", texto.strip()).strip()
        if len(statement) < 60:
            raise RuntimeError("statement-too-short")
        type_, payload = 1, gabarito == "c"
        if difficulty == 2:
            difficulty = 1
    elif formato == "multipla_escolha":
        expected = [str(a).strip().lower()
                    for a in (row.get("alternativas") or [])] or \
            ["a", "b", "c", "d", "e"]
        if gabarito not in expected:
            raise RuntimeError("gabarito-letter")
        parsed = parse_alternatives(texto, expected)
        if not parsed:
            raise RuntimeError("alternatives-parse")
        statement, options = parsed
        type_ = 0
        payload = [*options, expected.index(gabarito)]
    else:
        raise RuntimeError(f"format-{formato}")
    prompt = statement.rstrip() + "\n\n" + "\n\n".join(markdowns)
    return [
        0, external_id, type_, prompt, difficulty, payload,
        f"{banca_nome} {row.get('ano')}", 2,
        row.get("pdf_url"), banca_nome, row.get("ano"), subject,
        row.get("area"), 0, banca_nome, None,
        "Figura da prova oficial hospedada externamente; "
        "download sob demanda no app.",
    ]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--manifest",
                    default=str(Path.home() / "workspace/gostudy-figures/manifest.json"))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    manifest = json.loads(Path(args.manifest).read_text())
    markdowns_by_id = {}
    banca_by_id = {}
    subject_by_id = {}
    for fig in manifest["figures"]:
        for q in fig["questions"]:
            markdowns_by_id.setdefault(q["externalId"], [])
            if q["markdown"] not in markdowns_by_id[q["externalId"]]:
                markdowns_by_id[q["externalId"]].append(q["markdown"])
            banca_by_id[q["externalId"]] = q.get("banca")
            subject_by_id[q["externalId"]] = q.get("subject")

    files, rows = decode_seed()
    by_id = {r[P_ID]: r for r in rows}
    # Visual-QA rejected crops already in the seed (contact sheets
    # 2026-12-24): strip their hosted markdown, keep the row.
    qa_strip = {"official:etec-2014-2014/1-q35-ri5oge"}
    stripped = 0
    for external_id in qa_strip:
        row = by_id.get(external_id)
        if row and "raw.githubusercontent.com/ImGxbs/goStudy" in row[P_PROMPT]:
            row[P_PROMPT] = re.sub(
                r"\n*!\[[^\]]*\]\(https://raw\.githubusercontent\.com/"
                r"ImGxbs/goStudy/main/[^)]+\)", "", row[P_PROMPT]).rstrip()
            stripped += 1
    for row in rows:
        if row[11] == "geral" and subject_by_id.get(row[P_ID]):
            row[11] = subject_by_id[row[P_ID]]
    enriched, already, absent = 0, 0, []
    for external_id, markdowns in sorted(markdowns_by_id.items()):
        row = by_id.get(external_id)
        if row is None:
            absent.append(external_id)
            continue
        missing = [m for m in markdowns
                   if m.split("(")[-1].rstrip(")") not in row[P_PROMPT]]
        if not missing:
            already += 1
            continue
        row[P_PROMPT] = row[P_PROMPT].rstrip() + "\n\n" + "\n\n".join(missing)
        enriched += 1

    reinstated, failed = 0, []
    if absent:
        try:
            dataset_rows = fetch_expanded_rows(absent)
        except Exception as e:  # noqa: BLE001
            dataset_rows = {}
            failed.append({"externalId": "*", "reason": f"dataset-fetch: {e}"})
        for external_id in absent:
            row = dataset_rows.get(external_id)
            if row is None:
                failed.append({"externalId": external_id,
                               "reason": "not-in-expanded-dataset"})
                continue
            try:
                rows.append(expanded_row_to_tuple(
                    external_id, row, markdowns_by_id[external_id],
                    banca_by_id.get(external_id),
                    subject_by_id.get(external_id)))
                reinstated += 1
            except Exception as e:  # noqa: BLE001
                failed.append({"externalId": external_id, "reason": str(e)})

    official = sum(1 for r in rows if r[13] == 0)
    print(f"seed={len(rows)} official={official} "
          f"unofficial={len(rows) - official} enriched={enriched} "
          f"already-imaged={already} reinstated={reinstated} "
          f"absent-failed={len(failed)} qa-stripped={stripped}")
    for failure in failed:
        print("FAIL", failure["externalId"], failure["reason"])
    if args.dry_run:
        return 0
    write_seed(files, rows)
    logic = LOGIC.read_text()
    logic = re.sub(r"QUESTION_SEED_COUNT = [\d_]+",
                   f"QUESTION_SEED_COUNT = {len(rows):_}", logic)
    logic = re.sub(r"QUESTION_SEED_OFFICIAL_COUNT = [\d_]+",
                   f"QUESTION_SEED_OFFICIAL_COUNT = {official:_}", logic)
    logic = re.sub(r"QUESTION_SEED_UNOFFICIAL_COUNT = [\d_]+",
                   f"QUESTION_SEED_UNOFFICIAL_COUNT = {len(rows) - official:_}",
                   logic)
    LOGIC.write_text(logic)
    print("counts updated in question-seed-logic.ts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
