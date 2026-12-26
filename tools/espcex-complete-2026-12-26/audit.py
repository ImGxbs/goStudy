#!/usr/bin/env python3
"""Audit assembled EsPCEx rows before applying to the seed."""
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
rows = json.load(open("/tmp/espcex-work/espcex-rows.json"))
manifest = json.load(open(Path(__file__).parent / "manifest.json"))
gabarito = json.load(open(Path(__file__).parent / "gabarito.json"))
problems = []
slots = Counter()
for r in rows:
    m = re.match(r"official:espcex-(\d{4})-(.+)-q(\d{3})-[0-9a-f]{8}$", r[1])
    if not m:
        problems.append(("bad-id", r[1])); continue
    year, suffix, num = int(m.group(1)), m.group(2), int(m.group(3))
    slots[(year, suffix)] += 1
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
    if re.search(r"(?<![A-Za-z0-9])\[[A-E]\](?![⁰¹²³⁴⁵⁶⁷⁸⁹]|\s*\+|\s*\(s\))|QUESTÃO\s+\d+", prompt):
        problems.append(("marker-leak", r[1]))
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
expected = {}
for e in manifest:
    if e["key"] == "2005-fisica-quimica-idioma":
        expected[(2005, "fisica-quimica")] = 28
        expected[(2005, "fisica-quimica-ingles")] = 14
        expected[(2005, "fisica-quimica-espanhol")] = 14
    else:
        expected[(e["year"], e["suffix"])] = e["expected"]
for k, v in sorted(expected.items()):
    if slots[k] != v:
        problems.append(("slots", k, slots[k], v))
annulled = sum(1 for r in rows if len(r) > 19 and r[19] == "annulled")
print("rows", len(rows), "groups", len(slots), "annulled", annulled)
print("subjects", Counter(r[11] for r in rows))
print("problems", len(problems))
for p in problems[:60]:
    print(p)
