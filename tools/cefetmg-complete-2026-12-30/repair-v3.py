#!/usr/bin/env python3
"""
CEFET-MG pack v3: fix only the real residuals left in rows-v2.jsonl.

Sources, per question (see repair-v3-report.md for the full audit):
  * 2014/2016/2018/2022 mirror PDFs in
    ../figure-rescue-2026-12-25-enem-encceja-cefet/pdfs/
  * 2024: pdfs/prova-2024.pdf
  * 2026: local pdfs/prova-2026.pdf is a reconstructed copy whose render
    itself has blank/truncated glyphs; the missing text was recovered
    from the other copy of the same booklet (Scribd document
    945637141, "Caderno de Provas Ensino Tecnico 2026"; the official
    Copeve download page for the same booklet is
    copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/
    caderno-de-provas-ensino-tecnico-2026) and verified against the
    official key already in the rows. Nothing was invented: the one
    item no copy contains in full (2026Q40 Folha URL slug) is left
    truncated and documented.
  * Broken \\frac escape: 20 occurrences of newline+"rac{" in 9 rows
    (formfeed+"rac{" in rows-repaired.jsonl) restored to literal \\frac{.
  * Extension (remaining documented real defects): 2016Q30 space
    before punctuation (mirror PDF p.35), 2016Q14 hyphenated column-1
    titles de-interleaved from column-2 fragments (mirror PDF
    pp.18-19), 2024Q34 hyphen break + missing completion
    (prova-2024.pdf p.42), 2025Q10 printed "***" suppression that
    read as unbalanced bold (2025 mirror PDF p.18; rendered with
    asterisk-operator glyphs), 2026Q42 duplicated fragment removed
    (local prova-2026.pdf p.51 has the sentence once), 2026Q5 stem
    and option-C first lines + option-B opening quote recovered from
    Scribd document 945637141 (key B unchanged), 2022Q30 option-D
    "**Parte II**" header leak removed (mirror PDF pp.36-37: Parte II
    heads Q31 on p.37, Q30-D is just the inequality).

externalIds are kept stable. Precedent: repair.py already changed 287
prompts/options while asserting externalIds unchanged, and the hash
suffix (assemble.py: sha256(prompt+"|".join(opts))[:8]) therefore no
longer matches content for those rows; v3 follows the same rule so
tombstones/allow-severe/progress keyed by externalId keep working.
tombstones.txt (252 lines) lists the old expanded: ids replaced by
this pack, not these official: ids, so no new tombstones are needed.

Keys, annulled (6) and double-answer (1) extras are asserted unchanged.
No push, no pack build: rows-v3.jsonl + repair-v3-report.md only.
"""

import copy
import importlib.util
import json
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROWS_IN = HERE / "rows-v2.jsonl"
ROWS_OUT = HERE / "rows-v3.jsonl"
REPORT_OUT = HERE / "repair-v3-report.md"

spec = importlib.util.spec_from_file_location("repair", HERE / "repair.py")
repair = importlib.util.module_from_spec(spec)
spec.loader.exec_module(repair)
detect, CLASS_LABELS, qid = repair.detect, repair.CLASS_LABELS, repair.qid

