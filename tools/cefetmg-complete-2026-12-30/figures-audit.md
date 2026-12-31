# CEFET-MG — auditoria de figuras (2014–2026, pacote v3)

Data: 2026-12-31. Escopo: 660 linhas de `rows-v3.jsonl`. **Nada pushado**; recortes novos só locais em `figures-audit-crops/`.

## Causa raiz nº 1 — nenhuma figura CEFET carrega no app (todas as edições)

As 260 referências usam URL `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/<sha>.webp`.
Verificado por HTTP:

- `figures/<sha>.webp` → **404** (não existe binário hospedado);
- `figures/<sha>.webp.b64.txt` → **200** para **255/255 hashes únicos** (é assim que estão hospedadas);
- mas o resolvedor do app (`apps/mobile/src/services/image-cache-logic.ts`, `hostedFigureB64Urls` e `hostedFigureMirrorUrl`) só aceita URL **sem** o segmento `figures/` (`main/<sha>.webp`, forma das outras bancas). Com `figures/` no caminho, o fallback b64 retorna `[]` e o espelho jsDelivr retorna `null`.

Resultado: o app tenta só a URL primária (404) e a figura nunca aparece — em **todas** as 12 edições, não só 2026. É exatamente o que Gabriel viu. Correção proposta (código, OTA-ável após 0.4.1): aceitar o segmento opcional `figures/` nos dois regexes + teste de regressão com URL CEFET. Alternativa sem código: reescrever as URLs das linhas para a forma sem `figures/` num pacote v4 — mas o regex é a causa e outras bancas futuras via pacote cairiam no mesmo buraco.

## Contagens por edição

| Edição | Questões | Refs | Questões c/ figura | Hashes únicos | Hospedadas (b64 200) |
|---|---:|---:|---:|---:|---:|
| 2014 | 60 | 18 | 14 | 18 | 18/18 |
| 2015 | 60 | 24 | 22 | 24 | 24/24 |
| 2016 | 60 | 28 | 22 | 28 | 28/28 |
| 2017 | 60 | 21 | 18 | 21 | 21/21 |
| 2018 | 60 | 21 | 18 | 21 | 21/21 |
| 2019 | 60 | 30 | 21 | 30 | 30/30 |
| 2020 | 60 | 22 | 18 | 22 | 22/22 |
| 2022 | 40 | 13 | 12 | 13 | 13/13 |
| 2023 | 40 | 19 | 13 | 19 | 19/19 |
| 2024 | 60 | 33 | 23 | 33 | 33/33 |
| 2025 | 50 | 24 | 20 | 19 | 19/19 |
| 2026 | 50 | **7** | **7** | 7 | 7/7 |
| **Total** | **660** | **260** | **208** | **255** | **255/255** |

- Placeholder “ver figura” sem imagem: **0**. Alternativas vazias: **0**.
- 4 questões com alternativas gráficas “Alternativa X — ver figura” **com** imagem: 2016 Q37, 2017 Q31, 2019 Q24, 2019 Q35.
- 6 WebP locais em `figures-local/` não referenciados por nenhuma linha (órfãos do reparo).

## Causa nº 2 — figuras que nunca entraram nas linhas

Detector amplo (figura/gráfico/imagem/charge/mapa/tabela/quadro no enunciado sem ref no enunciado) + classificação manual de cada caso:

### Faltando de verdade (enunciado depende, nenhuma ref) — 11

- **2026 (10)** — cópia reconstruída/escaneada; a extração só capturou 7 figuras: Q15 (charge “Natal sem brigas”), Q23 (balança), Q28 (quadrados/circunferência, área sombreada), Q29 (tabuleiro), Q30 (drone), Q31 (fenômenos 1/2/3), Q33 (olho normal/míope), Q36 (gráfico óleos essenciais — só restaram rótulos vazados), Q39 (gráfico pizza energia — dados vazaram em texto), Q43 (fotos dos biomas I/II + climogramas nas alternativas em texto quebrado).
- **2020 (1)**: Q25 (seta 01 × reta r — só rótulos vazados).

### Figura deslocada para dentro de uma alternativa — 2

- 2018 Q30: figura do triângulo/circunferência colada na alternativa A.
- 2016 Q30: figura (947×193) colada na alternativa D, sem relação com o sistema do enunciado (provável vazamento da questão seguinte).

### Menção sem figura, mas resolvível pelo texto (não é defeito de figura)

2014 Q41 e 2015 Q49 (tabela/quadro transcritos), 2017 Q25/Q39, 2019 Q22, 2020 Q24, 2022 Q33/Q35, 2023 Q27/Q35, 2024 Q24/Q36 (dados transcritos), 2016 Q41 e 2017 Q41 (tabela periódica = referência de seção), 2025 Q4 (anúncio transcrito), 2018 Q47 (“plano da figura” é só referência geométrica no texto) e menções literárias (“quadro” da professora, “figura de linguagem”, “fotografia” no conto etc.).

## Recortes preparados localmente (sem push)

`figures-audit-crops/` — 11 recortes dos PDFs-fonte locais (webp + `.webp.b64.txt` + `manifest.json` com hash/dimensões/página): as 10 de 2026 acima + 2020 Q25. Conferidos visualmente nas páginas renderizadas; nenhum recorte inclui alternativas nem gabarito.

## Correção proposta (aguardando autorização)

1. **Código**: regexes de `hostedFigureB64Urls`/`hostedFigureMirrorUrl` aceitando `figures/` opcional + regressão. Resolve as 260 refs existentes de uma vez (OTA após 0.4.1; na 0.4 instalada, só com a release emergencial).
2. **Pacote v4**: inserir os 11 recortes nas linhas, mover a figura de 2018 Q30 para o enunciado, remover a figura vazada de 2016 Q30-D; push das 11 figuras novas antes do manifesto.
3. Gate novo: toda ref de figura resolve para arquivo hospedado (b64 200) e toda menção forte a figura tem ref.
