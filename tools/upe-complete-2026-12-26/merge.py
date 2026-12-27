#!/usr/bin/env python3
"""Merge era manifests/gabaritos from /tmp/upe-work into tools/."""
import json
import os
from pathlib import Path

man, gab = [], {}
for era in ("era2013-2016", "era2017-2020", "era2021-2024", "era2025-2027"):
    path = f"/tmp/upe-work/{era}/manifest.json"
    if not os.path.exists(path):
        print("missing", era)
        continue
    for e in json.load(open(path)):
        e = dict(e)
        if e.get("localFile"):
            e["localFile"] = f"{era}/{e['localFile']}"
        if e.get("gabaritoLocalFile"):
            e["gabaritoLocalFile"] = f"{era}/{e['gabaritoLocalFile']}"
        variant = e.get("languageVariantRange")
        if isinstance(variant, list):
            e["languageVariantRange"] = f"{variant[0]}-{variant[1]}"
        text_layer = e.get("textLayer")
        if isinstance(text_layer, str):
            e["textLayer"] = text_layer not in ("none", "scan", "scanned")
            e["textLayerNote"] = text_layer
        man.append(e)
    gab.update(json.load(open(f"/tmp/upe-work/{era}/gabarito.json")))
man.sort(key=lambda e: (e["year"], e["ssa"], e["day"]))
base = Path(__file__).parent
json.dump(man, open(base / "manifest.json", "w"), ensure_ascii=False, indent=1)
json.dump(gab, open(base / "gabarito.json", "w"), ensure_ascii=False, indent=1)
print(len(man), len(gab))
