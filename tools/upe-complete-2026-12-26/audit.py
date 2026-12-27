#!/usr/bin/env python3
"""Audit assembled UPE rows before applying to the seed."""
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
rows = json.load(open("/tmp/upe-work/upe-rows.json"))
manifest = json.load(open(Path(__file__).parent / "manifest.json"))
problems = []
slots = Counter()
for r in rows:
    m = re.match(
        r"official:upe-(\d{4})-ssa(\d)-dia(\d)(?:-(ingles|espanhol))?-q(\d{3})-[0-9a-f]{8}$",
        r[1],
    )
    if not m:
        problems.append(("bad-id", r[1]))
        continue
    year, ssa, day, variant, num = m.groups()
    slots[(int(year), int(ssa), int(day), variant)] += 1
    prompt, opts = r[3], r[5][:-1]
    if not (10 <= len(prompt) <= 10000):
        problems.append(("prompt-len", r[1], len(prompt)))
    if len(opts) != 5:
        problems.append(("opts", r[1], len(opts)))
    for o in opts:
        if not o.strip():
            problems.append(("empty-opt", r[1]))
        if len(o) > 2000:
            problems.append(("opt-len", r[1], len(o)))
    if len(set(o.strip().lower() for o in opts)) != len(opts):
        problems.append(("dup-opt", r[1]))
    if re.search(r"PROPOSTA DE TEMA PARA A REDAÇÃO|REDAÇÃO - RASCUNHO", prompt + " ".join(opts)):
        problems.append(("redacao-contamination", r[1]))
    figs = re.findall(r"main/([0-9a-f]{64})\.webp", prompt + " ".join(opts))
    if len(figs) != len(set(figs)):
        problems.append(("dup-fig", r[1]))
    for f in figs:
        if not (ROOT / "figures" / f"{f}.webp").exists():
            problems.append(("missing-fig", r[1], f))
    annulled = len(r) > 19 and r[19] == "annulled"
    if annulled != (r[5][-1] is None):
        problems.append(("annulled-mismatch", r[1]))
    if re.search(r"[\ue000-\uf8ff]", prompt + " ".join(opts)):
        problems.append(("pua", r[1]))
    if r[7] != 11:
        problems.append(("license", r[1], r[7]))

expected = {}
for e in manifest:
    if not e.get("provaUrl"):
        continue
    variant = None
    if e.get("languageVariantRange"):
        m = re.match(r"(\d+)-(\d+)", e["languageVariantRange"])
        variant = (int(m.group(1)), int(m.group(2)))
    if variant:
        vlen = variant[1] - variant[0] + 1
        expected[(e["year"], int(str(e["ssa"]).removeprefix("ssa")), e["day"], None)] = e["expected"] - vlen
        expected[(e["year"], int(str(e["ssa"]).removeprefix("ssa")), e["day"], "ingles")] = vlen
        expected[(e["year"], int(str(e["ssa"]).removeprefix("ssa")), e["day"], "espanhol")] = vlen
    else:
        expected[(e["year"], int(str(e["ssa"]).removeprefix("ssa")), e["day"], None)] = e["expected"]
for k, v in sorted(expected.items(), key=str):
    if k in {(2022, 2, 2, None), (2025, 3, 1, None), (2025, 3, 1, "ingles"), (2025, 3, 1, "espanhol"), (2026, 2, 2, None)}:
        # Server-truncated PDF / image-only scans: partial is
        # the honest state, but extractable slots must ship.
        if slots[k] < (3 if k[3] else 10):
            problems.append(("slots-partial", k, slots[k], v))
        continue
    if slots[k] != v:
        problems.append(("slots", k, slots[k], v))
extra = set(slots) - set(expected)
if extra:
    problems.append(("extra-groups", sorted(extra, key=str)))
annulled = sum(1 for r in rows if len(r) > 19 and r[19] == "annulled")
print("rows", len(rows), "groups", len(slots), "annulled", annulled)
print("subjects", Counter(r[11] for r in rows))
print("problems", len(problems))
for p in problems[:60]:
    print(p)
raise SystemExit(1 if problems else 0)
