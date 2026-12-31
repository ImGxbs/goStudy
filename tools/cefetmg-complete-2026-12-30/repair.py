#!/usr/bin/env python3
"""
Repair CEFET-MG formatting text/math in rows.jsonl.

Run (PDF geometry/text validation needs PyMuPDF):
    ~/workspace/study-platform/.venv-pdf/bin/python \
        tools/cefetmg-complete-2026-12-30/repair.py

Without PyMuPDF the text repair still runs; geometry validation and the
dynamic 2026 first-line restoration are reported as skipped and the
hardcoded 2026 prefixes are used instead.

Notation: reassembled fractions are written as \\frac{num}{den}.  The app
renderer (apps/mobile/src/services/math-logic.ts) parses \\frac/\\dfrac/
\\tfrac outside dollars into a stacked fraction with a horizontal bar --
the school notation -- and also stacks simple a/b in math context.
The encoded seed chunks expose no readable fraction examples, so the
renderer is the authority.  Units/dates/URLs/prose slashes (km/h, m/s,
graxa/gordura) are deliberately not converted.

Preserved exactly: row order/length, externalIds, keys, annulled and
double-answer extras, subjects, figure markdown references.
Only rows-repaired.jsonl and repair-report.md are written, next to this
script.  content/, figures and app code are never touched.
"""

import json
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIRROR_PDFS = HERE.parent / "figure-rescue-2026-12-25-enem-encceja-cefet" / "pdfs"
ROWS_IN = HERE / "rows.jsonl"
ROWS_OUT = HERE / "rows-repaired.jsonl"
REPORT_OUT = HERE / "repair-report.md"

FIG_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
URL_RE = re.compile(r"<https?://[^>\s]+>|https?://[^\s)]+")
SUP = str.maketrans("0123456789-", "⁰¹²³⁴⁵⁶⁷⁸⁹⁻")
MATH_SUBJECTS = {"matematica", "ciencias", "fisica", "quimica", "biologia"}


def qid(row):
    m = re.search(r"-(\d{4})-q(\d+)", row[1])
    return int(m.group(1)), int(m.group(2))


def qlabel(year, num):
    return f"{year}Q{num}"


def mathlike(row):
    year, num = qid(row)
    if row[11] in MATH_SUBJECTS:
        return True
    if year == 2022 and num >= 22:  # stored as portugues, content is math/science
        return True
    return bool(re.search(r"[=<>√π∈≤≥]|\b[xyz]\b.*[+\-–]", row[3]))


def strip_figs_urls(text):
    return URL_RE.sub("URL", FIG_RE.sub("FIG", text))


# ---------------------------------------------------------------- detector
def _short_math_line(line):
    s = line.strip().strip("*")
    if not s or len(s) > 24 or s.startswith("|"):
        return False
    if re.match(r"^(I{1,3}|IV|V)[\s.–-]", s):
        return False
    if not re.search(r"[0-9√π]", s):
        return False
    return bool(re.fullmatch(r"[-+–0-9√πa-zA-Z*.,() ]+", s))


def detect(row):
    """Calibrated detector mirroring the audit classes (questions affected)."""
    year, num = qid(row)
    prompt, options = row[3], row[5][:4]
    fields = [prompt] + options
    plain = [strip_figs_urls(t) for t in fields]
    joined = "\n".join(plain)
    ml = mathlike(row)
    out = {}

    out["alt_internal_break"] = any(
        "\n" in t.replace("FIG", "").strip()
        and not t.strip().startswith("|") for t in plain[1:]
    )

    frac = False
    for fi, t in enumerate(plain):
        lines = t.split("\n")
        for a, b in zip(lines, lines[1:]):
            if _short_math_line(a) and _short_math_line(b):
                # Pure number sequences in a prompt are tables/axes/labels;
                # dismantled fractions live in options or carry operators.
                if fi > 0 or re.search(r"[+\-–=<>√]|[a-zA-Z]\d|\d[a-zA-Z]", a + b):
                    frac = True
        if re.search(r"(?<=[ =\(])(\d+|√\d+|\*?[a-z]\*?)\n(\d+|[a-z])(?![0-9]|,[0-9])(?=[\s,.;:!?)\]]|$)", t):
            frac = True
        if fi > 0 and re.search(r"\n\.\n\d+", t):
            frac = True
    out["fraction_dismantled_lines"] = frac and ml

    out["n_space_n_fraction"] = bool(
        (row[11] in MATH_SUBJECTS or (year == 2022 and num >= 22))
        and re.search(r"(?<![\d.,])\b[1-9] [1-9]\b(?![\d.,])", joined)
    )

    slash = False
    for m in re.finditer(r"(?<![\w/])([A-Za-z0-9]+(?:,[0-9]+)?)/([A-Za-z0-9]+(?:,[0-9]+)?)(?![\w/])", joined):
        a, b = m.group(1), m.group(2)
        if (a, b) in {("km", "h"), ("m", "s"), ("g", "cm"), ("gotas", "minuto"),
                      ("J", "kg"), ("kg", "K"), ("min", "km"), ("4min", "km"),
                      ("3min", "km")}:
            continue
        if a in {"jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago",
                 "set", "out", "nov", "dez"} and re.fullmatch(r"\d{2}", b):
            continue  # month/year
        if "," in a or (b.isalpha() and len(b) > 3):
            continue  # broken URL / prose slash
        if a.isalpha() and b.isalpha() and len(a) > 1 and len(b) > 1:
            continue  # prose slash
        if re.fullmatch(r"\d{1,2}", a) and re.fullmatch(r"\d{1,2}|\d{4}", b):
            continue  # date-like
        slash = True
    out["a_slash_b_fraction"] = slash and (
        row[11] in MATH_SUBJECTS or (year == 2022 and num >= 22))

    plines = [l for l in prompt.split("\n") if l.strip()]
    # Calibrated 2026-12-30 (v3): URL continuations, chart/list labels,
    # verse/dialogue short lines and the broken-\\frac escape (own class
    # below) are not mid-sentence breaks.
    out["mid_sentence_break"] = any(
        len(a.strip()) > 25 and re.match(r"[a-zà-ú]", b.strip())
        and "\\frac{" not in a and not a.strip().startswith("[")
        and not b.strip().startswith(("por ", "rac{", "a partir de", "- "))
        and not re.match(r"(I{1,3}|IV|V|\d+)[\s.–-]", b.strip())
        and "http" not in a and "www." not in a
        and not re.search(r"\.(com|br|org|net|gov)(\.br)?[/>\s]*$", a.strip())
        and not (a.strip().startswith("**") and a.strip().endswith("**"))
        and not (len(a.strip()) <= 55 and len(b.strip()) <= 55
                 and a.strip().endswith((",", ";")))
        and not re.search(r"[.!?:;”\"]\s*$", a.rstrip())
        for a, b in zip(plines, plines[1:])
    )
    out["broken_frac_escape"] = bool(
        re.search(r"[\n\x0c]rac\{", prompt)
        or any(re.search(r"[\n\x0c]rac\{", o) for o in options))
    out["emphasis_punct_only"] = bool(
        re.search(r"\*\*[:;,.!?]\*\*|(?<!\*)\*[:;,.!? ]\*(?!\*)|\*\*\s+\*\*|\*\*\*,\*\*\*", joined)
    )
    out["emphasis_fragmented"] = bool(
        re.search(r"(?<!\*)\*[^*\n]+\* \*[^*\n]+\*(?!\*)|\*\*[^*\n]+\*\* \*\*[^*\n]+\*\*", joined)
    )
    out["space_before_punct"] = bool(re.search(r" +[,.;:!?](?=[\s\"”)]|$)", joined))
    pstart = strip_figs_urls(prompt).strip()
    out["lower_start"] = bool(re.match(r"[a-zà-ú]", pstart))
    out["header_footer_2026"] = year == 2026 and bool(
        re.search(r"Cursos Técnicos CEFET-MG|\(\s*adaptado\) \d+\b", joined)
        or any(re.search(r"\n\d{1,2}\s*$", o) for o in options)
    )
    out["reals_IR_LR"] = bool(re.search(r"\b(IR|LR)\b", joined))
    lone = [l.strip() for l in prompt.split("\n")
            if re.fullmatch(r"(\*\*)?[A-Z](\*\*)?", l.strip())]
    out["figure_labels_leaked"] = (len(lone) >= 2 and bool(FIG_RE.search(prompt))) or len(lone) >= 4
    out["graphic_alt_empty"] = any(
        "ver figura da questão" in o and not FIG_RE.search(o) for o in options
    )
    cleaned = joined.replace("ℕ*", "").replace("ℝ*", "") \
                    .replace("(**)", "").replace("(*)", "").replace("[***]", "")
    singles = len(re.findall(r"(?<!\*)\*(?!\*)", cleaned))
    out["unbalanced_italic"] = singles % 2 == 1
    out["unbalanced_bold"] = cleaned.count("**") % 2 == 1
    out["glued_words"] = bool(re.search(
        r"paraÍndice|pelaOrganização|Saúde\(OMS\)|recémmortos|poéticoreflexivo|"
        r"\bquese\b|\d+oC\b", joined))
    out["table_dismantled_required"] = (
        (year, num) == (2014, 16) and "1ª carta" in prompt
        and "|" not in prompt and "·" not in prompt  # v2 middle-dot table
    ) or (
        (year, num) == (2024, 24) and "PRODUTO\nPREÇO" in prompt
    )
    out["hyphen_break"] = bool(re.search(r"[A-Za-zÀ-ú]-\n[A-Za-zÀ-ú]", joined))
    out["unit_exponent_glued"] = bool(re.search(r"\b(m3|cm2|m2)\b|\bcm 2\b", joined))
    out["qmark_quote_2026"] = year == 2026 and bool(
        re.search(r"\?[A-Za-zÀ-ú0-9]|[a-zà-ú0-9]\?(?=[.,;:)\]]| [a-zà-ú])",
                  joined.replace("[?]", ""))
    )
    out["exponent_flattened"] = bool(
        ml and re.search(r"\*[a-zA-Z]\*\d|\b[a-z][2-9](?=\s*[+\-–=<>)\]]|\s+(?:[+\-–=<>]|e\b)|$)", joined)
    )
    out["grave"] = bool(
        out["fraction_dismantled_lines"] or out["graphic_alt_empty"]
        or out["broken_frac_escape"]
        or out["figure_labels_leaked"] or out["header_footer_2026"]
        or out["table_dismantled_required"]
    )
    return out


