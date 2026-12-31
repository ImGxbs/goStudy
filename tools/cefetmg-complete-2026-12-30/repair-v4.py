#!/usr/bin/env python3
"""CEFET-MG pack v4: figure fix (Gabriel authorized 2026-12-31).

Input rows-v3.jsonl -> rows-v4.jsonl. Inserts the 11 prepared crops
from figures-audit-crops/ into their prompts (2026 Q15,23,28,29,30,
31,33,36,39,43; 2020 Q25), removing leaked figure labels the crop
replaces; moves 2018 Q30's figure from alternative A to the stem;
removes the leaked figure from 2016 Q30 alternative D. Nothing else
changes: keys/annulled/double/subjects/order/externalIds preserved
(asserted). No push here; pack build + figure staging are separate.
"""
import copy
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
CROPS = json.loads((HERE / "figures-audit-crops/manifest.json").read_text())


def fig(key):
    c = CROPS[key]
    return (
        f"![figura|{c['width']}x{c['height']}]"
        f"(https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/{c['hash']}.webp)"
    )


rows = [json.loads(line) for line in (HERE / "rows-v3.jsonl").read_text().splitlines() if line.strip()]
orig = copy.deepcopy(rows)
by_id = {r[1].split("-q")[0] + "-q" + r[1].split("-q")[1][:3]: r for r in rows}


def row(year, q):
    return by_id[f"official:cefetmg-{year}-q{q:03d}"]


def sub(r, old, new, field=3):
    assert r[field].count(old) == 1, (r[1], old[:80], r[field].count(old))
    r[field] = r[field].replace(old, new)


# --- 11 prepared crops into prompts ---
r = row(2026, 15)  # charge precedes the question sentence in the booklet
sub(r, 'A charge "Natal sem brigas"', fig("cefetmg-2026-q015") + '\n\nA charge "Natal sem brigas"')

r = row(2026, 23)
sub(r, "como mostra a figura.\nA quantidade",
    "como mostra a figura.\n\n" + fig("cefetmg-2026-q023") + "\n\nA quantidade")

r = row(2026, 28)
sub(r, "mede 20 cm.\nA área sombreada",
    "mede 20 cm.\n\n" + fig("cefetmg-2026-q028") + "\n\nA área sombreada")

r = row(2026, 29)
sub(r, "conforme a figura.\nNesse tabuleiro",
    "conforme a figura.\n\n" + fig("cefetmg-2026-q029") + "\n\nNesse tabuleiro")

r = row(2026, 30)
sub(r, "conforme a figura.\nConsidere que:",
    "conforme a figura.\n\n" + fig("cefetmg-2026-q030") + "\n\nConsidere que:")

r = row(2026, 31)  # credit line stays after the figure
sub(r, "representados na figura.\nFigura adaptada",
    "representados na figura.\n\n" + fig("cefetmg-2026-q031") + "\n\nFigura adaptada")

r = row(2026, 33)
sub(r, "(Figura 2).\nO tratamento apropriado",
    "(Figura 2).\n\n" + fig("cefetmg-2026-q033") + "\n\nO tratamento apropriado")

r = row(2026, 36)  # leaked axis/legend labels replaced by the graph crop
leaked36 = (
    "linha de controle. y L m 7 r p o e s 6 t n a e i c i v m 5 v í t r e r "
    "Controle b a o g 4 s l o Cardamomo (40 °C) s a i a l r c a Cardamomo (25 °C) "
    "t é s 3 c e a Tomilho (25 °C) b m e e 2 d Tomilho (40 °C) o r e 1 m ú N 0 x "
    "0 10 20 30 40 Fonte:"
)
sub(r, leaked36, "linha de controle.\n\n" + fig("cefetmg-2026-q036") + "\n\nFonte:")