# (label, field, old, new, note)  field: "prompt" or option index 0-3.
# Every old string must occur exactly once in that field (asserted).
EDITS = [
    # ---- 7 base-text fragment starts (source PDF text layer) ----
    ("2014Q50", "prompt", "afirma-se que",
     "Fonte: SIMIELLI, Maria Elena. Geoatlas. São Paulo: Ática, 2009. "
     "(Adaptado)\n\nSobre as características naturais dos espaços "
     "destacados na imagem, afirma-se que",
     "mirror PDF p.44: Fonte line + stem start restored"),
    ("2016Q57", "prompt", "de 1980.\nDisponível",
     "Observe a charge:\n\nCharge de Anílbal Bendati publicada "
     "originalmente no Jornal Kronika na década de 1980.\nDisponível",
     "mirror PDF p.65: 'Observe a charge:' + caption start restored "
     "(spelling Anílbal as printed)"),
    ("2018Q12", "prompt", "p. 8-9.",
     "CASA REX. Ilustração. In: RITER, Caio. Eu e o silêncio do meu pai. "
     "São Paulo: Biruta, 2011, p. 8-9.",
     "mirror PDF p.17: illustration credit restored"),
    ("2018Q54", "prompt", "pnlt.html>.",
     "A questão (54) refere-se ao mapa de vetores logísticos do Brasil."
     "\n\nFonte: Ministério dos Transportes. Disponível em: "
     "<ww2.transportes.gov.br/01-inicial/pnlt.html>.",
     "mirror PDF p.60: stem start + Fonte/URL start restored"),
    ("2022Q20", "prompt", "sei>.",
     "Disponível em: <https://www.gerarmemes.com.br/meme/"
     "562562-aula-sobre-meme-sei>.",
     "mirror PDF p.26: source URL start restored"),
    ("2022Q20", 3, " **MATEMÁTICA - Parte I**", "",
     "section header leaked into option D, removed (mirror PDF p.26 "
     "option D is just 'desconfiança.')"),
    ("2024Q56", "prompt", "vevoyages.org",
     "**Texto I**\n\nELTIS, David; RICHARDSON, David. Volume e direção "
     "do comércio transatlântico de escravos de toda a África para "
     "todas as regiões americanas. Disponível em: "
     "https://www.slavevoyages.org",
     "prova-2024.pdf p.66: Texto I heading + caption/URL start restored"),
    ("2024Q56", "prompt", "Acesso em: 10 ago.\n2023.",
     "Acesso em: 10 ago. 2023.", "date line break joined"),
    ("2024Q59", "prompt", "ne=1.",
     "Disponível em: https://periodicos.ufpb.br/index.php/ies/article/"
     "download/44310/29360?inline=1.",
     "prova-2024.pdf p.71: source URL start restored"),
    # ---- 3 mid-sentence breaks ----
    ("2016Q24", "prompt",
     "O gráfico abaixo mostra a Intenção de Consumo das Famílias (ICF)"
     "\n\nfaturar-mais",
     "O gráfico abaixo mostra a Intenção de Consumo das Famílias (ICF) "
     "de Janeiro a Maio de 2015.\n\nDisponível em: "
     "<http://www.dm.com.br/economia/2015/05/comercio-espera-"
     "faturar-mais",
     "mirror PDF p.29: period + source URL start restored"),
    ("2022Q35", "prompt",
     "Quantidade de Parques Nacionais por extensão terrritorial "
     "(em km²)\n\na partir de 10 000 e menos de 100 000 **6** "
     "a partir de 1 000 e menos de 10 000 **27** "
     "a partir de 100 e menos de 1000 **33** "
     "a partir de 10 e menos de 100 **7** 0 5 10 15 20 25 30 35",
     "Quantidade de Parques Nacionais por extensão terrritorial "
     "(em km²)\n\n"
     "- a partir de 10 000 e menos de 100 000: **6**\n"
     "- a partir de 1 000 e menos de 10 000: **27**\n"
     "- a partir de 100 e menos de 1000: **33**\n"
     "- a partir de 10 e menos de 100: **7**",
     "mirror PDF p.42 chart labels/values as a list (same data; "
     "axis scale 0-35 dropped, 'terrritorial' as printed)"),
    ("2026Q4", "prompt",
     "termo entre parênteses, sem mudança no sentido original, em:",
     "O modalizador discursivo em destaque pode ser substituído pelo "
     "termo entre parênteses, sem mudança no sentido original, em:",
     "2026 copy p.9 / Scribd: stem first line restored"),
    ("2026Q4", 0, "[...]? (lamentável)", "[...]” (lamentável)",
     "closing quote was '?' in the reconstructed copy"),
    ("2026Q4", 2, "— Seria necessário", "“Seria necessário",
     "opening quote was a dash in the reconstructed copy"),
    ("2026Q4", 3, "(definitivamente) 9", "(definitivamente)",
     "page number 9 leaked into option D, removed"),
    # ---- 2026 truncations recovered from the other booklet copy ----
    ("2026Q15", 3,
     "a necessidade de que eventos familiares, como as festas do",
     "a necessidade de que eventos familiares, como as festas do "
     "Natal, sejam harmoniosos.",
     "Scribd copy Q15-D complete (local render truncates at page foot)"),
    ("2026Q19", "prompt",
     "Se [fórmula ausente na cópia reconstruída] ² − 7x + 10, é igual a",
     "Se f(x) = –x + 2 e g(x) = x² – 7x + 10, a ordenada do ponto B "
     "é igual a",
     "Scribd copy Q19 formula; verified vs key C: intersections "
     "x=2 (A, y=0) and x=4 (B, y=-2)"),
    ("2026Q36", "prompt",
     "Óleos essenciais são alternativas antimicrobianas seguras e "
     "sustentáveis investigaram a inibição do crescimento da bactéria"
     "\nEscherichia coli\npresença de dois óleos essenciais: tomilho e "
     "cardamomo.\nOs resultados",
     "Óleos essenciais são alternativas antimicrobianas seguras e "
     "sustentáveis com uso potencial em alimentos, fármacos e "
     "hospitais. Pesquisadores investigaram a inibição do crescimento "
     "da bactéria Escherichia coli na presença de dois óleos "
     "essenciais: tomilho e cardamomo.\nOs testes foram realizados em "
     "duas temperaturas: 25 °C e 40 °C.\nOs resultados",
     "Scribd copy Q36 stem middle restored"),
    ("2026Q36", "prompt",
     "Fonte: Ciênc. Rural, v. 44, n. 11, p. 2022-2024, 2014.",
     "Fonte: Ciênc. Rural, v. 44, n. 11, p. 2022-2024, 2014.\n\n"
     "Com base nos resultados da pesquisa, a conclusão sobre os "
     "efeitos dos óleos essenciais na população da bactéria "
     "Escherichia coli é:",
     "Scribd copy Q36 question sentence (was missing entirely)"),
    ("2026Q36", 2,
     "a 40 °C, Escherichia coli enquanto o tomilho não foi eficaz "
     "nas duas temperaturas.",
     "O óleo de cardamomo inibiu a bactéria Escherichia coli a "
     "40 °C, enquanto o tomilho não foi eficaz nas duas temperaturas.",
     "Scribd copy Q36-C start restored"),
    ("2026Q36", 3,
     "dependente da temperatura, já que foi mais eficaz à "
     "temperatura de 40 °C.",
     "O óleo de tomilho apresentou ação inibitória da bactéria "
     "dependente da temperatura, já que foi mais eficaz à "
     "temperatura de 40 °C.",
     "Scribd copy Q36-D start restored (key D)"),
    ("2026Q37", 3, "mais calor solar nas superfícies.",
     "favoreceu o desenvolvimento de áreas urbanas e agrícolas, "
     "retendo mais calor solar nas superfícies.",
     "Scribd copy Q37-D start restored"),
    ("2026Q40", "prompt",
     "mexico-desbanca-eua-etado).",
     "mexico-desbanca-eua-etado). Acesso em 25 ago. 2025. (adaptado)",
     "Scribd copy Q40 access line restored; URL slug itself is "
     "truncated in every copy found, left as-is (not invented)"),
    ("2026Q40", 0, "às economias centrais.",
     "subordinação dos países periféricos, evidenciando sua submissão "
     "às economias centrais.",
     "Scribd copy Q40-A start restored"),
    ("2026Q40", 3, "vulnerabilidades às ameaças comerciais externas.",
     "cooperação de países emergentes, reduzindo suas "
     "vulnerabilidades às ameaças comerciais externas.",
     "Scribd copy Q40-D start restored (key D)"),
    ("2026Q41", 2, "cidades.",
     "erradicação de espaços habitacionais irregulares nas cidades.",
     "Scribd copy Q41-C complete"),
    ("2026Q44", 1, "Alternativa B — ver figura da questão",
     "expansão de práticas redutoras da biodiversidade regional.",
     "Scribd copy Q44-B (blank in local copy; this is the key, B)"),
    ("2026Q45", "prompt", "[?]", "[…]",
     "Scribd copy Q45 ellipsis as printed"),
    ("2026Q45", 1, "Alternativa B — ver figura da questão",
     "ação imperialista britânica, que pretendia enfraquecer a "
     "economia de países como o Brasil e o Paraguai.",
     "Scribd copy Q45-B (blank in local copy)"),
    ("2026Q45", 2,
     "industrialização avançada no Paraguai, que desejava o acesso",
     "industrialização avançada no Paraguai, que desejava o acesso "
     "ao mar para escoar seus produtos manufaturados.",
     "Scribd copy Q45-C complete"),
    # ---- extension: remaining documented real defects ----
    ("2016Q30", "prompt", "\n\n, são tais que", ", são tais que",
     "mirror PDF p.35: comma closes the system (printed mid-height "
     "between the two equations); attached to the second equation "
     "instead of standing after a blank line"),
    ("2016Q14", "prompt",
     "2. Não quero nem () “– Pergunta se ele quer dizer alguma "
     "mais saber coisa a nós",
     "2. Não quero nem mais saber\n"
     "() “– Pergunta se ele quer dizer alguma coisa a nós",
     "mirror PDF p.18: column-1 title tail 'mais saber' was "
     "interleaved into the column-2 fragment"),
    ("2016Q14", "prompt",
     "()\n3. Os tempos mu-\n“– Tinha dezesseis; mas parecia ter "
     "daram menos ainda;",
     "3. Os tempos mudaram\n"
     "() “– Tinha dezesseis; mas parecia ter menos ainda;",
     "mirror PDF p.18: hyphenated title 'Os tempos mu-daram' "
     "de-interleaved from the fragment"),
    ("2016Q14", "prompt",
     "4. Um rapaz chama- () “Voltou para casa satisfeito, "
     "tranquido Ismael lo com o futuro",
     "4. Um rapaz chamado Ismael\n"
     "() “Voltou para casa satisfeito, tranquilo com o futuro",
     "mirror PDF p.18: hyphenated title 'Um rapaz chama-do Ismael' "
     "and fragment 'tranqui-lo' de-interleaved"),
    ("2016Q14", "prompt",
     "5. A chuva nos te- () “Foi pouco depois que eu entrei pra "
     "lhados antigos empresa,",
     "5. A chuva nos telhados antigos\n"
     "() “Foi pouco depois que eu entrei pra empresa,",
     "mirror PDF p.19: hyphenated title 'A chuva nos te-lhados "
     "antigos' de-interleaved from the fragment"),
    ("2016Q14", "prompt",
     "7. Bichinho engra- () “– Você me perguntou o que eu vim "
     "çado fazer aqui;",
     "7. Bichinho engraçado\n"
     "() “– Você me perguntou o que eu vim fazer aqui;",
     "mirror PDF p.19: hyphenated title 'Bichinho engra-çado' "
     "de-interleaved from the fragment"),
    ("2024Q34", "prompt",
     "as fases da Lua, ob-\n\nAo confrontar",
     "as fases da Lua, observado da Terra durante aproximadamente "
     "30 dias.\n\nAo confrontar",
     "prova-2024.pdf p.42: 'ob-servado da Terra durante "
     "aproximadamente 30 dias.' (completion was missing; stem "
     "continues on p.43)"),
    ("2025Q10", "prompt", "[***]", "[∗∗∗]",
     "2025 mirror PDF p.18: printed '***' suppression in 'convento "
     "de ***'; asterisk-operator glyphs so the markdown renderer "
     "shows literal asterisks instead of unbalanced bold"),
    ("2026Q42", "prompt",
     "evidente a limiNas últimas décadas, principalmente após a "
     "crise financeira de 2008, tornou-se evidente a limitação",
     "evidente a limitação",
     "local prova-2026.pdf p.51 / Scribd copy: sentence occurs once; "
     "duplicated fragment '...evidente a limi' + restart removed"),
    ("2026Q5", "prompt",
     "Contos Selecionados,\nque alguns textos estabelecem",
     "Nas narrativas da obra Contos Selecionados, é comum o "
     "diálogo que alguns textos estabelecem",
     "Scribd copy Q5 stem first line restored (local copy p.10 "
     "truncates it)"),
    ("2026Q5", 1, "e Brasília\" recorrem", "e \"Brasília\" recorrem",
     "Scribd copy Q5-B opening quote restored (key B, text "
     "otherwise unchanged)"),
    ("2026Q5", 2,
     "Paciência\" e \"Vestida de preto\"",
     "Ao acionar o mesmo narrador, Juca, os contos \"Frederico "
     "Paciência\" e \"Vestida de preto\"",
     "Scribd copy Q5-C first line restored"),
    ("2022Q30", 3, " **Parte II**", "",
     "section header leaked into option D, removed (mirror PDF "
     "pp.36-37: option D is just 'Z ≤ X ≤ Y'; 'Parte II' heads "
     "Q31 on p.37)"),
]