CLASS_LABELS = [
    ("alt_internal_break", "Alternative internal line break"),
    ("fraction_dismantled_lines", "Fraction dismantled into lines"),
    ("n_space_n_fraction", "Fraction as 'number space number' (math/science)"),
    ("a_slash_b_fraction", "Inline slash fraction a/b (math, excl. units/dates/URLs)"),
    ("mid_sentence_break", "Mid-sentence line break (lowercase continuation)"),
    ("emphasis_punct_only", "Empty/punctuation-only emphasis"),
    ("emphasis_fragmented", "Fragmented adjacent emphasis spans"),
    ("space_before_punct", "Space before punctuation"),
    ("lower_start", "Prompt starts with lowercase fragment"),
    ("header_footer_2026", "Header/footer/page number leaked (2026)"),
    ("reals_IR_LR", "Reals/naturals as IR/LR"),
    ("figure_labels_leaked", "Figure labels leaked as lone lines"),
    ("graphic_alt_empty", "Empty graphic alternative placeholder"),
    ("unbalanced_italic", "Unbalanced italic"),
    ("unbalanced_bold", "Unbalanced bold"),
    ("glued_words", "Glued words (safe list)"),
    ("table_dismantled_required", "Required table dismantled (2014Q16/2024Q24)"),
    ("hyphen_break", "Line-break hyphen retained"),
    ("unit_exponent_glued", "Unit exponent glued (m3/cm 2)"),
    ("qmark_quote_2026", "? used as quote/dash/minus/root (2026)"),
    ("exponent_flattened", "Flattened variable exponent"),
    ("broken_frac_escape", "Broken \\frac escape (newline/formfeed + rac{)"),
    ("grave", "Grave (any of fraction/graphic/labels/header/table)"),
]


# ------------------------------------------------------------- protection
def protect(text):
    tokens = []

    def keep(m):
        tokens.append(m.group(0))
        return f"\ue000{len(tokens) - 1}\ue001"

    text = FIG_RE.sub(keep, text)
    text = URL_RE.sub(keep, text)
    return text, tokens


def restore(text, tokens):
    for i, tok in enumerate(tokens):
        text = text.replace(f"\ue000{i}\ue001", tok)
    return text


def figures_of(text):
    return FIG_RE.findall(text)


def set_option(old, new):
    """Full option replacement, preserving any figure markdown of the old."""
    figs = figures_of(old)
    if figs and not FIG_RE.search(new):
        if new.strip():
            return new.rstrip() + "\n\n" + "\n\n".join(figs)
        return "\n\n".join(figs)
    return new


def sub(pattern, repl, text, flags=0):
    return re.sub(pattern, repl, text, flags=flags)


# ------------------------------------------------------- generic cleanup
GLUED = [
    ("paraÍndice", "para Índice"),
    ("pelaOrganização", "pela Organização"),
    ("Saúde(OMS)", "Saúde (OMS)"),
    ("recémmortos", "recém-mortos"),
    ("poéticoreflexivo", "poético-reflexivo"),
    ("afirmar quese", "afirmar que se"),
    ("hal. science", "hal.science"),
    ("contos sele- Mário de Andrade cionados", "Mário de Andrade [recurso eletrônico]: contos selecionados"),
    ("[recurso eletrônico]:\nMário de Andrade\ncontos selecionados",
     "Mário de Andrade [recurso eletrônico]: contos selecionados"),
    ("[recurso eletrônico]: contos sele- Mário de Andrade cionados",
     "Mário de Andrade [recurso eletrônico]: contos selecionados"),
]


def remove_headers(text, year, is_option):
    text = sub(r"\n?\s*\d{1,2}\s+Cursos Técnicos CEFET-MG\s*\n?\s*2026\b", "\n", text)
    text = sub(r"\n?\s*Cursos Técnicos CEFET-MG\s+2026\b", "\n", text)
    text = sub(r"\n?\s*\d{1,2}\s+Cursos Técnicos CEFET-MG\b", "\n", text)
    text = sub(r"(\(adaptado\)) \d{1,2}\b", r"\1", text)
    if year == 2026 and is_option:
        text = sub(r"\n\d{1,2}\s*$", "", text)
        text = sub(r"\s\d{1,2}\s+Cursos Técnicos.*$", "", text, flags=re.S)
    # leaked next-question numbers in 2022 options / prompts
    text = sub(r"(\n\s*\*\*\d{1,2}\*\*)+\s*$", "", text)
    text = sub(r"\n\*\*\d{1,2}\*\*\n", "\n", text)
    return text


def fix_qmark(text):
    """2026 reconstructed copy: ? stands for quotes, travessao, minus, root.
    Math minus/root cases are handled by question overrides; here only the
    prose quote/dash rules that are unambiguous."""
    text = text.replace("[?]", "\ue010")
    text = sub(r"(?m)^\? ", "— ", text)                       # dialogue
    text = sub(r" \? ", " — ", text)                          # parenthetical dash
    text = sub(r"(?<=[\s:,(])\?(?=[A-Za-zÀ-ú])", "“", text)   # opening quote
    text = sub(r"(?m)^\?(?=[A-Za-zÀ-ú])", "“", text)
    text = sub(r"([a-zà-ú0-9])\?\?(?=[\s.,;:)\]]|$)", r"\1?”", text)
    text = sub(r"([a-zà-ú0-9])\?(?=[.,;:)\]])", r"\1”", text)  # closing quote
    text = sub(r"([.!])\?(?=\n|$)", r"\1”", text)
    text = sub(r"([a-zà-ú.!])\?(?= \()", r"\1”", text)
    text = sub(r"(\])\?(?=[.,;:])", r"\1”", text)
    text = sub(r"([a-zà-ú])\?(?= [a-zà-ú])", r"\1”", text)
    text = text.replace("\ue010", "[?]")
    return text


def fix_emphasis(text):
    text = text.replace("***,***", ",")
    text = text.replace("***.*", "**.")
    text = sub(r"(?<=\s)\*\*\*(?=[,.;])", "[***]", text)
    text = sub(r"\*\*([:;,.!?])\*\*", r"\1", text)
    text = sub(r"(?<!\*)\*([:;,.!?])\*(?!\*)", r"\1", text)
    text = sub(r"\*\*\s+\*\*", " ", text)
    text = sub(r"(?<!\*)\*\s+\*(?!\*)", " ", text)
    for _ in range(6):  # merge adjacent same-style spans
        new = sub(r"\*\*([^*\n]+)\*\* \*\*([^*\n]+)\*\*", r"**\1 \2**", text)
        new = sub(r"(?<!\*)\*([^*\n]+)\* \*([^*\n]+)\*(?!\*)", r"*\1 \2*", new)
        if new == text:
            break
        text = new
    # trailing ,;: belongs outside the emphasis
    text = sub(r"\*\*([^*\n]*[A-Za-zÀ-ú0-9])([,;:])\*\*", r"**\1**\2", text)
    text = sub(r"(?<!\*)\*([^*\n]*[A-Za-zÀ-ú0-9])([,;:])\*(?!\*)", r"*\1*\2", text)
    # stray opening marker at option start: a* < 0 -> *a* < 0
    text = sub(r"(?m)^([a-z])\*(?=[²³\s<>=])", r"*\1*", text)
    text = sub(r"\b4\*ac\*", "4*ac*", text)
    return text


