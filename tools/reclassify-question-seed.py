#!/usr/bin/env python3
"""Subject reclassification audit for the embedded question seed.

Gabriel, 2026-12-24: "tem muitas questões em matérias erradas, muitas
mesmo" — and authorized checking the correct classification on the
internet where needed. Findings that shaped this tool:

* Stratified manual sample (345 prompts, 15/subject): ~9.1% clearly
  wrong, ~14.8% interdisciplinary/ambiguous. Worst: OAB areas forced
  into 4 direito subjects, PAS/UnB/FUVEST/CEFET interdisciplinary
  items, ETEC content classification, artes/filosofia/sociologia.
* Official sources confirm the big exams are interdisciplinary by
  design (ENEM 4 areas x 45, INEP; ETEC caderno único sem separação
  por matéria, CPS; FUVEST 12 disciplinas + interdisciplinares), so
  there is no official per-question subject to copy — classification
  is editorial and must be evidence-based.
* MMMLU macro/microeconomics (618 rows) were filed under
  Administração, whose catalog modules contain no economics. They
  move to a dedicated "economia" label (seed subject name added in
  question-seed-logic.ts; runtime mapping fixed in
  packages/discovery/src/unofficial-bank.ts).

Method: multinomial logistic regression (hashed TF features,
unigrams+bigrams of prompt+options, structural tokens) trained on
the 13,629 rows whose label did NOT come from the previous automatic
classifier. 5-fold CV against those (noisy) labels: 76.5% overall;
calibration: predicted prob >=0.90 is right 97.1% of the time even
against noisy labels, >=0.80 is 93.7%.

Reclassification rules (conservative, precision over recall):
* MMMLU/OAB/POSCOMP rows keep their source-category label (trusted),
  except the economics rule above.
* Auto-classified rows move when prob >= 0.60; upstream-labeled rows
  only when prob >= 0.70 (manual band reading 2026-12-24: 0.70-0.90
  disagreements were mostly the prediction being right).
* "ciencias" is a vestibulinho/EF grouping: it splits into
  fisica/quimica/biologia only outside vestibulinho bancas, and
  nothing moves INTO ciencias/artes/literatura (contaminated
  training labels) except artes at prob >= 0.95.
* Ambiguous auto rows (max prob < 0.15 and prediction disagrees with
  the current label) are quarantined out of the seed and listed in
  tools/subject-quarantine.json — never silently relabeled.

Usage: python3 tools/reclassify-question-seed.py [--dry-run]
Requires numpy. Deterministic (fixed seed, hashed features).
"""
import base64, collections, gzip, hashlib, json, math, random, re, sys
import unicodedata
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"
DRY = "--dry-run" in sys.argv
NOTE = "Matéria reclassificada na auditoria de classificação (2026-12-24)"
VESTIBULINHO = {"ETEC", "COTUCA", "COTIL", "Colégio Pedro II", "EPCAR",
                "CEFET-MG", "IFSP", "IFSC", "IFES", "IFFar", "IFPA",
                "IFG", "IFPE", "FAETEC"}
STOP = set("a o e de da do das dos em no na nos nas um uma uns umas que se por para com sem ao aos as os ser foi como mais mas ou quando muito ja eu ele ela seu sua seus suas pelo pela pelos pelas esse essa isso este esta isto aquele aquela aquilo entre sobre apos antes durante tambem apenas ainda onde qual quais quem cujo cuja lhe lhes me te vos".split())
D = 1 << 17


def load_chunks():
    chunks = []
    for i in range(9):
        text = (SEED_DIR / f"chunk-{i}.ts").read_text()
        b64 = re.search(r'"([A-Za-z0-9+/=]+)"', text, re.S).group(1)
        raw = gzip.decompress(base64.b64decode(b64)).decode()
        chunks.append([json.loads(line) for line in raw.strip().split("\n")])
    return chunks


