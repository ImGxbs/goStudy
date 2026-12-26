#!/usr/bin/env python3
"""Repair past-exam seed rows whose last option swallowed the
following booklet pages (Gabriel, 2026-12-26: "algumas provas
simplesmente não abrem").

Root cause: ENEM dia-1 Q45 is the last objective question before
the redação section, and UNICAMP Indígena Q50 is the last before
the redação proposals. In 8 rows the extractor kept reading past
the booklet boundary, so the last option carries thousands of
chars of redação instructions. That violates the question schema
(optionText max 2000 in packages/core), so createQuestion threw
during booklet materialization and the whole exam failed to open
with only a generic error. ENEM 2021 Q45 also carries the options
+ redação inside its prompt, and the annulled ENEM 2021 dia-2
Q138 option E carries a garbled duplicate layer of the stem.

Repair is truncation at the exact contamination marker — the
real option/stem text before it is untouched, nothing invented.
Dry-run by default; pass --write to rewrite the affected chunks,
then regenerate the indexes:
  node tools/build-question-seed-counts.mjs
"""
import base64
import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"

# externalId -> (field, marker regex). The field is truncated at
# the marker start (rstrip). Every marker must be present exactly
# once in the named field, or the script refuses to write.
REPAIRS = {
    # ENEM dia 1 Q45: last objective slot before the redação.
    "official:enem-inep-2017-d1-azul-q045-5a57a22e": (
        "option",
        r"\n\*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    "official:enem-inep-2018-d1-azul-q045-4c4f5a63": (
        "option",
        r"\n\*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    "official:enem-inep-2020-d1-azul-q045-ebcd997e": (
        "option",
        r"\n\*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    "official:enem-inep-2021-d1-azul-q045-b88acc9e": (
        "option",
        r"\n\*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    # 2022 carries the page number before the heading.
    "official:enem-inep-2022-d1-azul-q045-76140db3": (
        "option",
        r"\s+19 \*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    "official:enem-inep-2023-d1-azul-q045-bdd0ac69": (
        "option",
        r"\n\*\*INSTRUÇÕES PARA A REDAÇÃO\*\*",
    ),
    # Annulled: option E then a garbled duplicate stem layer.
    "official:enem-inep-2021-d2-azul-q138-d036c656": (
        "option",
        r"\nS Uopa do Trasil",
    ),
    # UNICAMP Indígena Q50: last slot before the redação proposals.
    "official:unicamp-2022-indigena-q050-239a20db": (
        "option",
        r"\n\*\*PROPOSTA 1 REDAÇÃO\*\*",
    ),
}
# ENEM 2021 Q45 prompt additionally swallowed its own options and
# the whole redação section; the stem ends at "...buscam".
PROMPT_REPAIRS = {
    "official:enem-inep-2021-d1-azul-q045-b88acc9e": r"\nOQ atribuir",
}

OPTION_MAX = 2000  # optionText in packages/core/src/learning.ts
PROMPT_MAX = 10_000  # questionBase.prompt


def decode_chunk(path):
    b64 = re.search(r'"([A-Za-z0-9+/=]+)"', path.read_text()).group(1)
    raw = gzip.decompress(base64.b64decode(b64)).decode()
    return [json.loads(line) for line in raw.split("\n") if line.strip()]


def encode_chunk(index, rows):
    raw = "\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n"
    b64 = base64.b64encode(gzip.compress(raw.encode(), 9, mtime=0)).decode()
    return (
        "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
        f'export const SEED_CHUNK_{index} =\n  "{b64}";\n'
    )


def truncate(value, pattern, external_id, field):
    matches = list(re.finditer(pattern, value))
    if len(matches) != 1:
        raise SystemExit(
            f"{external_id} {field}: expected exactly 1 contamination "
            f"marker {pattern!r}, found {len(matches)} — refusing"
        )
    return value[: matches[0].start()].rstrip()


def main():
    write = "--write" in sys.argv
    files = sorted(
        SEED_DIR.glob("chunk-*.ts"),
        key=lambda f: int(re.search(r"chunk-(\d+)", f.name).group(1)),
    )
    changed_chunks = {}
    repaired = []
    total = 0
    for index, path in enumerate(files):
        rows = decode_chunk(path)
        total += len(rows)
        for row in rows:
            external_id = row[1]
            if external_id in PROMPT_REPAIRS:
                before = row[3]
                row[3] = truncate(before, PROMPT_REPAIRS[external_id], external_id, "prompt")
                repaired.append((external_id, "prompt", len(before), len(row[3])))
                changed_chunks[index] = rows
            if external_id in REPAIRS:
                _, pattern = REPAIRS[external_id]
                options = row[5][:-1]
                oversized = [i for i, o in enumerate(options) if len(o.strip()) > OPTION_MAX]
                if len(oversized) != 1:
                    raise SystemExit(
                        f"{external_id}: expected exactly 1 oversized option, "
                        f"found {oversized} — refusing"
                    )
                i = oversized[0]
                before = options[i]
                options[i] = truncate(before, pattern, external_id, f"option{i}")
                row[5] = [*options, row[5][-1]]
                repaired.append((external_id, f"option{i}", len(before), len(options[i])))
                changed_chunks[index] = rows
            # Whole-seed schema guard: no row may carry an option or
            # prompt the question schema would reject at save time.
            if len(row[3].strip()) > PROMPT_MAX:
                raise SystemExit(f"{external_id}: prompt {len(row[3])} > {PROMPT_MAX}")
            if row[2] == 0:
                for option in row[5][:-1]:
                    if len(option.strip()) > OPTION_MAX:
                        raise SystemExit(
                            f"{external_id}: option {len(option)} > {OPTION_MAX} "
                            "still present after repair"
                        )
    found = {external_id for external_id, *_ in repaired}
    expected = set(REPAIRS) | set(PROMPT_REPAIRS)
    if found != expected:
        raise SystemExit(f"repair targets missing: {sorted(expected - found)}")
    for external_id, field, before, after in repaired:
        print(f"{external_id} {field}: {before} -> {after} chars")
    print(
        f"{len(repaired)} field repairs in {len(changed_chunks)} chunks "
        f"(seed {total} rows, count unchanged)"
    )
    if not write:
        print("dry-run only; pass --write to apply")
        return
    for index, rows in sorted(changed_chunks.items()):
        files[index].write_text(encode_chunk(index, rows))
        print(f"wrote chunk-{index}.ts ({len(rows)} rows)")
    print("now regenerate indexes: node tools/build-question-seed-counts.mjs")


if __name__ == "__main__":
    main()