def fix_sets_glued_units(text, ml, subject):
    for a, b in GLUED:
        text = text.replace(a, b)
    text = text.replace("*IR**", "ℝ*").replace("*IR*", "ℝ")
    if ml:
        text = sub(r"\bIR\b", "ℝ", text)
        text = sub(r"\bLR\b", "ℝ", text)
    text = sub(r"∈\s*IN\b", "∈ ℕ", text)
    text = sub(r"∈\s*N\s*I\s*\*", "∈ ℕ*", text)
    text = sub(r"∈\s*N(?=[\s/}])", "∈ ℕ", text)
    text = sub(r"(\d+)⁰", r"\1°", text)
    text = sub(r"(\d+)oC\b", r"\1 °C", text)
    text = sub(r"(\d+) 0 C\b", r"\1 °C", text)
    text = sub(r"(\d+) ºC\b", r"\1 °C", text)
    text = sub(r"\bcm 2\b", "cm²", text)
    text = sub(r"\bm3\b", "m³", text)
    text = sub(r"\bcm2\b", "cm²", text)
    text = sub(r"(\d,\d)m\b", r"\1 m", text)
    text = sub(r"(\d\.\d{3})g\b", r"\1 g", text)
    text = sub(r"(?<![\d.,])1cm\b", "1 cm", text)
    if subject in {"ciencias", "quimica", "biologia", "fisica"}:
        text = sub(r"\bSO2\b", "SO₂", text)
        text = sub(r"\bCO2\b", "CO₂", text)
        text = sub(r"\bH2O\b", "H₂O", text)
    text = sub(r"<u>(\d+)</u>", r"\1", text)  # table rule, not underline
    return text


def _frac(num, den):
    num = num.strip().strip("*").strip().rstrip(".").strip()
    den = den.strip().strip("*").strip()
    return "\\frac{" + num + "}{" + den + "}"


def fix_fractions(text, ml, is_option):
    if not (ml or is_option):
        return text
    if is_option and len(text) > 80:
        return text  # axis/climograph label dump, not a fraction
    text = sub(r"<u>([^<]{1,24})</u>\s*\n\s*([0-9]+(?:,[0-9]+)?)",
               lambda m: _frac(m.group(1), m.group(2)), text)
    if is_option:
        m = re.fullmatch(r"\s*(.{1,28}?)\s*\.\s*\n\s*(\d+)\s*\.?\s*", text, flags=re.S)
        if m and len(m.group(1).split()) <= 3:
            text = _frac(m.group(1), m.group(2))
    text = sub(r"([A-Za-z0-9√π²³⁴⁵⁶⁷⁸⁹*()+\-– ]{1,28}?)\n\.\n(\d+)",
               lambda m: _frac(m.group(1), m.group(2)), text)

    def token_frac(m):
        num, den = m.group(1), m.group(2)
        if re.fullmatch(r"[A-Z]", num.strip("*")) and den.isalpha():
            return m.group(0)  # figure labels, not a fraction
        return _frac(num, den)

    if is_option:
        text = sub(r"(?<![\w*.,])(\*?(?:\d+|√\d+|[a-zA-Z])\*?(?:[²³⁴⁵⁶⁷⁸⁹])?)\n(\d+|[a-z])(?![0-9]|,[0-9])(?=[\s,.;:!?)\]]|$)",
                   token_frac, text)
    else:
        # Prompt: only inline dismantled fractions (numerator mid-line).
        # Standalone token lines are tables/axes/labels, handled by
        # overrides where they really are fractions.
        text = sub(r"(?<=[ =\(])(\*?(?:\d+|√\d+|[a-zA-Z])\*?(?:[²³⁴⁵⁶⁷⁸⁹])?)\n(\d+|[a-z])(?![0-9]|,[0-9])(?=[\s,.;:!?)\]]|$)",
                   token_frac, text)
    # 'number space number' in prose math context
    text = sub(r"(?<![\d.,])\b([1-9]) ([1-9])\s+(da|do|das|dos|de|dessa|desse|falam)\b",
               lambda m: _frac(m.group(1), m.group(2)) + " " + m.group(3), text)
    # inline a/b where school notation is better (not units/dates/prose)
    def slash_frac(m):
        a, b = m.group(1), m.group(2)
        if (a, b) in {("km", "h"), ("m", "s"), ("g", "cm")}:
            return m.group(0)
        return _frac(a, b)

    if ml:
        text = sub(r"(?<![\w/])([A-Z])/([A-Z]|\d+(?:,\d+)?)(?![\w/])", slash_frac, text)
        text = sub(r"(?<![\w/])(\d+(?:,\d+)?)/([A-Z])(?![\w/])", slash_frac, text)
    return text


def fix_exponents(text, ml):
    text = sub(r"\*([a-zA-Z])\*([0-9])",
               lambda m: f"*{m.group(1)}*" + m.group(2).translate(SUP), text)
    if ml:
        text = sub(r"\b([a-z])([2-9])(?=\s*(?:[+\-–=<>)\]}]|\()|\s+(?:[+\-–=<>]|e\b|é\b)|$)",
                   lambda m: m.group(1) + m.group(2).translate(SUP), text)
    return text


def fix_spacing(text):
    text = sub(r" +([,.;:!?])(?=[\s\"”)]|$)", r"\1", text)
    text = sub(r"\( +", "(", text)
    text = sub(r" +\)", ")", text)
    text = sub(r"(\d) %", r"\1%", text)
    text = sub(r"[ \t]{2,}", " ", text)
    text = sub(r" +\n", "\n", text)
    return text


FUNC_WORDS = {"de", "da", "do", "das", "dos", "e", "a", "o", "em", "para",
              "com", "que", "ao", "à", "no", "na", "por", "se", "um", "uma"}


def reflow_prompt(text):
    # join paragraphs split mid-sentence across a page break
    blocks = text.split("\n\n")
    merged = []
    for block in blocks:
        if merged:
            prev = merged[-1].rstrip()
            last = re.search(r"([A-Za-zÀ-ú]+|,)\s*$", prev)
            nxt = block.lstrip()
            if (len(prev) > 40 and last and nxt and re.match(r"[A-Za-zÀ-ú]", nxt)
                    and not nxt.startswith(("|", "(", "*", "—", "-", "por "))
                    and not (prev.startswith("**") and prev.endswith("**"))
                    and (last.group(1) == "," or last.group(1).lower() in FUNC_WORDS
                         or re.match(r"[a-zà-ú]", nxt)
                         and not re.search(r"[.!?:;”\"]\s*$", prev))):
                merged[-1] = prev + " " + nxt
                continue
        merged.append(block)
    text = "\n\n".join(merged)

    lines = text.split("\n")
    out = []
    for line in lines:
        if out and line.strip() and out[-1].strip():
            prev, nxt = out[-1].rstrip(), line.lstrip()
            if (len(prev) > 25 and re.match(r"[a-zà-ú]", nxt)
                    and not re.search(r"[.!?:;]\s*$", prev)
                    and not prev.startswith("|") and not nxt.startswith("|")
                    and not re.match(r"^(I{1,3}|IV|V)[\s.–-]", nxt)):
                out[-1] = prev + " " + nxt
                continue
        out.append(line)
    return "\n".join(out)


def remove_lone_labels(text, has_fig):
    if not has_fig:
        return text
    lines = text.split("\n")
    lone = [i for i, l in enumerate(lines)
            if re.fullmatch(r"(\*\*)?[A-Za-z](\*\*)?", l.strip())]
    if len(lone) >= 2:
        drop = set(lone)
        lines = [l for i, l in enumerate(lines) if i not in drop]
    return "\n".join(lines)


def generic_cleanup(text, row, is_option):
    year, _ = qid(row)
    ml = mathlike(row)
    has_fig = bool(FIG_RE.search(text))
    text, tokens = protect(text)
    text = remove_headers(text, year, is_option)
    if year == 2026:
        text = fix_qmark(text)
    if not is_option:
        text = remove_lone_labels(text, has_fig)
    text = fix_emphasis(text)
    text = fix_sets_glued_units(text, ml, row[11])
    text = sub(r"([A-Za-zÀ-ú])-\n([a-zà-ú])", r"\1\2", text)  # hyphen join
    text = text.replace("FU-\nGIR", "FUGIR")
    text = fix_spacing(text)
    text = fix_fractions(text, ml, is_option)
    text = fix_exponents(text, ml)
    text = fix_emphasis(text)
    text = fix_spacing(text)
    if is_option:
        if "|" not in text:
            text = sub(r"\s*\n\s*", " ", text)
    else:
        text = reflow_prompt(text)
    text = sub(r"\n{3,}", "\n\n", text).strip()
    text = restore(text, tokens)
    # figure markdown on its own paragraph
    text = sub(r"([^\n]) (!\[)", r"\1\n\n\2", text)
    text = sub(r"([^\n])\n(!\[)", r"\1\n\n\2", text)
    text = sub(r"(\]\([^)]*\))\n([^\n])", r"\1\n\n\2", text)
    text = sub(r"\n{3,}", "\n\n", text).strip()
    return text


