# CEFET-MG 2026 — auditoria completa (50 questões) e reparo v5 local

Data: 2026-12-31. **Nada publicado** — pacote v5 aguarda aprovação do Gabriel.
Fontes: cópia completa Scribd doc. 945637141 (camada de texto integral),
renders da cópia local reconstruída (`pdfs/prova-2026.pdf`, 64 págs.) e
gabarito oficial já nas linhas. Causa raiz: a cópia reconstruída tem
**linhas brancas perdidas** (primeiras linhas de alternativas/enunciados
somem no render e na camada de texto); os reparos v2–v4 corrigiram só os
trechos que o detector enxergava, não a perda linha a linha.

## Contagens (classes se sobrepõem)

- **OK sem tocar: 17/50** — Q5, 17, 19, 20, 22, 23, 26, 28, 29, 30, 31, 33,
  34, 36, 37, 38, 45.
- **Texto faltando (linha perdida): 24/50** — Q1, 2, 3, 6, 7, 8, 9, 10, 11,
  12, 13, 15, 16, 24, 25, 35, 39, 43, 44, 46, 48, 49, 50 (+ Q4 base).
  Exemplos graves: Q12 sem a frase-pergunta; Q16 sem a pergunta
  ("Nesse instante, a distância… era igual a"); Q35 tabela sem os nomes;
  Q46 sem a afirmativa IV e sem o item 4 do manifesto; Q2 alternativas
  A/C só com o rabo da citação.
- **Formatação/tabela embaralhada: 8/50** — Q3, 11 (associação em duas
  colunas interleaved), 14 (aspas viradas), 32, 35, 42, 43, 47
  ("Irritavame" colado).
- **Número/símbolo errado: 1/50** — Q27 alternativa A era
  "4 + 4√10 – √5 + 6√2"; o caderno traz **4√10 + 4√5 + 6√2**.
  (Q1 também tinha "Neste" por "Nesse".)
- **Figura com rótulo perdido: 3/50** — Q18 (pontos D/E sem rótulo),
  Q21 (barras sem nome dos países), Q43 (climogramas das alternativas
  como texto quebrado, sem frase-pergunta).
- **Matéria errada: 6/50** — Q39–44 estavam "ciencias"; são **Geografia**
  (capa: Ciências 31–38, Geografia 39–44, História 45–50).

## Matemática conferida contra fonte + gabarito (Q16–30)

Todas as chaves batem: Q16 3×10⁸/1,5×10¹¹=2,0×10⁻³ (D); Q17 −19/35 (C);
Q20 3/30=10% (A); Q21 mediana 40 = Austrália (C; valores
30/50/40/60/50/20/10); Q22 26−14=12 (D); Q23 x=900 (D); Q24 n=4 (B);
Q25 2·1·2·4·3=48 (A); Q27 perímetro chave B, só a alternativa A estava
errada; Q29 32/63 (A); Q30 200√3/3 (B). Nenhum gabarito alterado.

## Reparo preparado (local)

`repair-v5.py` → `rows-v5.jsonl`: **33/50 linhas de 2026 alteradas**
(Q1–4, 6–16, 18, 21, 24, 25, 27, 32, 35, 39–44, 46–50), demais 610
linhas intactas, externalIds e gabaritos inalterados (asserts).
Q11 e Q35 viraram tabela markdown; Q43 alternativas viraram 4 recortes
de climograma (`figures-v5-crops/`, hashes no manifesto, conferidos no
render da p. 53, sem gabarito no recorte); Q18/Q21 ganharam nota textual
com a ordem dos pontos/países (rótulos não existem na cópia-fonte, nada
inventado na imagem); Q39–44 matéria corrigida para geografia.
Gate de formatação: **0/660 defeitos, 0 graves**.

## Resíduo honesto (não inventado)

- Q40: slug da URL da Folha truncado em todas as cópias
  ("…mexico-desbanca-eua-etado)"); mantido como está.
- Q15: URL da charge truncada ("…-brigas"); fonte registrada sem URL.
- Ênfase (negrito/itálico de "palavras destacadas", Q4/Q7/Q12/Q13) não
  é recuperável da camada de texto do Scribd; o texto está completo,
  mas o destaque visual não foi recriado por chute.
- Figuras novas da Q43 precisam de push antes do manifesto, como sempre.

## Para publicar (aguardando Gabriel)

Push dos 4 recortes Q43 → pacote v5 (660 linhas, total 28.035,
boards.json carregado) → manifesto. Sem build/release: pacote chega na
0.4.1 instalada por Verificar atualizações.
