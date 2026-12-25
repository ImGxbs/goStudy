#!/usr/bin/env python3
"""Apply the 2026-12-25 full-seed figure-dependency audit.

Gabriel asked for every question that truly needs an attached image
to be found by keywords + context (+ internet/source check when
needed), distinguishing transcribed data from a truly missing
visual. The semantic audit classified 3,130 candidate rows out of
the 17,041-row seed (attached / missing-required / uncertain /
visual-transcribed / visual-optional / no-visual); the remaining
13,911 rows matched no broad/hidden/residual visual pattern and a
300-row stratified residual sample was read to hunt systematic
misses. See docs/QUESTION-FIGURE-AUDIT-2026-12-25.md.

This tool is the deterministic apply step, run only after:
  1. tools/extract-question-figures.py extract --ids-file <pool>
     --merge   (official-PDF crops, exact recorded sourceUrl)
  2. tools/extract-question-figures.py enem-api --ids-file <pool>
     (ENEM fallback, prompt-overlap verified, prompt files only)
  3. visual QA of every new crop on contact sheets; rejected
     question ids are passed via --qa-reject-ids.

It then, in one change:
  - enriches rescued seed rows with the hosted crop markdown
    (root .webp URL; app falls back to figures/<sha>.webp.b64.txt),
  - quarantines every missing-required/uncertain row that could
    not be rescued OUT of the drawable seed (exact list + reasons
    in tools/figure-quarantine-2026-12-25.json) — unanswerable
    rows never inflate the count,
  - copies new WebP crops into figures/ and the merged manifest
    into tools/figure-rescue-manifest.json,
  - prepares the hosting bundle locally (root WebP zip +
    figures/<sha>.webp.b64.txt text copies) WITHOUT publishing:
    no push/upload without Gabriel's explicit permission,
  - updates seed counts in question-seed-logic.ts and the exact
    image-ref expectations in question-seed-logic.test.ts.

Usage:
  python3 tools/apply-figure-audit.py --pool /tmp/pool.json \
      [--classes /tmp/classes.json] [--qa-reject-ids id,id] \
      [--dry-run]
"""
import argparse
import base64
import collections
import gzip
import hashlib
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"
LOGIC = ROOT / "apps/mobile/src/practice/question-seed-logic.ts"
LOGIC_TEST = ROOT / "apps/mobile/src/practice/question-seed-logic.test.ts"
STAGING = Path.home() / "workspace/gostudy-figures"
P_ID, P_PROMPT, P_BANCA, P_SUBJECT, P_TIER = 1, 3, 9, 11, 13


def decode_seed():
    files = sorted(
        SEED_DIR.glob("chunk-*.ts"),
        key=lambda f: int(re.search(r"chunk-(\d+)", f.name).group(1)),
    )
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
        slice_rows = rows[i * per_chunk : (i + 1) * per_chunk]
        raw = "\n".join(json.dumps(r, ensure_ascii=False) for r in slice_rows) + "\n"
        b64 = base64.b64encode(gzip.compress(raw.encode("utf8"), 9)).decode()
        f.write_text(
            "// Generated seed data (base64 gzip, tuple rows). Do not edit; "
            "see docs/IMAGE-CACHE.md.\n"
            f'export const SEED_CHUNK_{i} =\n  "{b64}";\n'
        )
        print(f.name, len(slice_rows), "rows")


