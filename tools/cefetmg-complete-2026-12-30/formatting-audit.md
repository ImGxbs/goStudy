# Auditoria de formatação — CEFET-MG (pacote v1)

Data: 2026-12-30. Escopo: as 660 linhas de `rows.jsonl` (12 edições,
2014–2026 exceto 2021). Auditoria somente leitura: nenhum reparo,
push ou pacote novo foi feito.

Método: detectores determinísticos sobre enunciado + alternativas
(markdown de figura removido antes da análise), com conferência manual
de casos representativos contra os PDFs em `pdfs/` e leitura do
pipeline (`extract.py`/`assemble.py`). Contagens são de questões
afetadas por classe; classes se sobrepõem. **318/660 (48%)** têm ao
menos um defeito detectado; **117/660 (18%)** têm defeito grave
(fração desmontada, alternativa gráfica vazia, rótulo de figura
vazado, cabeçalho/rodapé vazado ou tabela desmontada).

## Contagens por classe

| Classe | Questões | Exemplos |
|---|---:|---|
| Alternativa com quebra de linha interna | 132 | 2014 Q20, 2015 Q18 |
| Fração desmontada em linhas (numerador/denominador soltos) | 108 | 2014 Q16, 2014 Q20, 2015 Q34 |
| Quebra de linha no meio da frase (continuação minúscula) | 90 | 2014 Q19, 2015 Q1–Q8 |
| Ênfase vazia/só pontuação (`**:**`, `* *`) | 80 | 2014 Q1–Q5, 2014 Q10 |
| Fração virada "número espaço número" (mat/ciências) | 80 | 2014 Q16, 2023 Q40 (`2 3`) |
| Espaço antes de pontuação | 63 | 2014 Q7, 2014 Q20, 2016 Q16 |
| Enunciado começa com fragmento minúsculo | 38 | 2014 Q50, 2026 Q3–Q9 |
| Cabeçalho/rodapé de página vazado (só 2026) | 28 | 2026 Q2, Q3, Q5, Q11 |
| Fração inline com barra `a/b` | 24 | 2016 Q49, 2019 Q53 |
| Conjunto dos reais como `IR` sem símbolo | 15 | 2014 Q20, 2016 Q30 |
| Rótulo de figura vazado em linhas soltas (A, B, C…) | 9 | 2015 Q26, 2015 Q38, 2024 Q42 |
| Alternativa gráfica vazia ("ver figura da questão") | 7 | 2016 Q37-D, 2017 Q31, 2019 Q24/Q35, 2026 Q41/Q44/Q45 |
| Itálico desbalanceado | 6 | 2016 Q30, 2017 Q21, 2024 Q46 |
| Palavras coladas | 5 | 2015 Q42, 2017 Q25, 2023 Q14 |
| Negrito desbalanceado | 4 | 2016 Q30, 2022 Q7, 2025 Q10, 2026 Q44 |
| Tabela desmontada em linhas soltas | 2 | 2014 Q16, 2024 Q24 |
| Hífen de quebra de linha mantido | 2 | 2016 Q40, 2023 Q2 |
| Expoente de unidade colado (`m3`) | 1 | 2023 Q40 |
| Aspas viradas `?` (só 2026, cópia reconstruída) | 6 | 2026 Q1–Q3, Q13, Q37, Q46 |

Observações de conferência:

- 2014 Q16: a tabela do jogo de cartas vira sequência de números
  soltos (`4 / 7 / Maria / 1,333... + / 5 / 3 / 1 / 1 …`) —
  ilegível como tabela; no PDF é grade 4×2 com frações.
- 2014 Q20: inequação com fração desmontada no enunciado e nas
  alternativas B/D (`< x < 3` com `1` e `2` em linhas abaixo).
- 2015 Q26: sem figura no enunciado, os vértices A–H vazam como
  linhas soltas; a figura em si não foi recortada.
- 2016 Q37: alternativas A–C têm imagem, D é placeholder vazio —
  e D é o gabarito.
