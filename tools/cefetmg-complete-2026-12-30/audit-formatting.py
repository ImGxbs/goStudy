#!/usr/bin/env python3
"""Formatting gate for the CEFET-MG question pack (rows.jsonl).

Deterministic detectors for every defect class in formatting-audit.md
(2026-12-30). Figure markdown is stripped before text analysis, as in
the audit. A question is SEVERE when it hits any of: dismantled
fraction, empty graphic alternative, leaked figure label, leaked
header/footer, dismantled table.

Usage:
    python3 audit-formatting.py rows.jsonl [--allow-severe FILE] [--json]

Exit code: 0 when no (unallowed) severe question exists, 1 when at
least one does, 2 on usage/input errors. --allow-severe takes a file
with one externalId per line ('#' comments and blank lines ignored);
those questions are listed as allowed and do not fail the gate. This
is the explicit approved list the audit's proposed gate requires:
a new pack ships only with severe = 0 or an approved list.

Row formats accepted:
  * positional list (current pack): [.., externalId, .., prompt, ..,
    options + [correctIndex], .., year, subject, ..]  (indices 1/3/5/10/11)
  * dict with externalId|id, prompt|stem, options|alternatives,
    optional year/subject.

Detector notes / known diffs vs. the audit's counts (660 rows):
  * Calibrated 2026-12-30 (v3): URLs (bare/<...>/www) are stripped
    before analysis, so URL dates/slugs/camelCase no longer count as
    a/b fractions or glued words; units (km/h, m/s), dates (dd/mm[/yyyy],
    month/year), verse/dialogue short lines, list/chart labels and
    numeric-option sequences (thousands separators, decimals, axis
    numbers) are excluded from mid_sentence_break / num_space_num /
    inline_fraction. num_space_num and inline_fraction only fire in
    math/science rows (2022/2023 Q>=21 counted as math: subject labels
    are unreliable there). Empty-emphasis no longer matches adjacent
    italic spans (*a* *b*); unbalanced-italic ignores set notation
    (N*/R* with unicode symbols) and footnote (*). Glued-words ignores
    chemical formulas (NaCl, ZnO) and brand camelCase (TikTok).
    New severe class broken_frac_escape: newline/formfeed + 'rac{'
    where a literal backslash-frac was mangled by escape handling.
  * alt_newline 128 vs audit 132: trailing whitespace is stripped, so
    graphic alternatives whose only newline precedes the figure image
    are not counted.
  * reals_ascii 6 vs audit 15: the audit count matches a raw 'IR'
    substring search (false positives inside other words); this gate
    matches word-boundary IR/LR (LR is the same defect in 2017/2020).
  * dismantled_table 8 vs audit 2: the audit confirmed 2 manually and
    said to sweep for more; a run of >=12 short lines also catches
    dismantled quadros/tabelas it had not confirmed.
  * figure_label 11 vs 9 and hyphen_break 4 vs 2: no manual
    confirmation step, so borderline cases the audit dropped remain.
  * severe union is therefore ~141, not the audit's 117. The audit's
    own class counts (fraction 108 + header/footer 28 + empty graphic
    7 + figure label 9 + table 2) cannot union to 117 unless almost
    every header/footer row also had a dismantled fraction; in the
    data only 6 of the 28 do. 117 appears to be a manual-dedup error.
"""
import argparse
import json
import re
import sys

FIG_MD = re.compile(r"!\[[^\]]*\]\([^)]*\)")
URL_MD = re.compile(r"<https?://[^>\s]+>|https?://[^\s)]+|www\.[^\s)]+")
MATH_SUBJECTS = {"matematica", "ciencias", "fisica", "quimica", "biologia"}
LOWER = "a-záéíóúâêôãõç"
# A line that is only a number, optionally with a trailing operator/dot:
# the numerator/denominator fragments a dismantled fraction leaves behind.
FRAGMENT_LINE = re.compile(r"[+\-–—]?\d+(?:[.,]\d+)?\s*[+\-–—.]?")
LONE_CAPITAL = re.compile(r"[A-ZÁÉÍÓÚ]")


