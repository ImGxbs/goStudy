#!/usr/bin/env python3
"""Apply assembled COTIL rows: replace partial COTIL seed rows.

Removes every old COTIL row (110 partial) from chunks 0-14
and appends the 384 complete slots as chunk 15 (loaders/tests/counts updated
alongside). Dry-run by default; --write persists. Seed lines are
split on "\\n" only (prompts may contain U+2028).
"""
import base64
import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "apps/mobile/src/practice/question-seed"
rows = json.load(open("/tmp/cotil-work/cotil-rows.json"))
assert len(rows) == 384, len(rows)
chunks = []
for i in range(15):
    s = (SEED / f"chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    chunks.append(
        [
            json.loads(x)
            for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
            if x
        ]
    )
old = sum(1 for c in chunks for r in c if r[9] == "COTIL")
chunks = [[r for r in c if r[9] != "COTIL"] for c in chunks]
chunks += [rows]
total = sum(len(c) for c in chunks)
print("old COTIL", old, "new", len(rows), "total", total, "chunks", [len(c) for c in chunks])
if "--write" not in sys.argv:
    print("dry-run")
    raise SystemExit
for i, c in enumerate(chunks):
    text = "\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in c)
    b64 = base64.b64encode(gzip.compress(text.encode(), compresslevel=9)).decode()
    (SEED / f"chunk-{i}.ts").write_text(
        "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
        + f'export const SEED_CHUNK_{i} =\n  "{b64}";\n'
    )
print("written")