def feats(r):
    prompt = r[3]
    opts = r[5][:-1] if isinstance(r[5], list) else []
    text = unicodedata.normalize("NFKD", (prompt + " . " + " . ".join(map(str, opts))).lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    toks = re.findall(r"[a-z]{2,}|[0-9]+(?:[.,][0-9]+)?|[=+<>^%]", text)
    words = [t for t in toks if t not in STOP]
    f = collections.Counter(words)
    f.update(a + "_" + b for a, b in zip(words, words[1:]))
    digits = sum(c.isdigit() for c in prompt)
    letters = sum(c.isalpha() for c in prompt)
    if digits > 20:
        f["__manydigits"] += 3
    if digits > max(10, letters * 0.15):
        f["__digitdense"] += 3
    for ch, name in [("=", "eq"), ("%", "pct"), ("^", "pow"), ("√", "sqrt"), ("π", "pi")]:
        if ch in prompt:
            f["__" + name] += 2
    idx, val = [], []
    for t, c in f.items():
        idx.append(int(hashlib.md5(t.encode()).hexdigest()[:8], 16) % D)
        val.append(1 + math.log(c))
    idx = np.array(idx)
    val = np.array(val, dtype=np.float32)
    val /= np.linalg.norm(val) or 1
    return idx, val


def train(data, epochs=10):
    classes = sorted(set(r[11] for r in data))
    ci = {c: i for i, c in enumerate(classes)}
    W = np.zeros((len(classes), D), dtype=np.float32)
    b = np.zeros(len(classes), dtype=np.float32)
    V = [feats(r) for r in data]
    y = [ci[r[11]] for r in data]
    rng = random.Random(42)
    for ep in range(epochs):
        order = list(range(len(data)))
        rng.shuffle(order)
        eta = 0.5 / (1 + ep * 0.7)
        for i in order:
            idx, val = V[i]
            s = W[:, idx] @ val + b
            s -= s.max()
            p = np.exp(s)
            p /= p.sum()
            p[y[i]] -= 1
            W[:, idx] -= eta * (np.outer(p, val) + 1e-5 * W[:, idx])
            b -= eta * p
    return classes, W, b


def predict(model, r):
    classes, W, b = model
    idx, val = feats(r)
    s = W[:, idx] @ val + b
    s -= s.max()
    p = np.exp(s)
    p /= p.sum()
    o = np.argsort(-p)
    return classes[o[0]], float(p[o[0]])


def main():
    chunks = load_chunks()
    rows = [r for chunk in chunks for r in chunk]
    before = collections.Counter(r[11] for r in rows)
    print(f"seed rows: {len(rows)}")
    train_rows = [r for r in rows if not r[16]]
    model = train(train_rows)
    moved = collections.Counter()
    quarantine = []
    kept_chunks = []
    for chunk in chunks:
        kept = []
        for r in chunk:
            cur, banca, provider, auto = r[11], r[9], r[0], bool(r[16])
            # MMMLU economics: source category is in the external id.
            if provider == 1 and (":high_school_macroeconomics:" in r[1]
                                  or ":high_school_microeconomics:" in r[1]):
                if cur != "economia":
                    moved[(cur, "economia")] += 1
                    r[11] = "economia"
                    if r[15] == cur:
                        r[15] = "economia"
                    r[16] = NOTE
                kept.append(r)
                continue
            if provider in (1, 2, 3):  # trusted source-category labels
                kept.append(r)
                continue
            pred, prob = predict(model, r)
            if auto and prob < 0.15 and pred != cur:
                quarantine.append({"externalId": r[1], "banca": banca,
                                   "was": cur, "predicted": pred,
                                   "prob": round(prob, 3)})
                continue
            threshold = 0.60 if auto else 0.70
            allowed = pred != cur and prob >= threshold
            if pred in ("ciencias", "literatura"):
                allowed = False
            if pred == "artes" and prob < 0.95:
                allowed = False
            if cur == "ciencias" and banca in VESTIBULINHO and pred in ("fisica", "quimica", "biologia"):
                allowed = False
            if pred in ("ingles", "espanhol", "frances") and prob < 0.90:
                allowed = False
            if pred.startswith("direito-") or pred in ("administracao", "contabilidade", "economia"):
                allowed = prob >= 0.95
            if allowed:
                moved[(cur, pred)] += 1
                r[11] = pred
                if r[15] == cur:
                    r[15] = pred
                r[16] = NOTE
            kept.append(r)
        kept_chunks.append(kept)
    after_rows = [r for chunk in kept_chunks for r in chunk]
    after = collections.Counter(r[11] for r in after_rows)
    print(f"reclassified: {sum(moved.values())}  quarantined: {len(quarantine)}  kept: {len(after_rows)}")
    for (a, b), n in moved.most_common():
        print(f"  {a} -> {b}: {n}")
    print("subject before -> after")
    for s in sorted(set(before) | set(after)):
        print(f"  {s}: {before.get(s,0)} -> {after.get(s,0)}")
    if DRY:
        print("dry-run: nothing written")
        return
    for i, kept in enumerate(kept_chunks):
        raw = "\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in kept)
        b64 = base64.b64encode(gzip.compress(raw.encode(), mtime=0)).decode()
        (SEED_DIR / f"chunk-{i}.ts").write_text(
            "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
            f'export const SEED_CHUNK_{i} =\n  "{b64}";\n')
    (ROOT / "tools/subject-quarantine.json").write_text(
        json.dumps(quarantine, ensure_ascii=False, indent=1))
    print("chunks + tools/subject-quarantine.json written")


if __name__ == "__main__":
    main()
