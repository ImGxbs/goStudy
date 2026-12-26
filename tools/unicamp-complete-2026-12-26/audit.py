#!/usr/bin/env python3
"""Audit assembled UNICAMP rows before apply (exact counts)."""
import json
import re
from collections import Counter
from pathlib import Path

rows = json.load(open("/tmp/unicamp-work/unicamp-rows.json"))
report = json.load(open("/tmp/unicamp-work/unicamp-report.json"))
manifest = json.load(open(Path(__file__).parent / "manifest.json"))
problems = []
by_group = Counter()
for r in rows:
    m = re.match(r"^official:(.*)-q\d{3}-[0-9a-f]{8}$", r[1])
    if m:
        by_group[m.group(1)] += 1
for entry in manifest:
    if by_group[entry["groupKey"]] != entry["expected"]:
        problems.append(
            f"{entry['groupKey']}: {by_group[entry['groupKey']]} != {entry['expected']}"
        )
slots = set()
for r in rows:
    m = re.match(r"^official:(.*)-q(\d{3})-[0-9a-f]{8}$", r[1])
    if not m:
        problems.append(f"bad externalId {r[1]}")
        continue
    slots.add((m.group(1), int(m.group(2))))
    opts = r[5][:-1]
    if len(opts) != 4 or any(not o.strip() for o in opts):
        problems.append(f"{r[1]}: options {len(opts)}")
    if len(set(o.strip().lower() for o in opts)) != 4:
        problems.append(f"{r[1]}: duplicate options")
    if len(r[3]) > 10_000 or len(r[3].strip()) < 10:
        problems.append(f"{r[1]}: prompt length {len(r[3])}")
    if re.search(r"questão \d+", " ".join(opts), re.I):
        problems.append(f"{r[1]}: option mentions questão NN")
    urls = re.findall(r"raw\.githubusercontent\.com/ImGxbs/goStudy/main/([0-9a-f]{64})\.webp", r[3] + " ".join(opts))
    if len(urls) != len(set(urls)):
        problems.append(f"{r[1]}: duplicate figure url in row")
    for sha in urls:
        if not (Path(__file__).resolve().parents[2] / "figures" / f"{sha}.webp").exists():
            problems.append(f"{r[1]}: missing figure {sha}")
if len(slots) != 1708:
    problems.append(f"slots {len(slots)} != 1708")
annulled = [r for r in rows if len(r) > 19 and r[19] == "annulled"]
double = [r for r in rows if len(r) > 20 and r[20]]
print("rows", len(rows), "slots", len(slots), "annulled", len(annulled), "double", len(double))
print("by group", dict(sorted(by_group.items())))
print("subjects", Counter(r[11] for r in rows))
print("difficulty", Counter(r[4] for r in rows))
print("figures referenced", len(report["figures"]), "emphasis", report["emphasis"])
print("crossCheck", report["crossCheck"]["agree"], "/", report["crossCheck"]["total"])
print("shared", report["shared"], "graphicOptions", report["graphicOptions"], "subjectMethod", report["subjectMethod"])
print("repairs", len(report["repairs"]), Counter(x[2].split("-")[0] for x in report["repairs"]))
weird = Counter()
for r in rows:
    for ch in r[3] + " ".join(r[5][:-1]):
        if ord(ch) > 127 and not ch.isalpha() and ch not in "“”‘’–—°·×÷≤≥≠≈√π∞±²³¹₀₁₂₃₄₅₆₇₈₉⁺⁻⁼⁽⁾ⁿⁱˣₐₑₒₓₙ•§¼½¾→←↑↓αβγθλμΔΩφω":
            weird[ch] += 1
print("weird chars", [(repr(k), hex(ord(k)), v) for k, v in weird.most_common(20)])
print("problems", len(problems))
for p in problems[:60]:
    print(" -", p)
raise SystemExit(1 if problems else 0)
