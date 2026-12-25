#!/usr/bin/env python3
"""Apply Gabriel-approved subject package (2026-12-25).

Maps in tools/subject-fix-2026-12-25/ (OAB, interdisciplinary,
ETEC/Ciencias, remaining boards): deterministic allowed sets,
principal+secondary, abstention quarantine, FUVEST simulado out,
OAB outside the 4 catalog subjects quarantined (grouped subjects
later), ETEC uncertain quarantined with BNCC area recorded.
Secondary subject rides as optional tuple field 18.
"""
import base64, collections, gzip, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED = ROOT / "apps/mobile/src/practice/question-seed"
MAPS = ROOT / "tools/subject-fix-2026-12-25"
KNOWN = {"matematica","matematica-ef","raciocinio-logico","fisica","quimica",
 "biologia","ciencias","ciencias-ef","portugues","portugues-ef","literatura",
 "historia","historia-ef","geografia","geografia-ef","filosofia","sociologia",
 "ingles","ingles-ef","espanhol","frances","artes","informatica",
 "administracao","economia","contabilidade","direito-constitucional",
 "direito-administrativo","direito-penal","direito-civil"}
NOTE = "Auditoria de matérias 2026-12-25"

def load_map(name):
    j = json.loads((MAPS / name).read_text())
    return j.get("mapping") or j.get("rows")

merged = {}
# Priority: remaining < OAB < ETEC/Ciencias < interdisciplinary
# (board-specific allowed sets win the Ciencias overlap).
for name in ["remaining.json", "oab.json", "etec-ciencias.json",
             "interdisciplinary.json"]:
    for qid, v in load_map(name).items():
        merged[qid] = {**v, "map": name}

chunks = []
for i in range(9):
    text = (SEED / f"chunk-{i}.ts").read_text()
    b64 = re.search(r'"([A-Za-z0-9+/=]+)"', text, re.S).group(1)
    chunks.append([json.loads(x) for x in
                   gzip.decompress(base64.b64decode(b64)).decode().strip().split("\n")])
rows = [r for c in chunks for r in c]
before = collections.Counter(r[11] for r in rows)
actions = collections.Counter()
quarantine = []
kept_chunks = []
for chunk in chunks:
    kept = []
    for r in chunk:
        v = merged.get(r[1])
        if not v:
            kept.append(r); continue
        actions[v["action"]] += 1
        if v["action"] == "quarantine":
            quarantine.append({"externalId": r[1], "banca": r[9],
                "was": r[11], "primary": v.get("primary"),
                "secondary": v.get("secondary"), "area": v.get("area"),
                "discipline": v.get("discipline"),
                "confidence": v.get("confidence"), "source": v.get("source"),
                "map": v["map"]})
            continue
        primary = v.get("primary") or r[11]
        assert primary in KNOWN, (r[1], primary)
        if primary != r[11]:
            if r[15] == r[11]:
                r[15] = primary
            r[11] = primary
        secondary = v.get("secondary")
        r = (r + [None])[:18]
        r[17] = secondary if secondary in KNOWN and secondary != primary else None
        if v.get("area"):
            r[12] = v["area"]
        note = f"{NOTE}: principal {primary}" + (
            f", secundária {secondary}" if secondary else "")
        r[16] = note if not r[16] or NOTE in str(r[16]) else f"{r[16]} · {note}"
        kept.append(r)
    kept_chunks.append(kept)

kept_rows = [r for c in kept_chunks for r in c]
after = collections.Counter(r[11] for r in kept_rows)
official = sum(1 for r in kept_rows if r[13] == 0)
print(f"before {len(rows)} after {len(kept_rows)} actions {dict(actions)}")
print(f"official {official} unofficial {len(kept_rows)-official}")
print("subject before -> after")
for s in sorted(set(before) | set(after)):
    print(f"  {s}: {before.get(s,0)} -> {after.get(s,0)}")
for i, kept in enumerate(kept_chunks):
    raw = "\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":"))
                    for r in kept)
    b64 = base64.b64encode(gzip.compress(raw.encode(), mtime=0)).decode()
    (SEED / f"chunk-{i}.ts").write_text(
        "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
        f'export const SEED_CHUNK_{i} =\n  "{b64}";\n')
(ROOT / "tools/subject-quarantine-2026-12-25.json").write_text(
    json.dumps(quarantine, ensure_ascii=False, indent=1))
print(f"quarantine list: {len(quarantine)}")
