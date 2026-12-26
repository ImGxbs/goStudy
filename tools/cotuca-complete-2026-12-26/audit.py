#!/usr/bin/env python3
"""Audit assembled COTUCA rows before apply (exact counts)."""
import json
import re
from collections import Counter
from pathlib import Path

rows = json.load(open("/tmp/cotuca-work/cotuca-rows.json"))
report = json.load(open("/tmp/cotuca-work/cotuca-report.json"))
manifest = json.load(open(Path(__file__).parent / "manifest.json"))
problems = []
by_year = Counter(r[10] for r in rows)
for entry in manifest:
    if by_year[entry["year"]] != entry["expected"]:
        problems.append(f"year {entry['year']}: {by_year[entry['year']]} != {entry['expected']}")
slots = set()
for r in rows:
    m = re.match(r"^official:cotuca-(\d{4})-q(\d{3})-[0-9a-f]{8}$", r[1])
    if not m:
        problems.append(f"bad externalId {r[1]}")
        continue
    slots.add((int(m.group(1)), int(m.group(2))))
    entry = next(e for e in manifest if e["year"] == r[10])
    opts = r[5][:-1]
    if len(opts) != entry["alternatives"] or any(not o.strip() for o in opts):
        problems.append(f"{r[1]}: options {len(opts)}")
    if len(set(o.strip().lower() for o in opts)) != len(opts):
        problems.append(f"{r[1]}: duplicate options")
    if len(r[3]) > 10_000 or len(r[3].strip()) < 10:
        problems.append(f"{r[1]}: prompt length {len(r[3])}")
    if r[0] != 4 or r[7] != 7 or r[9] != "COTUCA" or r[14] != "COTUCA":
        problems.append(f"{r[1]}: provenance fields")
    urls = re.findall(
        r"raw\.githubusercontent\.com/ImGxbs/goStudy/main/([0-9a-f]{64})\.webp",
        r[3] + " ".join(opts),
    )
    if len(urls) != len(set(urls)):
        problems.append(f"{r[1]}: duplicate figure url in row")
    for sha in urls:
        if not (Path(__file__).resolve().parents[2] / "figures" / f"{sha}.webp").exists():
            problems.append(f"{r[1]}: missing figure {sha}")
if len(slots) != 600:
    problems.append(f"slots {len(slots)} != 600")
annulled = [r for r in rows if len(r) > 19 and r[19] == "annulled"]
if [(r[10], r[1]) for r in annulled] != [(2020, annulled[0][1])] or "-q019-" not in annulled[0][1]:
    problems.append(f"annulled {[(r[10], r[1]) for r in annulled]}")
if any(r[5][-1] is not None for r in annulled):
    problems.append("annulled row carries a key")
print("rows", len(rows), "slots", len(slots), "annulled", len(annulled))
print("by year", dict(sorted(by_year.items())))
print("subjects", Counter(r[11] for r in rows), "secondary", report["secondary"])
print("difficulty", Counter(r[4] for r in rows))
print(
    "figures referenced",
    len(report["figures"]),
    "refs",
    report["figureRefs"],
    "emphasis",
    report["emphasis"],
    "shared",
    report["shared"],
    "graphicOptions",
    report["graphicOptions"],
    "oldKey",
    f"{report['oldKeyAgree']}/{report['oldKeyTotal']}",
)
print("repairs", len(report["repairs"]), Counter(x[2].split("-")[0] for x in report["repairs"]))
weird = Counter()
for r in rows:
    for ch in r[3] + " ".join(r[5][:-1]):
        if ord(ch) > 127 and not ch.isalpha() and ch not in "“”‘’–—°·×÷≤≥≠≈√π∞±²³¹₀₁₂₃₄₅₆₇₈₉⁺⁻⁼⁽⁾ⁿⁱˣₐₑₒₓₙ•§¼½¾→←↑↓αβγθλμΔΩφω…̅̂∙−⁄∈∩∪≅♦⁴⁵⁶⁷⁸⁹":
            weird[ch] += 1
print("weird chars", [(repr(k), hex(ord(k)), v) for k, v in weird.most_common(20)])
print("problems", len(problems))
for p in problems[:60]:
    print(" -", p)
raise SystemExit(1 if problems else 0)