def load_failures():
    failures = {}
    for name in ("failures.json", "enem-api-failures.json"):
        path = STAGING / name
        if not path.exists():
            continue
        data = json.loads(path.read_text())
        for entry in data.get("failures", []):
            failures[entry["externalId"]] = entry.get("reason", "")
    return failures


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pool", required=True,
                    help="JSON list of missing/uncertain audit rows")
    ap.add_argument("--manifest",
                    default=str(STAGING / "manifest.json"))
    ap.add_argument("--qa-reject-ids", default="",
                    help="comma-separated question ids whose new crop "
                         "failed visual QA (quarantined, not enriched)")
    ap.add_argument("--qa-reject-figures", default="",
                    help="comma-separated figure sha256 values that "
                         "failed visual QA (e.g. ENEM alternative-"
                         "expression files); the question stays "
                         "rescued if another crop remains")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    pool = json.loads(Path(args.pool).read_text())
    pool_by_id = {row["id"]: row for row in pool}
    qa_reject = {i.strip() for i in args.qa_reject_ids.split(",") if i.strip()}
    qa_reject_figures = {i.strip()
                         for i in args.qa_reject_figures.split(",") if i.strip()}
    manifest = json.loads(Path(args.manifest).read_text())
    # Prune QA-rejected pairs/figures from the shipped manifest so
    # the hosting bundle never carries a rejected crop.
    pruned_figures = []
    for fig in manifest["figures"]:
        if fig["sha256"] in qa_reject_figures:
            continue
        fig = {**fig, "questions": [q for q in fig["questions"]
                                    if q["externalId"] not in qa_reject]}
        if fig["questions"]:
            pruned_figures.append(fig)
    manifest["figures"] = pruned_figures
    manifest["figureCount"] = len(pruned_figures)
    manifest["questionCount"] = sum(len(f["questions"])
                                    for f in pruned_figures)
    manifest["totalBytes"] = sum(f["bytes"] for f in pruned_figures)
    markdowns_by_id = {}
    figures_by_id = {}
    for fig in manifest["figures"]:
        for q in fig["questions"]:
            markdowns_by_id.setdefault(q["externalId"], [])
            if q["markdown"] not in markdowns_by_id[q["externalId"]]:
                markdowns_by_id[q["externalId"]].append(q["markdown"])
            figures_by_id.setdefault(q["externalId"], []).append(fig)

    files, rows = decode_seed()
    by_id = {r[P_ID]: r for r in rows}
    failures = load_failures()

    rescued, quarantined = [], []
    for external_id, audit in sorted(pool_by_id.items()):
        row = by_id.get(external_id)
        if row is None:
            quarantined.append({**audit, "extractionFailure": "not-in-seed"})
            continue
        markdowns = markdowns_by_id.get(external_id, [])
        if markdowns and external_id not in qa_reject:
            missing = [m for m in markdowns
                       if m.split("(")[-1].rstrip(")") not in row[P_PROMPT]]
            if missing:
                row[P_PROMPT] = (row[P_PROMPT].rstrip() + "\n\n"
                                 + "\n\n".join(missing))
            rescued.append(external_id)
        else:
            reason = ("qa-rejected-crop" if external_id in qa_reject
                      else failures.get(external_id, "no-crop-extracted"))
            quarantined.append({**audit, "extractionFailure": reason})

    quarantine_ids = {q["id"] for q in quarantined}
    kept = [r for r in rows if r[P_ID] not in quarantine_ids]
    official = sum(1 for r in kept if r[P_TIER] == 0)
    image_refs = []
    imaged_rows = 0
    for r in kept:
        urls = re.findall(r"!\[[^\]]*\]\(([^)\s]+)\)", r[P_PROMPT])
        if urls:
            imaged_rows += 1
            image_refs.extend(urls)

    print(f"seed {len(rows)} -> {len(kept)} "
          f"(official={official} unofficial={len(kept) - official})")
    print(f"pool={len(pool)} rescued={len(rescued)} "
          f"quarantined={len(quarantined)}")
    print("quarantine by class:",
          dict(collections.Counter(q["class"] for q in quarantined)))
    print("quarantine by banca:",
          dict(collections.Counter(str(q.get("banca"))
                                   for q in quarantined).most_common()))
    print("rescued by banca:",
          dict(collections.Counter(str(pool_by_id[i].get("banca"))
                                   for i in rescued).most_common()))
    print(f"imaged rows={imaged_rows} image refs={len(image_refs)} "
          f"unique={len(set(image_refs))}")
    if args.dry_run:
        return 0

    write_seed(files, kept)

    quarantine_path = ROOT / "tools/figure-quarantine-2026-12-25.json"
    quarantine_path.write_text(json.dumps({
        "audit": "2026-12-25 full-seed figure-dependency audit",
        "seedBefore": len(rows),
        "seedAfter": len(kept),
        "poolCount": len(pool),
        "rescuedCount": len(rescued),
        "rescuedIds": sorted(rescued),
        "quarantineCount": len(quarantined),
        "quarantine": [
            {
                "id": q["id"],
                "class": q["class"],
                "banca": q.get("banca"),
                "year": q.get("year"),
                "subject": q.get("subject"),
                "tier": q.get("tier"),
                "visualType": q.get("visual_type"),
                "reason": q.get("reason"),
                "sourceUrl": q.get("source"),
                "extractionFailure": q.get("extractionFailure"),
            }
            for q in quarantined
        ],
    }, ensure_ascii=False, indent=1))
    print("wrote", quarantine_path)

    # Local figure bundle: copy every manifest crop into figures/,
    # manifest into tools/, and prepare (never publish) the root
    # upload zip + base64 text copies the app falls back to.
    figures_dir = ROOT / "figures"
    figures_dir.mkdir(exist_ok=True)
    copied = 0
    for fig in manifest["figures"]:
        src = STAGING / "figures" / fig["file"]
        dst = figures_dir / fig["file"]
        if src.exists() and not dst.exists():
            shutil.copyfile(src, dst)
            copied += 1
        if dst.exists():
            digest = hashlib.sha256(dst.read_bytes()).hexdigest()
            if digest != fig["sha256"]:
                print("HASH MISMATCH", fig["file"], file=sys.stderr)
                return 1
    print(f"figures copied={copied} total in figures/="
          f"{len(list(figures_dir.glob('*.webp')))}")
    (ROOT / "tools/figure-rescue-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1))

    referenced = {Path(u).name for u in image_refs}
    zip_path = Path.home() / "workspace/gostudy-figures-2026-12-25-root.zip"
    b64_dir = Path.home() / "workspace/gostudy-figures-2026-12-25-b64"
    b64_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(referenced):
            src = figures_dir / name
            if src.exists():
                zf.write(src, name)
                (b64_dir / f"{name}.b64.txt").write_text(
                    base64.b64encode(src.read_bytes()).decode())
        zf.writestr("figure-rescue-manifest.json",
                    json.dumps(manifest, ensure_ascii=False, indent=1))
    print(f"hosting bundle prepared (not published): {zip_path} "
          f"({len(referenced)} referenced WebP) + {b64_dir}")

    logic = LOGIC.read_text()
    logic = re.sub(r"QUESTION_SEED_COUNT = [\d_]+",
                   f"QUESTION_SEED_COUNT = {len(kept):_}", logic)
    logic = re.sub(r"QUESTION_SEED_OFFICIAL_COUNT = [\d_]+",
                   f"QUESTION_SEED_OFFICIAL_COUNT = {official:_}", logic)
    logic = re.sub(r"QUESTION_SEED_UNOFFICIAL_COUNT = [\d_]+",
                   f"QUESTION_SEED_UNOFFICIAL_COUNT = {len(kept) - official:_}",
                   logic)
    LOGIC.write_text(logic)
    test = LOGIC_TEST.read_text()
    test = re.sub(r"expect\(imageRefs\)\.toHaveLength\(\d+\)",
                  f"expect(imageRefs).toHaveLength({len(image_refs)})", test)
    test = re.sub(
        r"expect\(new Set\(imageRefs\.map\(\(u\) => u\.url\)\)\.size\)\.toBe\(\d+\)",
        f"expect(new Set(imageRefs.map((u) => u.url)).size)"
        f".toBe({len(set(image_refs))})", test)
    test = re.sub(
        r'expect\(candidates\.filter\(\(c\) => c\.prompt\.includes\("!\["\)\)\)'
        r"\.toHaveLength\(\d+\)",
        f'expect(candidates.filter((c) => c.prompt.includes("![")))'
        f".toHaveLength({imaged_rows})", test)
    LOGIC_TEST.write_text(test)
    print("counts updated in question-seed-logic.ts + test")
    return 0


if __name__ == "__main__":
    sys.exit(main())