- 2026 Q41: alternativa B absorveu rodapé (`50 Cursos Técnicos
  CEFET-MG 2026`) e o texto da alternativa D (`D) diminuição…`);
  C e D são placeholders. É a questão mais quebrada do pacote.
- 2023 Q40: `21 m3` e fração `2 3` na mesma questão; em outras
  questões o sobrescrito Unicode (m³, cm²) saiu correto (74
  questões), ou seja, o defeito é intermitente, não sistemático.
- Ênfase: o padrão dominante não é ausência, é fragmentação —
  `*correu* *mundo*`, `das melhores**:**` (2014 Q1). Negrito/
  itálico existem (224/191 questões), mas quebrados em spans.

## Causa por classe (pipeline)

1. **Fração/expoente desmontados (108+80+24):** `extract.py` ordena
   linhas por `round(bbox_y/4)` e junta spans por linha; numerador,
   traço e denominador são linhas distintas no PDF e nunca são
   remontados. Super/subscrito só é detectado por deslocamento de
   baseline >2pt contra a mediana da linha — quando a fração ocupa
   a linha inteira, não há baseline de referência.
2. **Tabela desmontada:** mesma linearização por linha; colunas
   viram sequência vertical sem separador.
3. **Rótulo de figura vazado (9) + alternativa gráfica vazia (7):**
   a camada de texto dos rótulos dentro da figura é extraída como
   texto do enunciado, enquanto o recorte da figura às vezes não é
   gerado (2015 Q26) ou a alternativa gráfica não é recortada
   (2016 Q37-D). Texto e imagem são tratados em trilhas separadas
   sem reconciliação.
4. **Cabeçalho/rodapé + `?` por aspas (2026, 28+6):** a edição 2026
   veio de cópia reconstruída/escaneada; o filtro de cabeçalho das
   edições nativas não casa com o layout reconstruído, e glifos de
   aspas não têm mapeamento na camada de texto.
5. **Ênfase fragmentada (80) e desbalanceada (10):** estilo é
   decidido por span; spans vizinhos com mesmo estilo não são
   fundidos, e pontuação em span separado ganha ênfase própria.
6. **Espaçamento/quebras (90+63+38):** linhas do PDF são preservadas
   como quebras duras sem reflow de parágrafo; justificação gera
   espaço antes de pontuação; texto-base compartilhado às vezes
   começa no meio (fragmento minúsculo).

## Escopo proposto do passe de reparo

1. **Limpeza determinística segura (~200 questões):** fundir spans
   de ênfase vizinhos, remover ênfase só-pontuação, reflow de
   parágrafo (quebra meio-frase), espaço antes de pontuação,
   hífen de quebra, cabeçalho/rodapé 2026, `?`→aspas nos 6 casos.
2. **Remontagem matemática dirigida (108):** detectar padrão
   numerador/traço/denominador por geometria (bbox) no PDF e
   reescrever como fração na notação escolar que o app renderiza;
   `IR`→ℝ nas 15; expoente de unidade. Revisão manual das que o
   padrão não fechar.
3. **Figuras (9+7):** remover rótulos vazados quando há recorte;
   recortar figura/alternativas faltantes (2015 Q26, 2016 Q37-D,
   2019 Q24/Q35, 2026 Q41/Q44/Q45) ou, sem fonte, manter
   placeholder honesto.
4. **Tabelas (2 confirmadas; varrer as 108 de fração):** markdown
   de tabela ou recorte como figura, caso a caso.
5. **Gate novo:** detector desta auditoria vira teste — pacote novo
   só sai com grave = 0 ou lista explícita aprovada.

## Pacote v2

Sim, necessário: as correções são de conteúdo já publicado. O v2
deve trazer as linhas corrigidas substituindo as do v1 — mesmos
`externalId` se o merge sobrescrever por id; caso contrário,
tombstones dos ids do v1 + linhas novas. Figuras novas (recortes
faltantes) precisam de push de figuras antes do `content/` v2,
na mesma ordem do v1. Nenhum APK novo é exigido para o reparo de
texto; selo/timer continuam dependendo da 0.4.1.
