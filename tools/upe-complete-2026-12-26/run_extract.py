#!/usr/bin/env python3
"""Extract every manifest booklet to /tmp/upe-work/extracted/."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from extract import extract

manifest = json.load(open(Path(__file__).parent / "manifest.json"))
out = Path("/tmp/upe-work/extracted")
out.mkdir(parents=True, exist_ok=True)
only = set(sys.argv[1:])
for entry in manifest:
    if only and entry["key"] not in only:
        continue
    if not entry.get("provaUrl") or not entry.get("localFile"):
        print(entry["key"], "MISSING")
        continue
    data = extract(entry)
    qs = data["questions"]
    variant = entry.get("languageVariantRange")
    physical = entry["expected"]
    if variant:
        a, b = (int(x) for x in variant.split("-"))
        physical += b - a + 1
    full = sum(len(q["options"]) == (entry.get("alternatives") or 5) for q in qs)
    print(entry["key"], len(qs), "/", physical, "fullopts", full,
          "shared", sum(bool(q.get("shared")) for q in qs),
          "vis", sum(bool(q["visuals"]) for q in qs), flush=True)
    for q in qs:
        if len(q["options"]) != (entry.get("alternatives") or 5) or not q["prompt"].strip():
            print("  BAD", q["physical"], q["number"], q["variant"],
                  {k: v[:50] for k, v in q["options"].items()},
                  q["prompt"][:70])
    json.dump(data, open(out / f"{entry['key']}.json", "w"), ensure_ascii=False)
