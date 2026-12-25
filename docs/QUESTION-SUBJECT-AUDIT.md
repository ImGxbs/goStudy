# Auditoria de classificação por matéria (2026-12-24)

Gabriel: "tem muitas questões em matérias erradas, muitas mesmo" — com
autorização para procurar a classificação correta na internet, usando
fontes oficiais (gabaritos/áreas) quando necessário.

## O que a internet oficial diz

Não existe classificação oficial por questão para copiar: as grandes
provas são interdisciplinares por desenho. ENEM são 4 áreas × 45
questões sem divisão por disciplina (INEP); o caderno do vestibulinho
ETEC não separa questões por matéria — são 4 áreas da BNCC (CPS); a
FUVEST cobra 12 disciplinas com questões interdisciplinares. A OAB é a
exceção parcial: 20 disciplinas em blocos de numeração estáveis, mas o
app só tem 4 matérias de Direito, então áreas vizinhas (processo
penal, trabalho, ética…) são agrupadas — limitação de taxonomia
registrada abaixo, não corrigida nesta passada.

## Amostra manual

Amostra estratificada de 345 questões (15 por matéria), lidas com as
alternativas: **76,2% corretas, 9,1% claramente erradas (~1.563),
14,8% interdisciplinares/ambíguas** (estimativa ponderada). Piores:
direito-civil, artes, filosofia, sociologia, geografia, português,
ciências. Por banca: OAB 18% erradas na amostra, PAS UnB 17,5%,
FUVEST/CEFET/ETEC direção ruim. O classificador automático anterior
não era a maior fonte de erro — os rótulos upstream interdisciplinares
e o mapeamento MMMLU eram.

## Correções aplicadas (`tools/reclassify-question-seed.py`)

1. **Economia separada de Administração: 618 questões.** MMMLU
   macro/microeconomia estava em Administração, cujos módulos do
   catálogo não contêm economia. Novo rótulo `economia` no seed e no
   mapeamento runtime (`packages/discovery/src/unofficial-bank.ts`).
2. **177 reclassificadas** por regressão logística calibrada
   (prompt + alternativas; treino nos 13.629 rótulos não-automáticos;
   CV 76,5% contra rótulos ruidosos; prob ≥ 0,90 acerta 97,1%).
   Limiares pela leitura manual das faixas: automáticas ≥ 0,60,
   upstream ≥ 0,70, línguas estrangeiras ≥ 0,90, nada entra em
   ciências/literatura (rótulos de treino contaminados), ciências de
   vestibulinho não se divide em física/química/biologia.
   MMMLU/OAB/POSCOMP mantêm o rótulo da categoria de origem.
3. **225 ambíguas em quarentena** (`tools/subject-quarantine.json`):
   automáticas com prob máxima < 0,15 discordando do rótulo atual —
   saem do seed em vez de fingir uma matéria. PAS UnB 90, UnB 55,
   CEFET-MG 18, ETEC 18, EsPCEx 13, FUVEST 11, outras 20.

Banco: **17.266 → 17.041** (oficiais 10.203 → 9.978; não oficiais
7.063). Pool vestibulinho 1.855 → 1.813; ETEC própria 871 → 853.

## Contagens por matéria (antes → depois)

| Matéria | Antes | Depois |
|---|---:|---:|
| Matemática | 3.499 | 3.530 |
| Física | 1.667 | 1.665 |
| História | 1.563 | 1.544 |
| Química | 1.320 | 1.310 |
| Biologia | 1.292 | 1.288 |
| Português | 1.104 | 1.020 |
| Administração | 1.053 | 435 |
| Geografia | 825 | 803 |
| Ciências | 609 | 568 |
| Sociologia | 584 | 562 |
| Filosofia | 513 | 506 |
| Informática | 505 | 505 |
| Inglês | 413 | 417 |
| Direito Civil | 393 | 393 |
| Direito Constitucional | 299 | 299 |
| Direito Penal | 290 | 290 |
| Contabilidade | 278 | 278 |
| Raciocínio Lógico | 232 | 232 |
| Literatura | 208 | 197 |
| Direito Administrativo | 200 | 200 |
| Artes | 185 | 150 |
| Espanhol | 159 | 156 |
| Francês | 75 | 75 |
| Economia | 0 | 618 |

## Gates futuros

- Teste do seed: toda matéria embarcada é um rótulo conhecido;
  economia = 618; nenhuma questão de macro/microeconomia em
  Administração.
- Runtime MMMLU: macro/microeconomia mapeia para `economia`, então
  busca futura não reintroduz o erro.
- A ferramenta é determinística e reexecutável (`--dry-run` mostra
  os números sem escrever).

## Limites honestos

- Questões interdisciplinares de probabilidade baixa mantêm o rótulo
  atual quando ele é defensável; a amostra estima ~15% ambíguas —
  nenhuma classificação única é "a correta" para elas.
- OAB continua agrupada em 4 matérias de Direito; separar as 20
  disciplinas oficiais exige matérias novas no catálogo (decisão de
  produto).
- Artes/literatura têm rótulos de treino contaminados (PAS/UnB);
  por isso nada foi movido para dentro delas.

## Pacote aprovado 2026-12-25 (Gabriel)

Diagnóstico profundo: OAB 40-43% em matéria errada, bancas
interdisciplinares 19,2% erradas claras na amostra, ETEC ~20%,
Ciências EM escondida. Pacote recomendado aprovado e aplicado
localmente (sem push): conjuntos permitidos determinísticos por
banca, principal+secundária (campo 18 da tupla, 2.541 linhas com
secundária), abstenção com quarentena, OAB fora das 4 matérias do
catálogo em quarentena (matérias agrupadas depois), ETEC incerta
em quarentena com área BNCC registrada, simulado FUVEST fora,
sites de respostas só como segundo voto, meta QA <3% errada clara
por banca nas amostras de calibração dos mapas em
`tools/subject-fix-2026-12-25/`.

Aplicação (`tools/apply-subject-fix-2026-12-25.py`): seed
17.191 -> **15.141** (oficiais 8.477, não oficiais marcadas
6.664); 8.278 mantidas, **1.089 reclassificadas**, **2.050 em
quarentena** (`tools/subject-quarantine-2026-12-25.json`, barreira
exata em `subject-quarantine-ids.ts` para cópias salvas). ETEC
própria de alta confiança: 380; pool vestibulinho: 1.334.
Matérias depois: Matemática 3.239, Física 1.630, História 1.428,
Química 1.255, Biologia 1.180, Português 755, Geografia 732,
Economia 618, Ciências 313, Direito Civil 202, Constitucional
222, Penal 185, Administrativo 174.