def strip_figures(text):
    # Figures and URLs: neither is prose, so neither may trigger
    # date/fraction/glued-word/mid-sentence classes.
    return URL_MD.sub("URL", FIG_MD.sub("", text or ""))


def _math_row(row):
    m = re.search(r"-(\d{4})-q0*(\d+)", row.id or "")
    if m and int(m.group(1)) in (2022, 2023) and int(m.group(2)) >= 21:
        return True
    return row.subject in MATH_SUBJECTS


def _mid_sentence(prompt):
    lines = [l for l in prompt.split("\n") if l.strip()]
    for a, b in zip(lines, lines[1:]):
        a, b = a.strip(), b.strip()
        if len(a) <= 25 or not re.match(rf"[{LOWER}]", b):
            continue
        if "\\frac{" in a:
            continue  # display-math line, lowercase continuation is layout
        if b.startswith(("por ", "rac{", "a partir de", "- ", "\u2013 ")):
            continue  # attribution / chart or list label / broken frac
        if re.match(r"(I{1,3}|IV|V|\d+)[\s.\u2013-]", b):
            continue  # list item
        if "http" in a or "www." in a or a.endswith("URL"):
            continue  # URL continuation
        if a.startswith("**") and a.endswith("**"):
            continue  # heading line
        if len(a) <= 55 and len(b) <= 55 and a.endswith((",", ";")):
            continue  # verse/dialogue short lines
        if re.search(r"[.!?:;\u201d\"]$", a):
            continue
        return True
    return False


def _num_space_num(row):
    # Only a dismantled fraction in math/science: single digit, space,
    # single digit, not part of a decimal/thousands/sequence/axis run.
    return _math_row(row) and bool(
        re.search(r"(?<![\d.,])\b[1-9] [1-9]\b(?![\d.,])", row.text))


def _inline_fraction(row):
    if not _math_row(row):
        return False
    for m in re.finditer(r"(\d+)\s*/\s*(\d+)", row.text):
        a, b = m.group(1), m.group(2)
        if len(a) <= 2 and len(b) in (1, 2, 4):
            continue  # date-like dd/mm[/yyyy] or simple a/b (renderer stacks it)
        return True
    return False


def _glued(row):
    text = re.sub(r"\b(?:[A-Z][a-z]?){2,}\b", " ", row.text)  # NaCl, ZnO
    text = text.replace("TikTok", " ")
    return bool(re.search(rf"[{LOWER}][A-ZÁÉÍÓÚ][a-záéíóú]", text))


def _unbalanced_italic(row):
    text = (row.text.replace("\u2115*", "").replace("\u211d*", "")
            .replace("(*)", "").replace("[***]", ""))
    return len(re.findall(r"(?<!\*)\*(?!\*)", text)) % 2 == 1


class Row:
    def __init__(self, external_id, prompt, options, year=None, subject=None):
        self.id = external_id
        self.raw_prompt = prompt or ""
        self.raw_options = [o for o in options if isinstance(o, str)]
        self.prompt = strip_figures(self.raw_prompt)
        self.options = [strip_figures(o) for o in self.raw_options]
        self.year = year
        self.subject = subject
        self.text = self.prompt + "\n" + "\n".join(self.options)

    def fragment_lines(self):
        # Prompt fragments + fragments inside a single option.
        # Numeric options joined by newlines are NOT fragments
        # (calibrated 2026-12-30: that false-positived 77 rows).
        n = sum(1 for line in self.prompt.splitlines()
                if FRAGMENT_LINE.fullmatch(line.strip()))
        n += sum(1 for o in self.options if len(o.splitlines()) > 1
                 for line in o.splitlines()
                 if FRAGMENT_LINE.fullmatch(line.strip()))
        return n

    def lone_capital_lines(self):
        n = sum(1 for line in self.prompt.splitlines()
                if LONE_CAPITAL.fullmatch(line.strip()))
        n += sum(1 for o in self.options if len(o.splitlines()) > 1
                 for line in o.splitlines()
                 if LONE_CAPITAL.fullmatch(line.strip()))
        return n

    def short_line_run(self, max_len=12):
        """Longest run of short non-blank lines (blank lines don't break
        it): the vertical column soup a dismantled table becomes."""
        best = cur = 0
        for line in self.prompt.splitlines():
            s = line.strip()
            if s and len(s) <= max_len:
                cur += 1
                best = max(best, cur)
            elif s:
                cur = 0
        return best


