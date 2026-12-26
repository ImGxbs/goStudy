#!/usr/bin/env python3
"""Parse official FUVEST 1ª fase gabaritos (2026-12-26).

Every gabarito PDF carries the per-version answer table and, in
most years, a correspondence table (RESPOSTA + question number in
each version). Both are parsed independently and must agree for
the canonical version — a parse that cannot prove itself against
the second table (or, 2010-2018, the separate official
correspondence PDF) is never trusted silently.

Answer value: "A".."E", None for officially annulled ("ANULADA"
or "*Questão anulada"), or a two-letter string ("DE") when the
board accepted two alternatives (2024 Q9 in prova K).
"""
import re
import pymupdf

VERSIONS = ["V", "K", "Q", "X", "Z", "V1", "V2", "V3", "V4"]


def _norm_answer(token):
    token = token.strip().upper().strip("‐-–—")
    if token in ("*", "ANULADA", "ANULADO"):
        return None
    if re.fullmatch(r"[A-E]{1,2}", token):
        return token
    return "?"


def _version_columns(page):
    """[(version, header_x)] from PROVA/GRUPO header words."""
    words = page.get_text("words")
    cols = []
    for i, w in enumerate(words):
        if w[4].upper() in ("PROVA", "GRUPO") and i + 1 < len(words):
            nxt = words[i + 1]
            if nxt[4].upper() in VERSIONS and abs(nxt[1] - w[1]) < 14:
                cols.append((nxt[4].upper(), w[0], nxt[0]))
    # Dedupe keeping first occurrence per (version, rounded x).
    seen, out = set(), []
    for version, hx, vx in cols:
        key = (version, round(hx / 20))
        if key not in seen:
            seen.add(key)
            out.append((version, hx, vx))
    return sorted(out, key=lambda c: c[1])


def _column_of(cols, x):
    """Version whose block contains x (boundaries = header midpoints)."""
    best = None
    for i, (version, hx, vx) in enumerate(cols):
        left = -1e9 if i == 0 else (cols[i - 1][1] + hx) / 2
        right = 1e9 if i == len(cols) - 1 else (hx + cols[i + 1][1]) / 2
        if left <= x < right:
            best = version
    return best


def parse_per_version_page(page):
    """{version: {number: answer}} from a per-version table page."""
    words = page.get_text("words")
    cols = _version_columns(page)
    out = {}
    if not cols:
        return out
    # Format B: "V 01-C" / "V 01‐ANULADA" tokens (version explicit).
    for w in words:
        m = re.fullmatch(r"([VKQXZ])\s*(\d{1,3})[‐\-–—]\s*(ANULADA|Anulada|[A-E])", w[4])
        if m:
            out.setdefault(m.group(1), {})[int(m.group(2))] = _norm_answer(m.group(3))
    # Format B2: "V 01‐ E" split words (2015-2017).
    rows0 = {}
    for w in words:
        rows0.setdefault(round(w[1] / 4), []).append(w)
    for row in rows0.values():
        row = sorted(row, key=lambda w: w[0])
        for i in range(len(row) - 2):
            if (
                row[i][4].upper() in VERSIONS
                and re.fullmatch(r"\d{1,3}[‐\-–—]", row[i + 1][4])
                and re.fullmatch(r"ANULADA|Anulada|[A-E]|\*", row[i + 2][4])
            ):
                out.setdefault(row[i][4].upper(), {})[
                    int(re.match(r"\d+", row[i + 1][4]).group())
                ] = _norm_answer(row[i + 2][4])
    # Format B3: "V 01‐D" / "V 43‐Anulada" two words (2014, 2016).
    for row in rows0.values():
        row = sorted(row, key=lambda w: w[0])
        for i in range(len(row) - 1):
            m = re.fullmatch(r"(\d{1,3})[‐\-–—](ANULADA|Anulada|[A-E])", row[i + 1][4])
            if row[i][4].upper() in VERSIONS and m:
                out.setdefault(row[i][4].upper(), {})[int(m.group(1))] = _norm_answer(
                    m.group(2)
                )
    if out:
        return out
    # Format C: "01‐B" tokens, version by column geometry.
    for w in words:
        m = re.fullmatch(r"(\d{1,3})[‐\-–—](ANULADA|Anulada|[A-E])", w[4])
        if m:
            version = _column_of(cols, w[0])
            if version:
                out.setdefault(version, {})[int(m.group(1))] = _norm_answer(m.group(2))
    if out:
        return out
    # Format C2: "01 – C" three words (2005/2006 page 2).
    rows = {}
    for w in words:
        rows.setdefault(round(w[1] / 4), []).append(w)
    for row in rows.values():
        row = sorted(row, key=lambda w: w[0])
        for i in range(len(row) - 2):
            if (
                re.fullmatch(r"\d{1,3}", row[i][4])
                and row[i + 1][4] in ("–", "-", "‐", "—")
                and re.fullmatch(r"[A-E]|\*", row[i + 2][4])
            ):
                version = _column_of(cols, row[i][0])
                if version:
                    out.setdefault(version, {})[int(row[i][4])] = _norm_answer(row[i + 2][4])
    if out:
        return out
    # Format D: "1 D 46 C" number/answer word pairs by column.
    for row in rows.values():
        row = sorted(row, key=lambda w: w[0])
        for i in range(len(row) - 1):
            num, ans = row[i], row[i + 1]
            if not re.fullmatch(r"\d{1,3}", num[4]):
                continue
            if not re.fullmatch(r"[A-E]{1,2}|\*", ans[4]):
                continue
            if ans[0] - num[2] > 30 or ans[0] < num[2] - 2:
                continue
            version = _column_of(cols, num[0])
            if version:
                token = ans[4]
                # Two accepted alternatives print as two letters
                # ("9 D E 54 C", 2024 prova K Q9).
                if (
                    re.fullmatch(r"[A-E]", token)
                    and i + 2 < len(row)
                    and re.fullmatch(r"[A-E]", row[i + 2][4])
                    and row[i + 2][0] - ans[2] < 8
                ):
                    token += row[i + 2][4]
                out.setdefault(version, {})[int(num[4])] = _norm_answer(token)
    return out