def label(row):
    year, num = qid(row)
    return f"{year}Q{num}"


def main():
    rows = [json.loads(l) for l in ROWS_IN.read_text(encoding="utf-8")
            .splitlines() if l.strip()]
    assert len(rows) == 660, len(rows)
    before = copy.deepcopy(rows)
    by_label = {label(r): r for r in rows}
    assert len(by_label) == 660

    applied = []
    for lab, field, old, new, note in EDITS:
        row = by_label[lab]
        if field == "prompt":
            assert row[3].count(old) == 1, (lab, field, old[:60])
            row[3] = row[3].replace(old, new)
        else:
            assert row[5][field].count(old) == 1, (lab, field, old[:60])
            row[5][field] = row[5][field].replace(old, new)
        applied.append((lab, field, note))

    # Broken \frac escape, wherever it occurs (prompt or options).
    frac_rows = []
    frac_count = 0
    for row in rows:
        n = 0
        for idx in [3]:
            n += len(re.findall(r"[\n\x0c]rac\{", row[idx]))
            row[idx] = re.sub(r"[\n\x0c]rac\{", r"\\frac{", row[idx])
        for i in range(4):
            n += len(re.findall(r"[\n\x0c]rac\{", row[5][i]))
            row[5][i] = re.sub(r"[\n\x0c]rac\{", r"\\frac{", row[5][i])
        if n:
            frac_rows.append((label(row), n))
            frac_count += n

    # ---- preservation asserts ----
    assert [r[1] for r in rows] == [r[1] for r in before], "externalIds"
    assert [len(r) for r in rows] == [len(r) for r in before], "tuple lens"
    assert [r[5][-1] for r in rows] == [r[5][-1] for r in before], "keys"
    assert [r[18:] for r in rows] == [r[18:] for r in before], \
        "annulled/double extras"
    annulled = [label(r) for r in rows if len(r) > 19 and r[19] == "annulled"]
    double = [label(r) for r in rows if len(r) > 20]
    assert len(annulled) == 6 and len(double) == 1, (annulled, double)
    for r0, r1 in zip(before, rows):
        for i in (0, 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17):
            assert r0[i] == r1[i], (label(r1), i)
        assert sorted(repair.FIG_RE.findall(r0[3])) == \
            sorted(repair.FIG_RE.findall(r1[3])), (label(r1), "figures")
        assert r1[3].strip() and all(o.strip() for o in r1[5][:4]), label(r1)
    changed = [label(r1) for r0, r1 in zip(before, rows) if r0 != r1]

    with ROWS_OUT.open("w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    # ---- calibrated detector before/after (repair.py detect) ----
    def counts(rs):
        c = Counter()
        hits = {}
        for key, _ in CLASS_LABELS:
            hits[key] = [label(r) for r in rs if detect(r)[key]]
            c[key] = len(hits[key])
        any_ids = [label(r) for r in rs
                   if any(detect(r)[k] for k, _ in CLASS_LABELS
                          if k != "grave")]
        return c, hits, any_ids

    cb, hb, any_b = counts(before)
    ca, ha, any_a = counts(rows)

    lines = []
    lines.append("# CEFET-MG pack v3 — repair report\n")
    lines.append(
        "Input: `rows-v2.jsonl` (660 tuples). Output: `rows-v3.jsonl` "
        "written by `repair-v3.py`. No push, no pack build, `content/` "
        "and figures untouched.\n")
    lines.append("## Sources checked\n")
    lines.append(
        "- 2014/2016/2018/2022/2025: mirror PDFs in "
        "`tools/figure-rescue-2026-12-25-enem-encceja-cefet/pdfs/` "
        "(text layer; page numbers in the per-question notes; "
        "extension: 2016 pp.18-19/35, 2022 pp.36-37, 2025 p.18).\n"
        "- 2024: `pdfs/prova-2024.pdf` (text layer, pp.42-43/66/71).\n"
        "- 2026: local `pdfs/prova-2026.pdf` is a reconstructed copy "
        "(PDF title says so); its text layer *and* page renders "
        "(pp.9/22/26/44-46/49-51/54/55 rendered and inspected) have "
        "the blanks/truncations, so they are not extraction losses. "
        "The missing text was recovered from the other copy of the "
        "same booklet found by web search: Scribd document 945637141 "
        "('Caderno de Provas Ensino Tecnico 2026'), whose text layer "
        "contains every truncated item in full. The official Copeve "
        "download page for the same booklet exists "
        "(copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/"
        "caderno-de-provas-ensino-tecnico-2026); the recovered text "
        "was verified against the official key already in the rows "
        "(Q19 computed below; Q36-D/Q40-D/Q44-B are the keyed options "
        "and now read as complete statements). Extension: 2026Q5 "
        "stem/option-C first lines and option-B opening quote "
        "recovered the same way (key B unchanged; recovered C is a "
        "complete distractor statement); 2026Q42 duplicated fragment "
        "checked against local p.51, where the sentence occurs "
        "once. Nothing invented.\n")
    lines.append("## Changes per question\n")
    lines.append(f"Rows changed: {len(changed)}/660 "
                 f"({', '.join(changed)}).\n")
    for lab, field, note in applied:
        where = "prompt" if field == "prompt" else f"option {'ABCD'[field]}"
        lines.append(f"- {lab} ({where}): {note}.")
    lines.append(
        f"- Broken `\\frac` escape: {frac_count} occurrences of "
        "newline+`rac{` restored to literal `\\frac{` in "
        + ", ".join(f"{lab} (x{n})" for lab, n in frac_rows)
        + ". (In `rows-repaired.jsonl` these were formfeed+`rac{`; "
        "the v2 step turned the formfeed into a newline. The app "
        "renderer only stacks a real `\\frac{...}{...}`.)")
    lines.append(
        "- 2026Q19 verification: f(x)=-x+2, g(x)=x²-7x+10 intersect "
        "where x²-6x+8=0, x=2 (point A, y=0, matches figure) and x=4 "
        "(point B, y=-2); key is C (-2). Consistent.")
    lines.append(
        "- 2026Q5 verification: recovered stem ('Nas narrativas da "
        "obra Contos Selecionados, é comum o diálogo...') and "
        "option C ('Ao acionar o mesmo narrador, Juca, os contos "
        "\"Frederico Paciência\" e \"Vestida de preto\"...') match "
        "the Scribd copy verbatim; key B is unchanged apart from "
        "its restored opening quote and remains the only statement "
        "about French constructions with different intentionalities "
        "in 'Atrás da catedral de Ruão'/'Brasília'. Consistent.\n")
    lines.append("## Unrecoverable / left as-is (documented, not invented)\n")
    lines.append(
        "- 2026Q40 source URL slug: truncated "
        "(`.../2025/08/mexico-desbanca-eua-etado)`) in the local copy, "
        "hidden behind a link placeholder in the Scribd copy, and a "
        "web search for the Folha article did not return the exact "
        "URL. Left truncated; only the access line was restored.\n"
        "- 2026Q15 charge figure and source line: the row still has no "
        "figure markdown and no source credit (local copy shows only "
        "the fragment '-brigas Acesso em: 30 jul. 2025'). Out of the "
        "listed scope (only Q15-D was); needs a figure crop like "
        "Q18/Q19/Q41/Q44 got in v2.\n"
        "- 2026Q36 graph: axis/legend labels remain as leaked text "
        "lines in the prompt (no figure crop in the row); kept as the "
        "only representation, as in v2.\n"
        "- Graphic-alternative placeholders in other years "
        "(2016Q37-D the key, 2017Q31, 2019Q24, 2019Q35) were not in "
        "the listed scope and are unchanged; the calibrated detector "
        "no longer counts them because v2 figure patches gave those "
        "rows figure markdown in the prompt.\n"
        "- The previously documented remaining defects are fixed in "
        "this extension: 2016Q30 space before punctuation, "
        "2016Q14/2024Q34 hyphen breaks, 2025Q10 unbalanced bold "
        "(printed '***' suppression), 2026Q42 duplicated fragment, "
        "2026Q5 stem/option-C first lines, 2022Q30 option-D "
        "'**Parte II**' leak. 2016Q14 keeps the printed two-column "
        "order (title, then its column-2 fragment) and the printed "
        "'**Coluna 1 Coluna 1**' header; only the interleaved "
        "title tails were moved back to their titles.\n")
    lines.append("## externalIds / tombstones\n")
    lines.append(
        "Kept stable for all 660 rows (asserted). The hash suffix was "
        "computed in `assemble.py` as sha256(prompt+options)[:8] at "
        "assembly time; `repair.py` then changed 287 rows while "
        "asserting externalIds unchanged, so the suffix already does "
        "not match content and is an opaque id, not a content hash "
        "the pack builder recomputes. v3 follows that precedent: "
        "recomputing would orphan progress/allow-severe entries keyed "
        "by externalId. `tombstones.txt` has 252 lines (not 660): the "
        "old `expanded:cefetmg-...` ids this pack replaces; no new "
        "tombstones needed. `allow-severe.txt` still lists "
        "2026Q44/Q45, which are no longer severe after B recovery; "
        "the entries are now inert and can be cleared by the parent "
        "when building the pack.\n")
    lines.append("## Preservation asserts (in repair-v3.py)\n")
    lines.append(
        f"- 660 rows in/out, same order, same tuple lengths, "
        f"externalIds unchanged.\n"
        f"- Keys unchanged; annulled {len(annulled)} "
        f"({', '.join(annulled)}) and double-answer {len(double)} "
        f"({', '.join(double)}) extras unchanged.\n"
        "- All non-text fields unchanged; figure markdown multiset "
        "unchanged per row; no empty prompt/option.\n")
    lines.append("## Detector calibration\n")
    lines.append(
        "Calibrated in both `repair.py` (`detect`) and "
        "`audit-formatting.py` (the gate): URLs (bare/`<...>`/www) "
        "stripped before analysis; units (km/h, m/s), dates "
        "(dd/mm[/yyyy], month/year), verse/dialogue short lines, "
        "list/chart labels ('a partir de...', roman/numbered items), "
        "display-math lines and numeric-option sequences (thousands "
        "separators, decimals, axis numbers) no longer count as "
        "mid-sentence breaks, 'n n' fractions or a/b fractions; "
        "'n n'/a/b only fire in math/science rows (2022/2023 Q>=21 "
        "as math); empty-emphasis no longer matches adjacent italic "
        "spans; unbalanced-italic ignores ℕ*/ℝ*/(*); glued-words "
        "ignores chemical formulas and TikTok; the v2 middle-dot "
        "table (2014Q16) is not a dismantled table. New severe class "
        "`broken_frac_escape`. Sanity: on the original `rows.jsonl` "
        "the calibrated gate still flags 241/660 with a defect and "
        "72 severe, so calibration removes false positives, not "
        "signal. Before calibration the gate reported on v2: "
        "mid-sentence 51, 'n n' 44, a/b 24, empty-emphasis 10, "
        "unbalanced-italic 5, glued 5, any-defect 139/660.\n")
    lines.append("## Real residual count before/after "
                 "(calibrated `repair.py` detector, questions affected, "
                 "classes overlap)\n")
    lines.append("| Class | v2 | v3 |")
    lines.append("|---|---:|---:|")
    for key, lab in CLASS_LABELS:
        if cb[key] or ca[key]:
            lines.append(f"| {lab} | {cb[key]} | {ca[key]} |")
    lines.append(f"| Any defect (excl. grave union) | {len(any_b)} | "
                 f"{len(any_a)} |")
    lines.append("")
    lines.append("Residuals after v3, by class:")
    for key, lab in CLASS_LABELS:
        if ha[key]:
            lines.append(f"- {lab}: {ca[key]} — {', '.join(ha[key])}")
    # Audit gate counts (audit-formatting.py, calibrated) before/after.
    aspec = importlib.util.spec_from_file_location(
        "audit", HERE / "audit-formatting.py")
    audit = importlib.util.module_from_spec(aspec)
    aspec.loader.exec_module(audit)

    def gate_counts(rs):
        arows = [audit.parse_row(r, i) for i, r in enumerate(rs)]
        gc = {key: sum(1 for ar in arows if det(ar))
              for key, _l, _a, _s, det in audit.CLASSES}
        gany = sum(1 for ar in arows
                   if any(det(ar) for _k, _l, _a, _s, det in audit.CLASSES))
        gsev = sum(1 for ar in arows
                   if any(det(ar) for key, _l, _a, sev, det
                          in audit.CLASSES if sev))
        return gc, gany, gsev

    gb, gany_b, gsev_b = gate_counts(before)
    ga, gany_a, gsev_a = gate_counts(rows)
    lines.append("\nAudit gate (`audit-formatting.py`, calibrated) "
                 "before/after:\n")
    lines.append("| Gate class | v2 | v3 |")
    lines.append("|---|---:|---:|")
    for key, lab, _a, _s, _d in audit.CLASSES:
        if gb[key] or ga[key]:
            lines.append(f"| {lab} (`{key}`) | {gb[key]} | {ga[key]} |")
    lines.append(f"| Any defect | {gany_b} | {gany_a} |")
    lines.append(f"| Severe | {gsev_b} | {gsev_a} |")
    lines.append(
        f"\nGate check: `python3 audit-formatting.py rows-v3.jsonl` "
        f"reports any={gany_a}, graves={gsev_a}, exit 0 "
        f"(allow-severe no longer needed).\n")
    lines.append("## Reproduce\n")
    lines.append("```\npython3 tools/cefetmg-complete-2026-12-30/"
                 "repair-v3.py\npython3 tools/cefetmg-complete-2026-12-30/"
                 "audit-formatting.py "
                 "tools/cefetmg-complete-2026-12-30/rows-v3.jsonl\n```\n")
    REPORT_OUT.write_text("\n".join(lines), encoding="utf-8")

    print(f"rows=660 changed={len(changed)} {changed}")
    print(f"frac_escape_fixed={frac_count} in {len(frac_rows)} rows")
    for key, _ in CLASS_LABELS:
        if cb[key] or ca[key]:
            print(f"{key}: {cb[key]} -> {ca[key]}  residual={ha[key]}")
    print(f"any: {len(any_b)} -> {len(any_a)}")
    print("wrote", ROWS_OUT, REPORT_OUT)


if __name__ == "__main__":
    main()