def parse_row(obj, lineno):
    if isinstance(obj, list):
        if len(obj) < 6:
            raise ValueError(f"line {lineno}: positional row too short")
        options = obj[5][:-1] if obj[5] and not isinstance(obj[5][-1], str) else obj[5]
        return Row(obj[1], obj[3], options,
                   year=obj[10] if len(obj) > 10 else None,
                   subject=obj[11] if len(obj) > 11 else None)
    if isinstance(obj, dict):
        return Row(obj.get("externalId") or obj.get("id") or f"line-{lineno}",
                   obj.get("prompt") or obj.get("stem") or "",
                   obj.get("options") or obj.get("alternatives") or [],
                   year=obj.get("year"), subject=obj.get("subject"))
    raise ValueError(f"line {lineno}: expected list or dict row")


# (key, audit label, audit count on 660 rows, severe?, detector)
CLASSES = [
    ("alt_newline", "Alternativa com quebra de linha interna", 132, False,
     lambda r: any("\n" in o.strip() for o in r.options)),
    ("dismantled_fraction", "Fração desmontada em linhas", 108, True,
     lambda r: r.fragment_lines() >= 3),
    ("mid_sentence_break", "Quebra de linha no meio da frase", 90, False,
     lambda r: _mid_sentence(r.prompt)),
    ("empty_emphasis", "Ênfase vazia/só pontuação", 80, False,
     lambda r: bool(re.search(
         r"\*\*[:;,.!?]\*\*|(?<!\*)\*[:;,.!? ]\*(?!\*)", r.text))),
    ("num_space_num", "Fração virada 'número espaço número'", 80, False,
     _num_space_num),
    ("space_before_punct", "Espaço antes de pontuação", 63, False,
     lambda r: bool(re.search(r"\s[.,;:!?](?=\s|$)", r.text))),
    ("stem_lowercase", "Enunciado começa com fragmento minúsculo", 38, False,
     lambda r: bool(re.match(rf"^[{LOWER}]", r.prompt.strip().lstrip("*# ")))),
    ("header_footer", "Cabeçalho/rodapé de página vazado", 28, True,
     lambda r: bool(re.search(r"Cursos Técnicos CEFET-MG|\d{1,3}\s+Cursos Técnicos\b",
                              r.text))),
    ("inline_fraction", "Fração inline com barra a/b", 24, False,
     _inline_fraction),
    ("reals_ascii", "Conjunto dos reais como IR/LR sem símbolo", 15, False,
     lambda r: bool(re.search(r"\b(?:IR|LR)\b", r.text))),
    ("figure_label", "Rótulo de figura vazado em linhas soltas", 9, True,
     lambda r: r.lone_capital_lines() >= 2),
    ("empty_graphic_alt", "Alternativa gráfica vazia", 7, True,
     lambda r: any("ver figura da questão" in o and "![" not in o
                   for o in r.raw_options)),
    ("unbalanced_italic", "Itálico desbalanceado", 6, False,
     _unbalanced_italic),
    ("glued_words", "Palavras coladas", 5, False, _glued),
    ("unbalanced_bold", "Negrito desbalanceado", 4, False,
     lambda r: r.text.count("**") % 2 == 1),
    ("dismantled_table", "Tabela desmontada em linhas soltas", 2, True,
     lambda r: r.short_line_run() >= 12),
    ("hyphen_break", "Hífen de quebra de linha mantido", 2, False,
     lambda r: bool(re.search(r"[A-Za-zÀ-ÿ]{2,}-\n", r.text))),
    ("unit_exponent", "Expoente de unidade colado (m3)", 1, False,
     lambda r: bool(re.search(r"\b(?:m|cm|mm|dm|km)[23]\b", r.text))),
    ("broken_frac_escape", "Escape \\frac quebrado (\\nrac{)", 0, True,
     lambda r: bool(re.search(r"[\n\x0c]rac\{", r.raw_prompt))
     or any(re.search(r"[\n\x0c]rac\{", o) for o in r.raw_options)),
    ("quote_question_mark", "Aspas viradas ? (cópia reconstruída)", 6, False,
     lambda r: r.year in (2026, None)
     and bool(re.search(rf"[{LOWER}]\?[.,)]", r.text))),
]
SEVERE_KEYS = {key for key, _, _, severe, _ in CLASSES if severe}