def parse_correspondence_page(page, version):
    """{number: answer} for one version from a correspondence page.

    Row structure is fixed: RESPOSTA, then the question number in
    each version, repeated for the second half of the booklet
    (e.g. "C 1 11 31 14 76   C 46 4 46 88 17"). Two answer
    letters ("D E") mean two accepted alternatives; "*" or
    "ANULADA" means annulled. Sequence parsing beats geometry
    here: the answer sits far left of the K/Q/X/Z number columns.
    """
    words = page.get_text("words")
    cols = _version_columns(page)
    order = []
    for v, hx, vx in cols:
        if v not in order:
            order.append(v)
    if version not in order:
        return {}
    slot = order.index(version)
    rows = {}
    for w in words:
        rows.setdefault(round(w[1] / 4), []).append(w)
    out = {}
    for row in rows.values():
        row = sorted(row, key=lambda w: w[0])
        i = 0
        while i < len(row):
            token = row[i][4]
            # Answer group: one letter / "*" / ANULADA, or two
            # letters for two accepted alternatives.
            if re.fullmatch(r"[A-E]|\*|ANULADA|Anulada", token):
                j = i + 1
                answer = token
                if (
                    re.fullmatch(r"[A-E]", token)
                    and j < len(row)
                    and re.fullmatch(r"[A-E]", row[j][4])
                    and row[j][0] - row[i][2] < 16
                ):
                    answer += row[j][4]
                    j += 1
                numbers = row[j : j + len(order)]
                if len(numbers) == len(order) and all(
                    re.fullmatch(r"\d{1,3}\*?", n[4]) for n in numbers
                ):
                    out[int(numbers[slot][4].rstrip("*"))] = _norm_answer(answer)
                    i = j + len(order)
                    continue
            i += 1
    return out


def parse_gabarito(path, version, expected, correspondence_path=None):
    """Canonical-version answers, cross-proven where possible.

    Returns (answers, proof) where proof names the tables that
    agreed. Raises on any disagreement or missing slot.
    """
    per_version = {}
    correspondence = {}
    paths = [path] + ([correspondence_path] if correspondence_path else [])
    for doc_path in paths:
        for page in pymupdf.open(doc_path):
            text = page.get_text().upper()
            if "CORRESPOND" in text or ("RESPOSTA" in text and "GRUPO" in text):
                correspondence.update(parse_correspondence_page(page, version))
            else:
                for v, answers in parse_per_version_page(page).items():
                    per_version.setdefault(v, {}).update(answers)
    main = per_version.get(version, {})
    # 2007/2010-style gabaritos are correspondence-only in the main
    # PDF (RESPOSTA + GRUPO columns, no per-version table).
    if len(main) < expected and len(correspondence) >= expected:
        main, correspondence = correspondence, main
    proof = []
    if correspondence:
        diffs = [
            (n, main.get(n), correspondence.get(n))
            for n in range(1, expected + 1)
            if main.get(n, "?") != correspondence.get(n, "?")
        ]
        if diffs:
            raise ValueError(f"gabarito tables disagree: {diffs[:10]}")
        proof.append("per-version+correspondence agree")
    missing = [n for n in range(1, expected + 1) if n not in main]
    if missing:
        raise ValueError(f"gabarito missing slots {missing[:20]} (got {len(main)})")
    bad = [n for n, a in main.items() if a == "?"]
    if bad:
        raise ValueError(f"gabarito unparsed answers at {bad}")
    return {n: main[n] for n in range(1, expected + 1)}, proof


if __name__ == "__main__":
    import json
    import pathlib
    import sys

    manifest = json.load(open(pathlib.Path(__file__).parent / "manifest.json"))
    base = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/fuvest-work/pdfs")
    for entry in manifest:
        y = entry["year"]
        cor = base / f"{y}-cor.pdf"
        answers, proof = parse_gabarito(
            base / f"{y}-gb.pdf",
            entry["version"],
            entry["expected"],
            cor if cor.exists() else None,
        )
        annulled = [n for n, a in answers.items() if a is None]
        double = [(n, a) for n, a in answers.items() if a and len(a) > 1]
        print(y, entry["version"], len(answers), "annulled", annulled, "double", double, proof)
