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

## Recuperação ideia 8 (Gabriel autorizou, 2026-12-25)

Só volta o que tem classificação provada; nada de chute. Seed
15.141 -> **15.852** (oficiais 8.477 -> 8.791; não oficiais
marcadas 6.664 -> 7.061); quarentena 2.050 -> **1.339**
(`tools/subject-quarantine-2026-12-25.json` + barreira
`subject-quarantine-ids.ts` atualizados para os restantes).

Proveniência das linhas: 693 recuperadas do histórico do GitHub
`ImGxbs/goStudy` @ `47ea31b6fbd0616cd866e57570ac47e938b96284`
(2026-12-24, seed 17.266; `get_file_contents` nos chunks,
id/banca/enunciado/alternativas conferidos contra a quarentena)
e 18 na versão mais próxima do pré-fix 17.191, dos resgates de
figura de 2026-12-25 (`tools/figure-rescue-2026-12-25-*/results.json`:
1 ENEM + 14 UnB com figura; `tools/figure-rescue-prior-audits/`:
3 UnB ausentes em `47ea31b`). Limite honesto: correções de
figura/texto-base posteriores a `47ea31b` fora desses 18
resgates não estão nas linhas recuperadas. QA amostral estratificado
(2 por grupo, lidas com alternativas): disciplina/área coerentes;
1 enunciado OAB duplicado entre exames já existia no seed 17.191
(dedup do banco virtual mantém uma cópia).

### OAB agrupada: 397 de 399

Disciplina provada por bloco+conteúdo (alta 334, média 63;
**baixa 2 ficam em quarentena**: `oab:2011-04_14`,
`oab:2021-02-78`). Matérias agrupadas seed-only (sintéticas no
banco, como economia/francês; nunca matérias do catálogo), com a
disciplina exata no `provenanceNote` de cada linha e secundária
sugerida registrada sem virar pool:

| Matéria agrupada | Linhas | Disciplinas |
|---|---:|---|
| Ética Profissional | 54 | ética 54 |
| Direito Processual Civil | 43 | processo-civil 43 |
| Direito Processual Penal | 72 | processo-penal 72 |
| Direito do Trabalho | 39 | trabalho 36 + processo-trabalho 3 |
| Direito Empresarial | 36 | empresarial 36 |
| Direito Tributário e Financeiro | 42 | tributário 35 + financeiro 4 + previdenciário 3 |
| Direitos Especiais | 102 | ambiental 26 + consumidor 21 + ECA 19 + direitos-humanos 20 + internacional 16 |
| Filosofia do Direito | 9 | filosofia 9 |

Previdenciário entra em Tributário e Financeiro por ser custeio/
contribuição social (decisão documentada); a disciplina exata
continua no `provenanceNote`.

### Restritas area-only: 309 (campo 19 da tupla)

Área/parte macro provada, disciplina não provada: a principal
sugerida pelo classificador fica só no `provenanceNote`. A linha
vive no seed/banco sob a área provada (superfície de banca/área
do banco), mas `candidateMaterias` devolve `[]` e
seleção/atribuição/counts a excluem de Fixação, simulado por
matéria, counts do hub e stats por matéria — não existe superfície
de simulado só-banca/área no fill atual, então nada é fingido.

- ENEM 35: área determinística por era/dia/questão (2010-2016:
  D1 humanas 1-45/natureza 46-90, D2 linguagens 91-135; 2017+:
  D1 linguagens/humanas, D2 natureza) — humanas 24, natureza 9,
  linguagens 2.
- ENCCEJA EM 8: Ciências da Natureza pelo caderno EM Ciências
  (3 sugestões caíam fora da área: matemática/sociologia).
- UnB 266: parte macro determinística — humanidades
  (conhecimentos2/dia1/conhecimentos1e2) 151, natureza+matemática
  (conhecimentos3/dia2) 115.

### Incondicionais: 5

ENCCEJA EF Ciências 5: Ciências EF determinística pelo caderno,
principal `ciencias` (313 -> 318), subdisciplina sugerida não usada.

### Ficam fora: 1.339 (leitura editorial, sem chute)

FUVEST simulado 50 + FUVEST oficial 242, ETEC 489, PAS UnB 507,
Ciências EM 26 (UNICAMP 16, UPE 6, IME 2, EFOMM 1, EPCAR 1),
Ciências EF/órfãs 22 (CEFET-MG 16, COTIL 3, COTUCA 2, IFES 1),
IME 1, OAB baixa confiança 2.
