#!/usr/bin/env python3
"""Subject classifier for integrated-era UPE SSA booklets.

Pre-2024 UPE booklets carry per-discipline sections (structural
ranges in the manifest, no classifier). Integrated booklets mix
disciplines inside an area, so prediction is restricted to the
area's disciplines. Logistic regression over hashed word
features, trained on seed labels excluding UPE itself and
auto-classified rows. A classification aid with recorded
limits, not an editorial read of every slot.
"""
import base64
import collections
import gzip
import hashlib
import json
import math
import pathlib
import random
import re
import unicodedata

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
CLASSES = [
    "portugues",
    "literatura",
    "historia",
    "geografia",
    "filosofia",
    "sociologia",
    "fisica",
    "quimica",
    "biologia",
    "matematica",
    "ingles",
    "espanhol",
    "artes",
]
STOP = set(
    "a o e de da do das dos em no na nos nas um uma uns umas que se por para com sem ao aos as os ser foi como mais mas ou quando muito ja eu ele ela seu sua seus suas pelo pela pelos pelas esse essa isso este esta isto aquele aquela aquilo entre sobre apos antes durante tambem apenas ainda onde qual quais quem cujo cuja lhe lhes me te vos".split()
)
D = 1 << 17


def feats(prompt, options):
    # Long shared base texts swamp the discipline signal; the
    # command usually sits at the prompt end.
    text = unicodedata.normalize(
        "NFKD", (prompt[-1400:] + " . " + " . ".join(options)).lower()
    )
    text = "".join(c for c in text if not unicodedata.combining(c))
    toks = re.findall(r"[a-z]{2,}|[0-9]+(?:[.,][0-9]+)?|[=+<>^%]", text)
    words = [t for t in toks if t not in STOP]
    f = collections.Counter(words)
    # No bigrams: they memorized base-text phrasing and pushed
    # interdisciplinary slots into portugues (585 vs 515).
    idx = np.array(
        [int(hashlib.md5(t.encode()).hexdigest()[:8], 16) % D for t in f],
        dtype=np.int64,
    )
    val = np.array([1 + math.log(c) for c in f.values()], dtype=np.float32)
    val /= np.linalg.norm(val) or 1
    return idx, val


def _seed_rows():
    rows = []
    for i in range(17):
        s = (ROOT / f"apps/mobile/src/practice/question-seed/chunk-{i}.ts").read_text()
        b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
        rows += [
            json.loads(x)
            for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
            if x
        ]
    return rows


_ci = {c: i for i, c in enumerate(CLASSES)}
_rows = _seed_rows()
_train = [
    r
    for r in _rows
    if r[11] in _ci
    and r[9] != "UPE"
    and not (r[16] and "classificada automaticamente" in r[16])
    and not (r[16] and "classificação editorial/automática" in r[16])
]
_by = collections.defaultdict(list)
for r in _train:
    _by[r[11]].append(r)
_train = []
for c in CLASSES:
    rows_c = _by[c][:600]
    # Mild oversample of minority disciplines only: full
    # balancing badly distorted priors on UNICAMP (artes absorbed slots; portugues overpredicted).
    while rows_c and len(rows_c) < 300:
        rows_c += _by[c][: 300 - len(rows_c)]
    _train += rows_c
print("train", len(_train), {c: min(len(_by[c]), 600) for c in CLASSES})
_V = [feats(r[3], r[5][:-1] if isinstance(r[5], list) else []) for r in _train]
_y = np.array([_ci[r[11]] for r in _train])
_W = np.zeros((len(CLASSES), D), dtype=np.float32)
_b = np.zeros(len(CLASSES), dtype=np.float32)
_rng = random.Random(42)
for ep in range(14):
    order = list(range(len(_train)))
    _rng.shuffle(order)
    eta = 0.5 / (1 + ep * 0.7)
    for i in order:
        idx, val = _V[i]
        s = _W[:, idx] @ val + _b
        s -= s.max()
        p = np.exp(s)
        p /= p.sum()
        p[_y[i]] -= 1
        _W[:, idx] -= eta * np.outer(p, val)
        _b -= eta * p


def predict(prompt, options, allowed=None):
    idx, val = feats(prompt, options)
    s = _W[:, idx] @ val + _b
    if allowed:
        mask = [c in allowed for c in CLASSES]
        s = [v if m else -1e9 for v, m in zip(s, mask)]
        s = __import__("numpy").array(s, dtype="float32")
    s = s - s.max()
    p = np.exp(s)
    p /= p.sum()
    order = np.argsort(-p)
    return [(CLASSES[j], float(p[j])) for j in order if not allowed or CLASSES[j] in allowed]


if __name__ == "__main__":
    # Sanity: agreement with the partial UNICAMP labels already in
    # the seed (known imperfect; a low score flags classifier or
    # label problems, it does not prove either side).
    ok = tot = 0
    conf = collections.Counter()
    for r in _rows:
        if r[9] == "UPE" and r[11] in _ci:
            pred = predict(r[3], r[5][:-1])[0][0]
            tot += 1
            ok += pred == r[11]
            if pred != r[11]:
                conf[(r[11], pred)] += 1
    print("existing UPE label agreement", ok, tot, ok / max(tot, 1))
    print(conf.most_common(15))