# ---------------------------------------------------- specific overrides
# Every entry below was validated against PDF text/geometry (native years:
# fraction-bar inventory + page renders for complex cases; 2026: PDF text
# layer + page renders, the scanned copy has no drawings).
MATH_OVERRIDES = set()
TEXT_OVERRIDES = set()


def apply_specific(row, prompt, options):
    year, num = qid(row)
    yq = (year, num)

    def P(pattern, repl, flags=re.S):
        nonlocal prompt
        new = sub(pattern, repl, prompt, flags=flags)
        if new != prompt:
            prompt = new
            return True
        return False

    def O(idx, new):
        options[idx] = set_option(options[idx], new)

    if yq == (2014, 16):
        prompt = (
            "Um grupo de alunos cria um jogo de cartas, em que cada uma apresenta uma "
            "operação com números racionais. O ganhador é aquele que obtiver um número "
            "inteiro como resultado da soma de suas cartas. Quatro jovens ao jogar "
            "receberam as seguintes cartas:\n\n"
            "|  | 1ª carta | 2ª carta |\n"
            "|---|---|---|\n"
            "| Maria | 1,333... + \\frac{4}{5} | 1,2 + \\frac{7}{3} |\n"
            "| Selton | 0,222... + \\frac{1}{5} | 0,3 + \\frac{1}{6} |\n"
            "| Tadeu | 1,111... + \\frac{3}{10} | 1,7 + \\frac{8}{9} |\n"
            "| Valentina | 0,666... + \\frac{7}{2} | 0,1 + \\frac{1}{2} |\n\n"
            "O vencedor do jogo foi"
        )
        MATH_OVERRIDES.add(yq)
    elif yq == (2014, 19):
        prompt = (
            "Simplificando a expressão\n\n"
            "[(16x⁶ – x²y⁴ – 48x⁵ + 3xy⁴) · "
            "\\frac{1}{(2x²y + xy²)(x² – 3x)}] ÷ "
            "(\\frac{y}{x} + \\frac{4x}{y})\n\nobtém-se"
        )
        O(2, "x² – y.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2014, 20):
        prompt = ("O conjunto solução *S*, em ℝ, da inequação:\n\n"
                  "–4 · (2x – 1) · \\frac{x}{3} – 1 > 0 é")
        O(1, "*S* = {*x* ∈ ℝ / \\frac{1}{2} < *x* < 3}.")
        O(3, "*S* = {*x* ∈ ℝ / *x* < \\frac{1}{2} ou *x* > 3}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2014, 27):
        P(r"\n\n\*b\*\n\n2\*b\*\n", "\n\n", flags=0)
        P(r"(O segmento MP[^\n]*\n)\n√5\n\*b\*\n", r"\1", flags=0)
        O(0, "\\frac{b√5}{5}."); O(1, "\\frac{b√5}{3}.")
        O(2, "\\frac{2b√5}{3}."); O(3, "\\frac{3b√5}{5}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 18):
        prompt = ("O valor da expressão numérica "
                  "\\frac{(1,25)⁻² + 4 × 5⁻¹}{(0,999...)² – 2(–10)⁻¹} é igual a")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 20):
        prompt = ("Sendo y = \\frac{4¹⁰ · 8⁻³ · 16⁻²}{32}, "
                  "a metade do valor de y vale")
        for i, e in enumerate(["⁻³", "⁻⁴", "⁻⁵", "⁻⁶"]):
            O(i, "2" + e)
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 21):
        prompt = ("Sendo *a* = –*x*, *b* = \\frac{x}{2} e *c* = 2*x*, a expressão "
                  "a²b + abc + ab² escrita em função de x é igual a")
        O(0, "–\\frac{5}{4}x³"); O(1, "–\\frac{3}{4}x³")
        O(2, "\\frac{1}{3}x³"); O(3, "\\frac{1}{2}x³")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 22):
        O(0, "–x + \\frac{9}{4}"); O(1, "–\\frac{x}{3} – 1")
        O(2, "–\\frac{3x – 3}{2}"); O(3, "–\\frac{2x + 9}{6}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 28):
        prompt = ("Simplificando a fração algébrica "
                  "\\frac{x² – y² + 2x + 2y}{x² – y²}, sendo x e y números reais, "
                  "tais que x + y ≠ 0 e x – y = 4, obtém-se o valor")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 38):
        P(r"(características dos constituintes)\n.*?\n(A sequência correta)", r"\1\n\n\2")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2015, 40):
        P(r"\*\*Experimentos\*\*.*?\n\n(A análise desses dados)",
          "| Experimento | S₈ (g) | O₂ (g) | H₂O (g) | H₂SO₄ (g) |\n"
          "|---|---|---|---|---|\n"
          "| I | 0,32 | 0,48 | **X** | 0,98 |\n"
          "| II | 1,28 | **Y** | 0,72 | **Z** |\n\n"
          r"\1")
        MATH_OVERRIDES.add(yq)
    elif yq == (2015, 50):
        P(r"(classe social no Brasil\.)\n.*?\n(Fonte:)", r"\1\n\n\2")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2016, 16):
        prompt = ("Se M = \\frac{(3² + 5²)² – (3² – 5²)²}{(3²5²)²}, "
                  "então o valor de M é")
        O(2, "\\frac{2}{15}."); O(3, "\\frac{4}{225}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2016, 26):
        P(r"X = \{x∈IN / x é múltiplo de 3\} e Y = \{y∈Z / y é divisor de 84\}",
          "X = {x ∈ ℕ / x é múltiplo de 3} e Y = {y ∈ ℤ / y é divisor de 84}", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2016, 22):
        O(0, "√(r₂² – r₁²)."); O(1, "√(4r₂² + 2r₁²).")
        O(2, "√(5r₂² + 3r₁²)."); O(3, "√(3r₂² – 2r₁²).")
        MATH_OVERRIDES.add(yq)
    elif yq == (2016, 29):
        P(r"área igual a L² \.\n2\n\n2L\n\nL\n",
          "área igual a \\frac{L²}{2}.\n\n", flags=0)
        O(0, "\\frac{L²}{2}."); O(1, "\\frac{√2L²}{4}.")
        O(2, "\\frac{3L²}{8}."); O(3, "\\frac{3√2L²}{16}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2016, 30):
        prompt = ("Os valores de x e y ∈ ℝ* que satisfazem ao sistema\n\n"
                  "{ \\frac{2}{x} – \\frac{2}{y} = –\\frac{8}{xy}\n"
                  "{ \\frac{1}{x} + \\frac{1}{y} = –\\frac{1}{2xy}\n\n"
                  ", são tais que")
        # option D carries a stray figure reference in the seed; keep it
        # (figure refs are preserved exactly), only clean its text.
        MATH_OVERRIDES.add(yq)
    elif yq == (2016, 39):
        prompt = sub(r"C₂H₄\n\+\nH₂\n→\nC₂H₆\n\(28 g\)\n\(2 g\)\n\(30g\)",
                     "C₂H₄ + H₂ → C₂H₆\n(28 g) (2 g) (30 g)", prompt)
        TEXT_OVERRIDES.add(yq)
    elif yq == (2016, 40):
        prompt = sub(r"^\( \).*?para falso\.",
                     "Sobre as propriedades do íon sulfeto S²⁻, marque (**V**) para "
                     "verdadeiro ou (**F**) para falso.", prompt, flags=re.S)
        TEXT_OVERRIDES.add(yq)
    elif yq == (2017, 16):
        prompt = ("Seja *x* um número inteiro, 0 < x ≤ 60 e o conjunto "
                  "A = {K ∈ ℕ* / K = \\frac{60}{x}}. Nessas condições, o número "
                  "máximo de elementos do conjunto A é")
        MATH_OVERRIDES.add(yq)
    elif yq == (2017, 17):
        prompt = ("Simplificando a expressão "
                  "\\frac{a⁴ + b⁴ + ab³ + a³b + ab² + a²b}{a² – b²}, a ≠ b, obtém-se:")
        MATH_OVERRIDES.add(yq)
    elif yq == (2017, 21):
        prompt = ("Um Quadrado Perfeito é um número inteiro que pode ser escrito como "
                  "quadrado de outro número inteiro. Para que o número "
                  "M = \\frac{45864}{360}y seja um quadrado perfeito, o menor valor "
                  "de y, y ∈ ℕ* é")
        MATH_OVERRIDES.add(yq)
    elif yq == (2017, 25):
        P(r"\*IMC\* = \*P\*\n\*H²\*", "*IMC* = \\frac{P}{H²}", flags=0)
        P(r"\*\*Resultado\*\*\n\*\*Situação\*\*\n.*?\n(Disponível em:)",
          "| Resultado | Situação |\n|---|---|\n"
          "| Abaixo de 17 | Muito abaixo do peso |\n"
          "| Entre 17 e 18,49 | Abaixo do peso |\n"
          "| Entre 18,5 e 24,99 | Peso normal |\n"
          "| Entre 25 e 29,99 | Acima do peso |\n"
          "| Entre 30 e 34,99 | Obesidade I |\n"
          "| Entre 35 e 39,99 | Obesidade II (severa) |\n"
          "| Acima de 40 | Obesidade III (mórbida) |\n\n" + r"\1")
        MATH_OVERRIDES.add(yq)
    elif yq == (2017, 26):
        O(0, "\\frac{√3}{256}."); O(1, "\\frac{√3}{512}.")
        O(2, "\\frac{√3}{768}."); O(3, "\\frac{√3}{1024}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2017, 34):
        O(1, "*TA*, *TB* e *TC* tornam-se iguais.")
        O(3, "*TA* aumenta, *TB* diminui e *TC* aumenta.")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2017, 39):
        P(r"\*\*Massa de óxido\*\*.*?\n\n(Com base na lei de Lavoisier)",
          "| Experimento | Massa de óxido de cálcio (g) | Massa de gás carbônico (g) | Massa de carbonato de cálcio (g) |\n"
          "|---|---|---|---|\n"
          "| I | 5,6 | X | 10,0 |\n"
          "| II | Y | 22,0 | 50,0 |\n"
          "| III | 56,0 | 44,0 | Z |\n\n" + r"\1")
        O(0, "\\frac{Y}{X} = 5"); O(1, "X · Y < Z")
        O(2, "\\frac{Z}{5,6} = X · 3,5")
        O(3, "\\frac{56}{Y} · \\frac{22}{44} = 1")
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 17):
        prompt = ("O valor da expressão \\frac{9⁸ – 9⁶ – 9² + 1}{80}, "
                  "decomposto em fatores primos, é igual a")
        O(0, "3² · 5³ · 10¹."); O(1, "2⁵ · 5 · 7³ · 10¹.")
        O(2, "2⁴ · 5 · 7 · 13 · 73."); O(3, "2³ · 3 · 13 · 5³ · 73.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 20):
        prompt = ("A seguinte expressão algébrica\n\n"
                  "(8a⁴ – 2a²b² + 6ab² – 24a³) · "
                  "\\frac{ab}{(4a²b + 2ab²) · (a² – 3a)} é equivalente a")
        O(0, "\\frac{b}{2a + b}."); O(1, "b – 2a.")
        O(2, "\\frac{b}{2a – b}."); O(3, "2a – b.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 22):
        P(r"\n\ny\n\n(Se A₁)", r"\n\n\1", flags=0)
        P(r"a razão A1 vale A₂", "a razão \\frac{A₁}{A₂} vale", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 23):
        O(2, "q = \\frac{180° + α + β}{2}")
        O(3, "q = \\frac{180° – α – β}{2}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 28):
        prompt = ("Se *a* e *b* são constantes reais tais que "
                  "\\frac{2x – 1}{x² – 2x} = \\frac{a}{x} + \\frac{b}{x – 2}, com "
                  "x ≠ 0 e x ≠ 2; então, *b – a* é igual a")
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 29):
        P(r"f\(x\) = x² 4 – 2x", "f(x) = \\frac{x²}{4} – 2x", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2018, 30):
        P(r"representado \^ na figura", "representado na figura", flags=0)
        P(r"arco \*VFE\* , em cm, é \(", "arco *VFE*, em cm, é", flags=0)
        O(0, "\\frac{π√5}{3}."); O(1, "\\frac{2π√5}{3}.")
        O(2, "\\frac{π√5}{6}."); O(3, "2π.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2019, 16):
        prompt = ("Considere a expressão M = "
                  "\\frac{x⁵y + 2x⁴y² + x³y³}{x³ + x³y + x²y}.\n\n"
                  "Se x + y = –3 e xy = 4, então o valor numérico de M é")
        MATH_OVERRIDES.add(yq)
    elif yq == (2019, 19):
        P(r"\n\nabaixo\.\n\nSituação 1\n\n\*\*B\*\*\n\*\*C\*\*\n\nSituação 2\n",
          " abaixo.\n\n", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2019, 20):
        O(0, "\\frac{q + α}{2}."); O(1, "\\frac{q + α}{4}.")
        O(2, "\\frac{90 – (q + α)}{2}."); O(3, "\\frac{90 – (q + α)}{4}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2019, 22):
        P(r"\*\*Creme de leite\*\*\n\nEmbalagem Volume \(ml\) Valor \(R\$\)\n.*?\n\n(De acordo com esse quadro)",
          "**Creme de leite**\n\n"
          "| Embalagem | Volume (ml) | Valor (R$) |\n|---|---|---|\n"
          "| I | 200 | 3,80 |\n| II | 300 | 5,20 |\n"
          "| III | 500 | 7,80 |\n| IV | 800 | 11,20 |\n\n" + r"\1")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2019, 23):
        prompt = ("O valor da expressão "
                  "\\frac{(\\frac{1}{0,1666...})⁻¹ – 0,5}"
                  "{(–\\frac{3}{2})² – 3(\\frac{2}{∜81})²} é igual a")
        O(0, "–\\frac{2}{3}."); O(1, "–\\frac{4}{11}.")
        O(2, "\\frac{2}{51}."); O(3, "\\frac{4}{43}.")
        MATH_OVERRIDES.add(yq)
    elif yq == (2019, 25):
        O(0, "\\frac{3l²}{2}."); O(1, "l²(1 + \\frac{√3}{4}).")
        O(2, "l²(1 + √3)."); O(3, "3l².")
        MATH_OVERRIDES.add(yq)
    elif yq == (2020, 16):
        P(r"Sejam Z e Q, respectivamente, os conjuntos dos números inteiros e racionais, o número que \*\*NÃO\*\* pertence ao conjunto \(Z ∪ Q\) – \(Z ∩ Q\) é",
          "Sejam ℤ e ℚ, respectivamente, os conjuntos dos números inteiros e racionais, o número que **NÃO** pertence ao conjunto (ℤ ∪ ℚ) – (ℤ ∩ ℚ) é", flags=0)
        O(2, "–\\frac{7}{5}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2020, 24):
        P(r"\*\*Conceito\*\* \*\*Intervalo da nota\*\*\n.*?\n\n(O sistema online)",
          "| Conceito | Intervalo da nota |\n|---|---|\n"
          "| Insatisfatório | 0 ≤ N ≤ 3 |\n| Regular | 3 < N ≤ 6 |\n"
          "| Bom | 6 < N ≤ 8 |\n| Ótimo | 8 < N ≤ 10 |\n\n" + r"\1")
        P(r"N₁ N₂ N₃ N₄\n<u>4</u>\n<u>7</u>\n<u>9</u> <u>8</u>",
          "| N₁ | N₂ | N₃ | N₄ |\n|---|---|---|---|\n| 4 | 7 | 9 | 8 |", flags=0)
        TEXT_OVERRIDES.add(yq)
    elif yq == (2020, 26):
        P(r"^\(\n", "", flags=0)
        O(0, "\\frac{l²(π – 2)}{4}"); O(1, "\\frac{l²(π – 1)}{4}")
        O(2, "\\frac{l²(π – 1)}{2}"); O(3, "\\frac{l²(2π – 1)}{2}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2020, 29):
        prompt = prompt.replace("3pr²", "3πr²").replace("12pR²", "12πR²") \
                       .replace("3 084p m³", "3 084π m³")
        MATH_OVERRIDES.add(yq)
    elif yq == (2022, 7):
        O(0, "**irônico**, ao criticar o filho e a mãe por terem forjado um parente inglês para justificar o nome.")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2022, 31):
        P(r"\*F= G ∙ Mm\*\n\*d²\*", "*F* = G · \\frac{Mm}{d²}", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2022, 38):
        O(0, "(R – r)√2"); O(1, "(R + r)√2")
        O(2, "√2 (R – r)"); O(3, "√2 (R + r)")
        MATH_OVERRIDES.add(yq)
    elif yq == (2022, 39):
        P(r"relação \*d\* = \*m\* \*v\* ,", "relação *d* = \\frac{m}{v},", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2022, 40):
        P(r"\*\*Amostra Água\*\*\n\*\*Hidrogênio Oxigênio\*\*\nI\n27 gramas x gramas y gramas\nII\nz gramas w gramas 56 gramas",
          "| Amostra | Água | Hidrogênio | Oxigênio |\n|---|---|---|---|\n"
          "| I | 27 gramas | x gramas | y gramas |\n"
          "| II | z gramas | w gramas | 56 gramas |", flags=0)
        TEXT_OVERRIDES.add(yq)
    elif yq == (2023, 21):
        prompt = ("Considere a expressão *M* = "
                  "\\frac{x³ + 3x² – (x – 2)(x + 2) – 4}{x³ + 4x² + 4x}; sendo "
                  "*x* ≠ 0 e *x* ≠ –2. Nessas condições, *M* é equivalente a")
        O(0, "*x*"); O(1, "\\frac{x}{x + 2}")
        O(2, "\\frac{2}{x}"); O(3, "\\frac{2}{x + 2}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2023, 25):
        prompt = ("Considere três variáveis *A*, *B*, *C* que assumem valores apenas do "
                  "conjunto {0,1,2,3} na expressão *T* = \\frac{A + B}{C}. Nessa expressão, "
                  "variáveis distintas representam números distintos. Assim, por exemplo, "
                  "se *A*=1, *B*=0 e *C*=3, então *T* = \\frac{1}{3}.\n\n"
                  "Dadas as condições acima, o total de possíveis valores diferentes para *T* é igual a")
        MATH_OVERRIDES.add(yq)
    elif yq == (2023, 27):
        P(r"Pulseira Colar Brinco\n.*?\n\n(Cada pessoa receberá)",
          "|  | Pulseira | Colar | Brinco |\n|---|---|---|---|\n"
          "| Carol | \\frac{3}{8} | \\frac{13}{24} | \\frac{1}{12} |\n"
          "| Lourdes | \\frac{1}{4} | \\frac{5}{12} | \\frac{1}{3} |\n"
          "| Ícaro | \\frac{1}{5} | \\frac{4}{15} | \\frac{8}{15} |\n\n" + r"\1")
        MATH_OVERRIDES.add(yq)
    elif yq == (2024, 17):
        P(r"3 × 10² \[\(\(3\+√5\)² – \(3 – √5\)²\]\n2³ × 3√5",
          "\\\\frac{3 × 10² [(3+√5)² – (3 – √5)²]}{2³ × 3√5}", flags=0)
        if "\\frac{3 × 10²" not in prompt:
            prompt = prompt.replace(
                "3 × 10² [(3+√5)² – (3 – √5)²]\n2³ × 3√5",
                "\\frac{3 × 10² [(3+√5)² – (3 – √5)²]}{2³ × 3√5}")
        MATH_OVERRIDES.add(yq)
    elif yq == (2024, 18):
        P(r"\(2¹⁶ – 2¹⁴\)²\n\*m\* =\n2²⁹ \+ 2²⁶",
          "*m* = \\frac{(2¹⁶ – 2¹⁴)²}{2²⁹ + 2²⁶}", flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2024, 19):
        P(r"(em tal figura\.)\n.*?\n(Após a realização)", r"\1\n\n\2")
        for i in range(4):
            O(i, "")  # axis labels only; figure markdown preserved by set_option
        TEXT_OVERRIDES.add(yq)
    elif yq == (2024, 24):
        P(r"PRODUTO\nPREÇO\nA\nR\$ 35,00\nB\nR\$ 20,00\nC\nR\$ 10,00\nD\nR\$ 35,00\nE\nR\$ 20,00\nF\nR\$ 10,00\nG\nR\$ 10,00\nH\nR\$ 35,00",
          "| PRODUTO | PREÇO |\n|---|---|\n"
          "| A | R$ 35,00 |\n| B | R$ 20,00 |\n| C | R$ 10,00 |\n| D | R$ 35,00 |\n"
          "| E | R$ 20,00 |\n| F | R$ 10,00 |\n| G | R$ 10,00 |\n| H | R$ 35,00 |",
          flags=0)
        MATH_OVERRIDES.add(yq)
    elif yq == (2024, 32):
        prompt = sub(r"\nGeografia\n", "\n", prompt)
        TEXT_OVERRIDES.add(yq)
    elif yq == (2024, 42):
        P(r"(camadas internas\.)\n.*?\n(Sobre o funcionamento)", r"\1\n\n\2")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2024, 46):
        prompt = prompt.replace("entre 2019 e 2021*", "entre 2019 e 2021 (*)")
        P(r"\*\*Consumo\*\* \*\*Tempo de Uso\*\* \*\*Consumo\*\*\n.*?\n\n(A estratégia que poderia)",
          "| Eletrodoméstico | Consumo médio (Watts) | Tempo de uso diário (horas) | Consumo diário (Wh) |\n"
          "|---|---|---|---|\n"
          "| Micro-ondas | 1000 | 0,25 | 250 |\n"
          "| Chuveiro elétrico | 4500 | 0,5 | 2250 |\n"
          "| Ferro de passar roupa | 1200 | 0,5 | 600 |\n"
          "| Máquina de lavar roupa | 500 | 1 | 500 |\n"
          "| Lâmpada incandescente (60W) | 60 | 3 | 180 |\n"
          "| Lâmpada LED (15W) | 15 | 4 | 60 |\n"
          "| Televisão LED | 50 | 10 | 500 |\n"
          "| Ar-condicionado | 1200 | 6 | 7200 |\n"
          "| Computador (desktop) | 150 | 6 | 900 |\n"
          "| Ventilador | 60 | 6 | 360 |\n"
          "| Geladeira | 150 | 24 | 3600 |\n\n" + r"\1")
        TEXT_OVERRIDES.add(yq)
    elif yq == (2025, 21):
        P(r"\*x⁹ y² – x³ y⁶\*\n\*m\* =\n\*x⁹ y² \+ 2x⁶ y⁴ \+ x³ y⁶\*",
          "*m* = \\frac{x⁹y² – x³y⁶}{x⁹y² + 2x⁶y⁴ + x³y⁶}", flags=0)
        MATH_OVERRIDES.add(yq)
    elif year == 2026:
        prompt, options = apply_specific_2026(num, prompt, options, O)
    return prompt, options


def apply_specific_2026(num, prompt, options, O):
    yq = (2026, num)
    if num == 1:
        prompt = sub(r"\(adaptado\) 5\n\ntrezentos e cinquenta\?,",
                     "(adaptado)\n\nNeste prefácio, a citação do verso "
                     "?Eu sou trezentos, sou trezentos e cinquenta?,", prompt)
        TEXT_OVERRIDES.add(yq)
    elif num in (3, 4):
        prompt = "Em carta a Carlos Drummond de Andrade, datada de 10 de " + prompt
        if num == 3:
            prompt = prompt.replace(
                "\n\nRoniere Menezes ressalta",
                "\n\nNo prefácio da obra Mário de Andrade: contos selecionados, "
                "Roniere Menezes ressalta")
        TEXT_OVERRIDES.add(yq)
    elif num == 16:
        prompt = prompt.replace("1,5×10 11 m", "1,5×10¹¹ m")
        O(0, "0,4 × 10³"); O(1, "0,4 × 10⁻³")
        O(2, "2,0 × 10³"); O(3, "2,0 × 10⁻³")
        MATH_OVERRIDES.add(yq)
    elif num == 17:
        prompt = ("Na expressão algébrica\n\n"
                  "M = \\frac{a⁶ – 2a³b³ + b⁶}{a⁶ – b⁶}\n\n"
                  "o valor numérico de M quando a = 2 e b = 3 é")
        O(0, "–\\frac{15}{29}"); O(1, "–\\frac{13}{47}")
        O(2, "–\\frac{19}{35}"); O(3, "–\\frac{11}{69}")
        MATH_OVERRIDES.add(yq)
    elif num == 18:
        prompt = ("Na figura, BC = CA = AD = DE e o ângulo BÂF mede 160°. "
                  "A medida de x + y, em grau, é")
        MATH_OVERRIDES.add(yq)
    elif num == 19:
        prompt = ("Na figura, os gráficos das funções f e g se interceptam nos "
                  "pontos A e B. Se ² – 7x + 10, é igual a")
        for i, v in enumerate(["–4", "–3", "–2", "–1"]):
            O(i, v)
        MATH_OVERRIDES.add(yq)
    elif num == 20:
        prompt = ("Luísa guardou, em um pote, 12 balas vermelhas e 36 azuis. Ela "
                  "consumiu \\frac{3}{4} das balas vermelhas e \\frac{1}{4} das "
                  "balas azuis.\n\nEm relação ao total de balas que sobrou no pote, "
                  "a porcentagem de balas vermelhas que restou é de")
        MATH_OVERRIDES.add(yq)
    elif num == 24:
        prompt = ("Uma equipe do CEFET-MG disputava uma competição acadêmica. "
                  "Em um " + prompt)
        O(3, "6")  # row held only the page number; sequence 3/4/5/6 in PDF
        MATH_OVERRIDES.add(yq)
    elif num == 27:
        prompt = sub(r"\nA\nB\nC\nD\n", "\n", prompt)
        O(0, "4 + 4√10 – √5 + 6√2"); O(1, "2√10 + 4√5 + 6√2")
        O(2, "√10 + 4√5 + 6√2"); O(3, "√10 + 6√5 + 6√2")
        MATH_OVERRIDES.add(yq)
    elif num == 28:
        prompt = prompt.replace("em cm 2 ,", "em cm²,")
        O(0, "200 – 100π"); O(1, "200 – 50π")
        O(2, "80 – 25π"); O(3, "80 – 20π")
        MATH_OVERRIDES.add(yq)
    elif num == 29:
        prompt = sub(r"\n32\s*$", "", prompt)
        O(0, "\\frac{32}{63}"); O(1, "\\frac{31}{63}")
        O(2, "\\frac{32}{64}"); O(3, "\\frac{31}{64}")
        MATH_OVERRIDES.add(yq)
    elif num == 30:
        prompt = sub(r"\nA B\nm\n2 0 0\n30 0\n\)\n\) 30 0\nO D C\n", "\n", prompt)
        prompt = sub(r"Dados:\n1 \? 3 1 3\nsen 30 0 = e cos 30 0 = 0 = , sen 60 0 = \?\n2 2 2 2",
                     "Dados: sen 30° = \\frac{1}{2}, cos 30° = \\frac{√3}{2}, "
                     "sen 60° = \\frac{√3}{2}, cos 60° = \\frac{1}{2}.", prompt)
        O(1, "\\frac{200√3}{3}"); O(2, "\\frac{400√3}{3}")
        MATH_OVERRIDES.add(yq)
    elif num == 37:
        prompt = prompt.replace("grandes quantidades de CO . Essas erupções aqueceram o planeta 2 e",
                                "grandes quantidades de CO₂. Essas erupções aqueceram o planeta e")
        TEXT_OVERRIDES.add(yq)
    elif num == 41:
        prompt = sub(r"IBGE\. \. Rio de\nCaracterísticas gerais dos domicílios e dos moradores 2022/ PNAD contínua Janeiro: IBGE, 2025\.",
                     "IBGE. Características gerais dos domicílios e dos moradores 2022 / "
                     "PNAD contínua. Rio de Janeiro: IBGE, 2025.", prompt)
        prompt = "Analise a figura.\n\n" + prompt
        O(1, "ampliação do comprometimento da renda com domicílio no país.")
        O(2, "cidades.")  # truncated in the source booklet itself; see report
        O(3, "diminuição do quantitativo de unidades domiciliares ao longo do tempo.")
        TEXT_OVERRIDES.add(yq)
    elif num == 42:
        prompt = ("Nas últimas décadas, principalmente após a crise financeira de 2008, "
                  "tornou-se evidente a limi" + prompt)
        TEXT_OVERRIDES.add(yq)
    elif num == 44:
        prompt = prompt.replace("* Em milhões de hectares. ** Milhões de cabeça de gado.",
                                "(*) Em milhões de hectares. (**) Milhões de cabeça de gado.")
        prompt = "Analise a figura.\n\n" + prompt
        TEXT_OVERRIDES.add(yq)
    elif num == 49:
        prompt = sub(r"\n60 Cursos Técnicos CEFET-MG\n2026\n\nque:",
                     "\n\nSobre os discursos relativos ao período colonial, é correto afirmar que:",
                     prompt)
        TEXT_OVERRIDES.add(yq)
    return prompt, options


# ------------------------------------------- 2026 first-line restoration
HARDCODED_PREFIXES = {
    17: ("Na expressão algébrica ", " "),  # also covered by override
    21: ("O gráfico apresenta tarifas de exportação de um produto aplicadas ", " "),
    22: ("Ana e Pedro moram no Distrito Federal. Cada um deles já visitou ", " "),
    23: ("Henrique carregava um saco de areia e colocou um terço dessa ", " "),
    24: ("Uma equipe do CEFET-MG disputava uma competição acadêmica. Em um ", " "),
    26: ("Arthur e Bernardo partem simultaneamente dos pontos A e B, ", " "),
    27: ("Na figura, ABCD é um quadrilátero inserido numa malha ", " "),
    28: ("Na figura, ABCD e MNPQ são quadrados e os pontos M, N, P e Q ", " "),
    29: ("Um tabuleiro de xadrez possui 64 casas (32 brancas e 32 pretas), ", " "),
    30: ("Marina observa um drone a partir de um ponto O. Inicialmente, ", " "),
}


def dynamic_2026_prefixes(rows):
    """First line dropped by extraction, recovered by aligning each row
    prompt against the PDF text layer (proto page).  Returns {} without
    PyMuPDF."""
    try:
        import pymupdf
    except Exception:
        return {}, "skipped (PyMuPDF unavailable)"
    proto_path = HERE / "proto-2026.json"
    pdf_path = HERE / "pdfs" / "prova-2026.pdf"
    if not proto_path.exists() or not pdf_path.exists():
        return {}, "skipped (proto-2026.json/prova-2026.pdf missing)"
    proto = json.loads(proto_path.read_text(encoding="utf-8"))
    page_of = {q["number"]: q["page"] for q in proto["questions"]}
    doc = pymupdf.open(pdf_path)
    prefixes = {}
    for row in rows:
        year, num = qid(row)
        if year != 2026 or num not in page_of:
            continue
        txt = doc[page_of[num] - 1].get_text()
        stem = re.split(r"\nA\)", txt)[0]
        stem_n = re.sub(r"\s+", " ", stem).strip()
        prompt_n = re.sub(r"\s+", " ", strip_figs_urls(row[3])).strip()
        idx = stem_n.find(prompt_n[:40])
        if idx <= 0:
            continue
        prefix = stem_n[:idx].strip()
        prefix = sub(r"^QUESTÃO \d+\s*", "", prefix)
        prefix = sub(r"^(MATEMÁTICA|GEOGRAFIA|HISTÓRIA|CIÊNCIAS|PORTUGUÊS)\s*", "", prefix)
        if not (3 <= len(prefix) <= 150):
            continue
        if "QUESTÃO" in prefix or "C)" in prefix or "D)" in prefix:
            continue
        starts_lower = bool(re.match(r"[a-zà-ú]", prompt_n))
        ends_func = bool(re.search(
            r"\b(de|da|do|das|dos|e|que|com|para|em|a|o|ao|à|,)$", prefix))
        if not (starts_lower or ends_func or 16 <= num <= 44):
            continue
        joiner = "\n" if prefix.startswith("?") else " "
        if prefix.endswith("-"):
            prefix, joiner = prefix[:-1], ""
        prefixes[num] = (prefix + ("" if joiner == "\n" else ""), joiner)
    return prefixes, f"PDF text layer alignment ({len(prefixes)} prefixes)"


# --------------------------------------------------- geometry validation
def geometry_inventory():
    """Candidate fraction bars per year/question from PDF drawings.
    Periodic-table grids and table rules are known false positives; this
    inventory validates that overridden questions really contain bars,
    it does not by itself decide the rewrite."""
    try:
        import pymupdf
    except Exception:
        return {}, set(), "skipped (PyMuPDF unavailable)"
    bars_by_year = Counter()
    questions = set()
    for proto_path in sorted(HERE.glob("proto-*.json")):
        proto = json.loads(proto_path.read_text(encoding="utf-8"))
        year = proto.get("year")
        name = Path(proto.get("prova_pdf", "")).name
        pdf = next((b / name for b in (HERE / "pdfs", MIRROR_PDFS)
                    if (b / name).exists()), None)
        if not year or pdf is None:
            continue
        doc = pymupdf.open(pdf)
        current = None
        for page in doc:
            headers = []
            for block in page.get_text("blocks"):
                m = re.search(r"QUESTÃO\s+(\d+)", block[4])
                if m:
                    headers.append((block[1], int(m.group(1))))
            headers.sort()
            for drawing in page.get_drawings():
                r = drawing["rect"]
                if r.height < 2.5 and 7 <= r.width <= 220 and r.y0 > 40:
                    bars_by_year[year] += 1
                    q = current
                    for hy, hq in headers:
                        if hy <= r.y0:
                            q = hq
                    if q:
                        questions.add((year, q))
            if headers:
                current = headers[-1][1]
    return dict(bars_by_year), questions, "PyMuPDF drawing scan"


# ------------------------------------------------------------------ main
RESIDUALS = [
    "Graphic alternatives with no recoverable text/figure (placeholder kept): "
    "2016Q37-D (the key), 2017Q31-A/C, 2019Q24-A/C, 2019Q35-A/C/D, 2026Q44-B, 2026Q45-B. "
    "Figures were not touched, per scope.",
    "2026 has no figure markdown at all in the seed: figure-dependent stems "
    "(Q15 charge, Q18/Q19/Q21/Q26/Q27/Q28/Q29/Q30 geometry/graphs, Q31, Q33, Q35-Q44) "
    "keep their leaked label/data lines where removing them would destroy the only "
    "representation; they need figure crops in a later pack.",
    "2026 source booklet itself has blank/truncated glyphs: Q19 function definition "
    "('Se ² – 7x + 10, é igual a'), Q41-C ('cidades.'), Q44-B/Q45-B blank, Q45-C truncated, "
    "Q15-D truncated, Q36/Q37/Q40 option A/C truncated at page breaks. Not invented.",
    "2015Q26: vertices A-H leak and the figure was never cropped; labels kept, figure missing.",
    "2015Q34 mirror scheme labels, 2019Q24/Q35 graphic options partially as text, "
    "2023Q35 incomplete-by-design table (blanks are intentional), 2019Q42/2024Q36/2024Q44/"
    "2024Q46/2015Q49/2016Q14/2022Q33 table-like blocks beyond the two required tables: "
    "cleaned only where safe, not reconstructed as markdown.",
    "Base-text tail fragments at prompt start (2014Q50, 2016Q57, 2018Q12/Q54, 2022Q20, "
    "2024Q56/Q59) and 2026Q4/Q5/Q6/Q8 stem first lines that do not align deterministically "
    "against the PDF text layer: preserved, not capitalized/invented.",
    "2019Q20 angle glyphs kept as q/α as extracted (PDF text layer agrees; image check "
    "for theta was inconclusive). 2019Q27 missing relation symbol in 'AB CD' kept as-is. "
    "2022Q38 A/B read as (R ∓ r)√2 by consistency with C/D.",
    "Markdown tables: no table renderer was found in rich-text-logic.ts, so pipes may "
    "display literally until the app learns tables; required tables were still written "
    "as markdown per task scope.",
    "Verse/dialogue line breaks and list breaks are intentionally preserved; the "
    "mid-sentence detector may still flag some of them.",
    "Audit count discrepancies are definitional: audit 'n n' (80), a/b (24) and IR (15) "
    "include thousands separators, axis/table numbers, units, dates, URLs and prose "
    "slashes; the calibrated detector here excludes those, so before-counts differ "
    "from the audit while the true cases are repaired.",
]


def main():
    rows = [json.loads(line) for line in ROWS_IN.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(rows) == 660, len(rows)

    before = [detect(r) for r in rows]
    prefixes, prefix_status = dynamic_2026_prefixes(rows)
    for num, val in HARDCODED_PREFIXES.items():
        prefixes.setdefault(num, val)
    bars_by_year, geom_questions, geom_status = geometry_inventory()

    repaired = []
    changed_rows = prompt_changed = options_changed = 0
    math_changed = []
    for row in rows:
        year, num = qid(row)
        prompt, options = row[3], list(row[5][:4])
        prompt, options = apply_specific(row, prompt, options)
        if year == 2026 and num in prefixes and num not in (3, 4, 17, 18, 19, 20, 41, 42, 44):
            prefix, joiner = prefixes[num]
            if not prompt.startswith(prefix[:30]):
                prompt = prefix + joiner + prompt
        new_prompt = generic_cleanup(prompt, row, is_option=False)
        new_options = [generic_cleanup(o, row, is_option=True) for o in options]
        if new_prompt != row[3]:
            prompt_changed += 1
        if new_options != list(row[5][:4]):
            options_changed += 1
        if new_prompt != row[3] or new_options != list(row[5][:4]):
            changed_rows += 1
        if (year, num) in MATH_OVERRIDES or "\\frac{" in new_prompt + "".join(new_options):
            if "\\frac{" in new_prompt + "".join(new_options) and \
                    "\\frac{" not in row[3] + "".join(row[5][:4]):
                math_changed.append(qlabel(year, num))
        new_row = list(row)
        new_row[3] = new_prompt
        new_row[5] = new_options + list(row[5][4:])
        repaired.append(new_row)

    after = [detect(r) for r in repaired]

    # preservation checks
    assert [r[1] for r in repaired] == [r[1] for r in rows], "externalIds changed"
    assert [r[5][-1] for r in repaired] == [r[5][-1] for r in rows], "keys changed"
    assert [len(r) for r in repaired] == [len(r) for r in rows], "tuple lengths changed"
    assert [r[18:] for r in repaired] == [r[18:] for r in rows], "annulled/double extras changed"
    assert [(r[10], r[11]) for r in repaired] == [(r[10], r[11]) for r in rows], "year/subject changed"
    figs_before = [sorted(figures_of(r[3] + "\n".join(r[5][:4]))) for r in rows]
    figs_after = [sorted(figures_of(r[3] + "\n".join(r[5][:4]))) for r in repaired]
    assert figs_before == figs_after, "figure refs changed"
    total_figs = sum(len(f) for f in figs_before)
    assert all(r[3].strip() for r in repaired), "empty prompt"
    assert all(o.strip() for r in repaired for o in r[5][:4]), "empty option"

    with ROWS_OUT.open("w", encoding="utf-8") as fh:
        for r in repaired:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    def counts(det):
        return {key: sum(1 for d in det if d[key]) for key, _ in CLASS_LABELS}

    cb, ca = counts(before), counts(after)
    residual_examples = {}
    for key, _ in CLASS_LABELS:
        residual_examples[key] = [qlabel(*qid(r)) for r, d in zip(repaired, after) if d[key]][:25]

    geom_validated = sorted(qlabel(y, q) for (y, q) in MATH_OVERRIDES
                            if (y, q) in geom_questions)
    lines = []
    lines.append("# CEFET-MG formatting repair — report\n")
    lines.append("Input: `rows.jsonl` (660 seed tuples). Output: `rows-repaired.jsonl` "
                 "written by `repair.py`. `content/`, figures and app code untouched; "
                 "no push/build.\n")
    lines.append("## Notation decision\n")
    lines.append("Reassembled fractions use `\\frac{num}{den}`: the app renderer "
                 "(`math-logic.ts`) stacks `\\frac/\\dfrac/\\tfrac` with a horizontal bar "
                 "(school notation) and also stacks simple `a/b` in math context. The "
                 "encoded seed chunks expose no readable fraction examples, so the "
                 "renderer is the authority. Units/dates/URLs/prose slashes "
                 "(`km/h`, `m/s`, `graxa/gordura`) were not converted. Exponents use "
                 "Unicode superscripts (`x²`, `m³`, `10⁻³`); sets use `ℝ/ℕ/ℤ/ℚ`.\n")
    lines.append("## Detector before/after (questions affected, classes overlap)\n")
    lines.append("Own calibrated detector in `repair.py`, mirroring the audit classes. "
                 "Audit headline was 318/660 with a defect, 117/660 grave; audit "
                 "`n n`/`a/b`/`IR` counts include thousands separators, axis/table "
                 "numbers, units, dates and URLs, which this detector excludes.\n")
    lines.append("| Class | Before | After |")
    lines.append("|---|---:|---:|")
    for key, label in CLASS_LABELS:
        lines.append(f"| {label} | {cb[key]} | {ca[key]} |")
    lines.append("")
    lines.append(f"Rows changed: {changed_rows}/660 "
                 f"(prompt changed {prompt_changed}, options changed {options_changed}).\n")
    lines.append("## Preservation checks (asserted in repair.py)\n")
    lines.append(f"- 660 rows in/out, same order and tuple lengths.\n"
                 f"- externalIds unchanged; keys unchanged; annulled (6) and "
                 f"double-answer (1) extras unchanged.\n"
                 f"- Years/subjects unchanged (including 2022 math stored as portugues).\n"
                 f"- Figure markdown multiset unchanged per row; {total_figs} refs total.\n"
                 f"- No empty prompt/option.\n")
    lines.append("## Math validation\n")
    lines.append(f"- Geometry inventory: {geom_status}; candidate fraction bars by year: "
                 f"{dict(sorted(bars_by_year.items()))}. Periodic-table grids/table rules "
                 f"are known false positives and were excluded from rewrites.\n"
                 f"- Question-level math overrides: {len(MATH_OVERRIDES)} questions; "
                 f"{len(geom_validated)} of them contain candidate bars in the geometry "
                 f"inventory: {', '.join(geom_validated) if geom_validated else '(none — PyMuPDF skipped)'}.\n"
                 f"- Remaining overrides were validated against PDF text layer and page "
                 f"renders (small bars below the width threshold, e.g. 2016Q30 system; "
                 f"2026 scanned copy has no drawings).\n"
                 f"- 2026 first-line restoration: {prefix_status}; hardcoded prefixes "
                 f"used as fallback. Only deterministically aligned prefixes were prepended.\n"
                 f"- Questions gaining a `\\frac{{...}}` they did not have: "
                 f"{len(math_changed)} ({', '.join(math_changed)}).\n")
    lines.append("## Residual uncertain cases (explicit)\n")
    for item in RESIDUALS:
        lines.append(f"- {item}")
    lines.append("\nDetector residuals after repair (first 25 per class):\n")
    for key, label in CLASS_LABELS:
        if ca[key]:
            lines.append(f"- {label}: {ca[key]} — {', '.join(residual_examples[key])}"
                         + (" …" if ca[key] > 25 else ""))
    lines.append("\n## Reproduce\n")
    lines.append("```\n~/workspace/study-platform/.venv-pdf/bin/python "
                 "tools/cefetmg-complete-2026-12-30/repair.py\n```\n")
    REPORT_OUT.write_text("\n".join(lines), encoding="utf-8")

    print(f"rows={len(rows)} changed={changed_rows} prompt={prompt_changed} "
          f"options={options_changed} figs={total_figs}")
    print("before grave", cb["grave"], "after grave", ca["grave"])
    for key, label in CLASS_LABELS:
        print(f"{key}: {cb[key]} -> {ca[key]}")
    print("geometry:", geom_status, dict(sorted(bars_by_year.items())))
    print("2026 prefixes:", prefix_status)
    print("wrote", ROWS_OUT, REPORT_OUT)


if __name__ == "__main__":
    main()