r = row(2026, 39)  # leaked chart title/labels/values replaced by the crop
leaked39 = (
    "Analise o gráfico.\nCAPACIDADE INSTALADA DE GERAÇÃO DE ENERGIA\n"
    "ELÉTRICA DO BRASIL\nEm 2023\nSolar\n16,4%\nEólica\n12,7%\n"
    "225.225 MW Hídrica\n48,9%\nTérmica\n"
)
sub(r, leaked39, "Analise o gráfico.\n\n" + fig("cefetmg-2026-q039") + "\n\n")
sub(r, "(adaptado) De acordo com esse gráfico", "(adaptado)\n\nDe acordo com esse gráfico")

r = row(2026, 43)  # leaked I/II labels replaced by the photo crop
sub(r, "hemisfério sul do Brasil.\nI\nII\nDisponível em:",
    "hemisfério sul do Brasil.\n\n" + fig("cefetmg-2026-q043") + "\n\nDisponível em:")

r = row(2020, 25)  # leaked r/seta 01 labels replaced by the crop
sub(r, "Observe a figura abaixo.\n\nr\n\nseta 01\n\nNessa figura",
    "Observe a figura abaixo.\n\n" + fig("cefetmg-2020-q025") + "\n\nNessa figura")

# --- displaced / leaked figures ---
r = row(2018, 30)  # figure glued to alternative A belongs in the stem
m = re.search(r"\n\n(!\[figura\|410x428\]\([^)]+\))$", r[5][0])
assert m, r[1]
moved = m.group(1)
r[5][0] = r[5][0][: m.start()]
sub(r, "como representado na figura a seguir. Sabendo que",
    "como representado na figura a seguir.\n\n" + moved + "\n\nSabendo que")

r = row(2016, 30)  # figure glued to alternative D is a leak, removed
m = re.search(r"\n\n!\[figura\|947x193\]\([^)]+\)$", r[5][3])
assert m, r[1]
r[5][3] = r[5][3][: m.start()]

# --- preservation asserts ---
assert len(rows) == len(orig) == 660
changed = []
for new, old in zip(rows, orig):
    assert len(new) == len(old)
    assert new[1] == old[1]  # externalId / order
    assert new[5][-1] == old[5][-1]  # key
    assert new[10] == old[10] and new[11] == old[11]  # year / subject
    for i in range(len(new)):
        if i not in (3, 5):
            assert new[i] == old[i], (new[1], i)
    if new != old:
        changed.append(new[1])
expected = {
    row(2026, q)[1] for q in (15, 23, 28, 29, 30, 31, 33, 36, 39, 43)
} | {row(2020, 25)[1], row(2018, 30)[1], row(2016, 30)[1]}
assert set(changed) == expected and len(changed) == 13, changed
# options untouched except 2018 Q30-A and 2016 Q30-D figure removal
for new, old in zip(rows, orig):
    if new[1] not in (row(2018, 30)[1], row(2016, 30)[1]):
        assert new[5] == old[5], new[1]
annulled = [r[1] for r in rows if len(r) > 19 and r[19] == "annulled"]
double = [r[1] for r in rows if len(r) > 20 and r[20]]
assert len(annulled) == 6 and len(double) == 1, (annulled, double)
assert all(r[3].strip() and all(o.strip() for o in r[5][:-1]) for r in rows)
refs = lambda rs: sum(  # noqa: E731
    r[3].count("![figura") + sum(o.count("![figura") for o in r[5][:-1]) for r in rs
)
assert refs(orig) == 260 and refs(rows) == 270, (refs(orig), refs(rows))  # +11 crops -1 leak
for key in CROPS:
    assert sum(CROPS[key]["hash"] in r[3] for r in rows) == 1, key

out = HERE / "rows-v4.jsonl"
out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
(HERE / "tombstones-v4.txt").write_text("".join(r[1] + "\n" for r in rows))
print(f"rows-v4.jsonl: 660 rows, {len(changed)} changed, refs 260 -> 270")
for c in changed:
    print(" ", c)
print("tombstones-v4.txt: 660 replacement ids")