def load_allow_list(path):
    allowed = set()
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            entry = line.split("#", 1)[0].strip()
            if entry:
                allowed.add(entry)
    return allowed


def is_allowed(row_id, allowed):
    return row_id in allowed or row_id.removeprefix("official:") in allowed


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("rows", help="path to rows.jsonl")
    ap.add_argument("--allow-severe", metavar="FILE",
                    help="file with one approved severe externalId per line")
    ap.add_argument("--json", action="store_true", help="emit JSON instead of a table")
    args = ap.parse_args(argv)

    try:
        with open(args.rows, encoding="utf-8") as fh:
            rows = [parse_row(json.loads(line), i + 1)
                    for i, line in enumerate(fh) if line.strip()]
        allowed = load_allow_list(args.allow_severe) if args.allow_severe else set()
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    hits = {key: [] for key, *_ in CLASSES}
    per_row = {}
    for row in rows:
        keys = [key for key, _, _, _, detect in CLASSES if detect(row)]
        per_row[row.id] = keys
        for key in keys:
            hits[key].append(row.id)

    any_ids = [r.id for r in rows if per_row[r.id]]
    severe_ids = [r.id for r in rows if SEVERE_KEYS & set(per_row[r.id])]
    blocking = [i for i in severe_ids if not is_allowed(i, allowed)]
    allowed_severe = [i for i in severe_ids if is_allowed(i, allowed)]

    if args.json:
        print(json.dumps({
            "rows": len(rows),
            "counts": {key: len(hits[key]) for key, *_ in CLASSES},
            "any": len(any_ids), "severe": len(severe_ids),
            "severe_ids": severe_ids, "allowed_severe_ids": allowed_severe,
            "blocking_severe_ids": blocking,
        }, ensure_ascii=False, indent=1))
    else:
        print(f"rows: {len(rows)}")
        print(f"{'classe':<52} {'gate':>5} {'auditoria':>9}  grave")
        for key, label, audit_count, severe, _ in CLASSES:
            print(f"{label:<52} {len(hits[key]):>5} {audit_count:>9}  "
                  f"{'SIM' if severe else ''}")
        pct = lambda n: f"{n}/{len(rows)} ({100 * n / len(rows):.0f}%)" if rows else "0"
        print(f"\ncom ao menos um defeito: {pct(len(any_ids))}  (auditoria: 318/660, 48%)")
        print(f"graves: {pct(len(severe_ids))}  (auditoria: 117/660, 18%; "
              "ver notas no docstring)")
        if allowed_severe:
            print(f"graves aprovados (--allow-severe): {len(allowed_severe)}")
        print(f"\nquestões graves ({len(severe_ids)}):")
        for row_id in severe_ids:
            keys = ",".join(k for k in per_row[row_id] if k in SEVERE_KEYS)
            mark = " [aprovado]" if is_allowed(row_id, allowed) else ""
            print(f"  {row_id}  [{keys}]{mark}")
        print("\nGATE: " + ("OK — nenhum grave bloqueante" if not blocking
                            else f"FALHOU — {len(blocking)} grave(s) bloqueante(s)"))
    return 1 if blocking else 0


if __name__ == "__main__":
    sys.exit(main())
