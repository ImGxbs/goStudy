# Identidade visual do goStudy

Guia de marca e de interface. A fonte de verdade do monograma é
`apps/mobile/assets/icon.svg`; os tokens vigentes da interface vivem em
`packages/theme/src/index.ts` (tema padrão `initial-dark`) e o sistema de
temas está descrito em [THEMING.md](THEMING.md) e o ícone em
[APP-ICON.md](APP-ICON.md). Este documento **não altera código nem tokens**:
ele nomeia a marca, fixa regras de uso e mostra como a paleta do ícone se
harmoniza com os tokens atuais. Prévia visual:
`~/workspace/imagine_media/gostudy-visual-identity.png` (gerada por
`tools/visual-identity-preview.py`, desenho em PIL a partir desta paleta —
não é captura do app).

## 1. Essência

goStudy é um companheiro de estudo que já chega pronto: o aluno toca e
estuda, sem montar, marcar ou confirmar nada antes. A identidade traduz
isso em três sinais:

- **Noite violeta** (`#0B0714`): fundo profundo, calmo, de foco — a tela
  some e o conteúdo acende.
- **Energia em gradiente**: rosa → violeta (o `g`) e laranja → rosa (o
  `S`) são o impulso de começar agora. Gradiente = "faça agora"; o resto
  da tela fica neutro (orçamento de ênfase, ver
  [EMPHASIS-MOTION-TOKENS.md](EMPHASIS-MOTION-TOKENS.md)).
- **Faísca branca**: o momento da primeira vitória — pequena, rara e
  sempre branca. Se tudo brilha, nada brilha.

Tom visual: vívido sem ser infantil, escuro sem ser pesado, arredondado
sem ser mole. Referências de linguagem (não de cópia): cards grandes
coloridos estilo One UI Home Up, menu-ilha flutuante, materiais
autênticos por tema (Liquid Glass translúcido de verdade, Material 3
tonal de verdade).

## 2. Paleta da marca (ícone — exata)

| Token de marca | Hex | Papel | Uso |
| --- | --- | --- | --- |
| `brand/noite` | `#0B0714` | Fundo da marca | Fundo do ícone/splash, telas de marca, texto sobre cores vivas claras |
| `brand/g-rosa` | `#FF2D96` | Início do gradiente do `g` | Destaque gráfico, início de gradiente, acento sobre fundo escuro |
| `brand/g-violeta` | `#913CFF` | Fim do gradiente do `g` | Fim de gradiente, seleção/ênfase (seleção/ilha usa o violeta exato) |
| `brand/s-laranja` | `#FF8C00` | Início do gradiente do `S` | Energia/começo, início de gradiente, acento sobre fundo escuro |
| `brand/s-rosa` | `#FF2D6E` | Fim do gradiente do `S` | Fim de gradiente, ponte entre laranja e rosa do `g` |
| `brand/faisca` | `#FFFFFF` | Faísca e texto principal | Faísca do monograma, títulos sobre fundo escuro/gradiente profundo, CTA pílula branca |

### Regras dos gradientes

- **Dois gradientes oficiais, sempre diagonais** (canto superior esquerdo
  → inferior direito, como no SVG): `g: #FF2D96 → #913CFF` e
  `S: #FF8C00 → #FF2D6E`. Não inverter a ordem, não girar para
  horizontal/vertical em peças de marca, não adicionar terceira parada.
- Gradiente é **superfície de ação**, não decoração de fundo: hero da
  tela, card "do agora", monograma, celebração. Uma superfície vívida por
  tela (orçamento de ênfase); as demais demovem para neutro + tinta do
  acento.
- Texto sobre gradiente: branco só onde o contraste fecha AA nos **dois**
  extremos (ver §9). Sobre `#FF8C00` e `#FF2D96` puros, texto branco
  pequeno **não** fecha AA — nesses trechos usa-se texto `#0B0714` ou
  aprofunda-se o gradiente (é o que os gradientes de área da UI fazem).
- Nunca gradiente sobre gradiente, nunca texto em gradiente sobre fundo
  colorido, nunca gradiente em texto corrido/questão (leitura é neutra).
- Em temas claros/minimalista, a marca aparece no monograma e em acentos
  profundos; o fundo claro não recebe os gradientes vivos em área grande.

## 3. Acentos de área (harmonizados)

A UI atual já aprofunda a energia da marca em pares que sustentam texto
branco AA nos dois extremos. Eles são a tradução funcional da paleta —
Praticar é o rosa da marca aprofundado, IA é o violeta do `g`
aprofundado, Planejamento é o laranja do `S` aprofundado; Início,
Estudar e Configurações completam o círculo cromático na mesma
saturação/profundidade para nenhuma área "gritar" mais que as outras.

| Área | Gradiente UI (vigente) | Acento | Texto secundário | Parente na marca |
| --- | --- | --- | --- | --- |
| Início | `#2460C4 → #1D448E` | `#6CA4FF` | `#E0F2FE` | Céu noturno sobre `#0B0714` |
| Estudar | `#057739 → #06582E` | `#4CD887` | `#D1FAE5` | Verde-foco (contraponto frio) |
| Praticar | `#9D5708 → #C22458` | `#FF6C9A` | `#FCE7F3` | `#FF2D96`/`#FF2D6E` aprofundados |
| Planejamento | `#8A690A → #54400E` | `#FFD64C` | `#FFEDD5` | `#FF8C00` aprofundado |
| Configurações | `#057373 → #065659` | `#4CD4CD` | `#CCFBF1` | Verde-azulado calmo |
| IA | `#C22476 → #702FC4` | `#B276FF` | `#EDE9FE` | `#913CFF` aprofundado |

Regras: título branco, subtítulo no tom claro da área, ícone em tile de
vidro (branco 18% + borda 30%), decoração translúcida branca (círculos
10%, ícone grande vazando 16%). Acento serve para ícone/detalhe sobre
neutro — não para texto corrido. Paleta de matérias vigente (sobre fundo
escuro): `#60A5FA`, `#34D399`, `#FBBF24`, `#FB7185`, `#A78BFA`,
`#22D3EE`, `#FB923C`, `#A3E635` — sempre acompanhada de nome/ícone, nunca
cor sozinha como significado.

## 4. Neutros e semânticos (tema padrão vigente)

| Papel | Token | Hex | Uso |
| --- | --- | --- | --- |
| Fundo da tela | `background` | `#0B0714` | Canvas das telas, noite da marca |
| Superfície | `surface` | `#150F1F` | Cards neutros, listas |
| Superfície elevada | `surfaceElevated` | `#211A2E` | Cards sobre cards, campos |
| Variante | `surfaceVariant` | `#2A2138` | Chips, trilhos |
| Texto principal | `onSurface` | `#FFFFFF` | Títulos e corpo |
| Texto secundário | `onSurfaceMuted` | `#CEC4DE` | Subtítulos, metadados (AA sobre superfícies) |
| Contorno | `outline` | `#707888` | Borda que identifica controle (≥3:1) |
| Divisor | `divider` | `#2B2F39` | Separação sutil, nunca única borda de controle |
| Primário | `primary` | `#A78BFA` | Acento violeta legível sobre escuro |
| Seleção/ilha | `islandSelected` | `#913CFF` | Segmento selecionado, botão filled |
| Ilha | `islandSurface`/`islandBorder` | `#24262D` / `#3A3E49` | Menu flutuante |
| CTA | `ctaSurface`/`onCtaSurface` | `#FFFFFF` / `#111318` | Pílula branca sobre hero colorido |
| Vidro | `glassSurface`/`glassBorder` | branco 18% / 30% | Tile de ícone sobre gradiente |

Semânticos (fundo escuro): sucesso `#7BD88F` sobre container `#173D24`
(texto `#C9F2D4`); aviso `#F2C94C` / `#453A12` / `#FBEFC0`; erro
`#F28B82` / `#4A201D` / `#FFD9D4`. Acerto/erro nunca são só cor: ícone +
texto + movimento (bounce gentil / shake leve) acompanham. Erro não
"pune": sem buzz de erro — o háptico é `warning`.

## 5. Logo e monograma

- **Monograma `gS`**: `g` minúsculo em gradiente rosa→violeta
  entrelaçado com `S` maiúsculo laranja→rosa, recorte em `#0B0714`
  separando as letras, faísca branca no canto superior direito. Fonte:
  `apps/mobile/assets/icon.svg` (viewBox 1024). Não redesenhar à mão,
  não trocar as cores entre as letras, não remover a faísca nem o
  recorte — é ele que mantém a leitura em 48px.
- **Assinatura**: monograma + "goStudy" (g minúsculo, S maiúsculo, resto
  minúsculo; nunca "GoStudy", "GOSTUDY" ou "go study"). Em texto corrido,
  **goStudy**.
- **Área de respiro**: margem livre de pelo menos **1/4 da largura do
  monograma** em todos os lados (no ícone, a zona segura adaptativa de
  72% já garante isso). Nada entra no respiro: nem texto, nem borda de
  card, nem outra faísca.
- **Tamanhos mínimos**: monograma colorido ≥ 24dp em tela (ícone de app
  legível a 48px); abaixo disso, usar versão monocromática
  (`monochrome-icon.png`) ou só a faísca. Assinatura completa ≥ 96dp de
  largura.
- **Fundos permitidos**: `#0B0714`, preto, superfícies neutras escuras e,
  na versão monocromática/tinted do sistema, o fundo que o SO impõe. Em
  fundo claro, monograma dentro de um tile `#0B0714` arredondado — nunca
  os gradientes soltos sobre branco (o laranja some).
- **Não fazer**: esticar/condensar, girar, aplicar sombra/contorno,
  trocar gradiente por cor chapada (fora das versões mono do sistema),
  colocar sobre foto/gradiente concorrente, recolorir por área/matéria,
  usar a faísca como bullet repetido, animar o monograma em loop.

## 6. Tipografia

Fonte do sistema (`System`) em todos os temas — zero download, leitura
nativa em cada plataforma; a personalidade vem de escala, peso e
espaçamento, não de fonte decorativa. Escala do tema padrão (sp/dp):

| Papel | Tamanho | Uso |
| --- | --- | --- |
| `display` | 36 | Saudação/hero, número grande de progresso |
| `title` | 28 | Título de tela |
| `headline` | 28→24 por tema | Título de seção grande |
| `heading` | 19 | Título de card |
| `body` | 16 | Corpo, listas |
| `label` | 14 | Botão, chip, aba da ilha (rótulo sempre visível) |
| `caption` | 12 | Metadado, legenda |

Entrelinha base 1,35×; tracking levemente negativo em display (−0,5) e
título (−0,3), zero no corpo. Pesos: 700 títulos/CTA, 600 ênfase de
card, 400 corpo — sem itálico decorativo.

**Leitura de questão é tipografia de leitura, não de título**: enunciado
16–18sp, alternativas 15–17sp, texto-base um passo abaixo do enunciado,
metadados 12–13sp, entrelinha ≥1,45×, sobre card neutro. Alternativas
nunca empurradas para fora da tela pelo enunciado; notação matemática
como se aprende na escola (fração empilhada, expoente elevado), nunca
adaptação em texto. Resposta/explicação só depois da tentativa (ou atrás
de spoiler desligado por padrão) — também é regra visual: nenhum
preview mostra gabarito.

A escala respeita o tamanho de fonte do sistema + ajuste no app; layout
sobrevive a fontes grandes sem cortar texto (containers flexíveis, sem
altura fixa de texto).

## 7. Forma, espaçamento e movimento (tokens vigentes)

- **Forma**: raios 6/10/18/26/34/full; semânticos — card 34, hero 34,
  chip/botão/ilha full (pílula), tile de ícone 19; cantos contínuos
  (squircle) onde a plataforma suporta. Card grande e arredondado é
  assinatura; canto reto só em mídia/questão quando o conteúdo pede.
- **Espaçamento**: escala de 4pt — `xs 4, sm 8, md 16, lg 24, xl 32,
  xxl 48`. Margem de tela 16–24, respiro interno de card 16–20, grade de
  hubs em 2 colunas. Alvo de toque ≥ 48dp.
- **Elevação**: níveis 0/1/3/6/8/12; no escuro, elevação lê mais por
  superfície mais clara + hairline do que por sombra pesada.
- **Movimento por intenção** (nunca número solto): press 100ms,
  seleção 180ms, card/flip/transição ~300–320ms, feedback 300ms, shake
  250ms, celebração 520ms (rara, só marco), ambiente 1600ms. Curvas:
  One UI `cubic-bezier(0.22, 0.25, 0, 1)`, emphasized
  `cubic-bezier(0.2, 0, 0, 1)`. Cascata de entrada 45ms, no máximo 8
  itens. Regra da frequência: o que se repete dezenas de vezes é sutil
  (≤3% de squash); expressivo só no raro. Animação acompanha a taxa da
  tela (60/90/120Hz+) e degrada efeito em aparelho fraco em vez de
  travar; só transform/opacity no driver nativo.
- **Hápticos**: exatamente 4 — `tap`, `select`, `success`, `warning`.

## 8. Componentes

- **Ilha (navegação)**: pílula flutuante descolada das bordas,
  `#24262D` + borda `#3A3E49`, 4 abas (Início, Estudar, Praticar,
  Progresso) com ícone **e rótulo sempre visíveis**; selecionado =
  segmento `#913CFF` + ícone preenchido + estado de acessibilidade
  (nunca cor sozinha). Indicador desliza com spring gentil. No Liquid
  Glass, a ilha é translúcida de verdade e o conteúdo aparece através
  dela — isso é o material, não defeito.
- **CTA primário**: pílula branca `#FFFFFF` com texto `#111318` sobre
  hero colorido; fora de hero, filled violeta `#913CFF` com texto
  branco. Um CTA primário por tela — o próximo passo óbvio em 1 toque.
- **Botões**: filled / tonal (`primaryContainer #4C1D95`, texto
  `#EDE9FE`) / outlined (borda `outline`). Press: escala 0,97 +
  deslocamento 2dp, spring de volta. Rótulo é verbo curto ("Continuar",
  "Praticar agora"), nunca "Clique aqui".
- **Cards**: hero em gradiente da área (tile de vidro, título branco,
  subtítulo claro da área, CTA pílula, decoração translúcida vazando no
  canto inferior direito); card de conteúdo neutro `#150F1F`; card
  compacto demovido = neutro + tinta do acento + hairline. Destaque
  nunca vazio, nem para usuário novo (flashcard devido vira destaque).
- **Chips**: pílula `surfaceVariant` com borda `outline`; selecionado =
  `#913CFF` + texto branco + marca de seleção. Chip informa estado
  (matéria, nível, "preparando/pronto") sem virar botão disfarçado.
- **Progresso**: trilho neutro, preenchimento no acento da área (ou
  gradiente da marca em marco), número sempre junto — barra sozinha não
  comunica.
- **Questão**: card neutro, enunciado em leitura (§6), alternativas como
  linhas tocáveis ≥48dp; selecionada ganha contorno/acento; após
  responder, acerto/erro com ícone + texto + explicação, e reparo
  (tentar de novo) antes de revelar quando houver.

## 9. Acessibilidade (AA é piso, não meta)

- Contraste WCAG AA: texto corrido ≥ 4,5:1; texto grande/ícone ≥ 3:1 —
  testado por programa em todos os temas, nos dois extremos de cada
  gradiente de área e, no vidro, composto sobre o pior fundo ambiente.
  Referências medidas: branco sobre `#0B0714` = 19,9:1; `#CEC4DE` sobre
  `#0B0714` = 10,6:1; branco sobre `#913CFF` = 5,7:1; branco sobre
  `#913CFF` = 4,9:1 (AA); branco sobre `#FF2D96` = 3,5:1 e sobre
  `#FF2D6E` = 3,6:1 (só texto grande/gráfico); branco sobre `#FF8C00` =
  2,3:1 (**proibido** para texto — usar `#0B0714`, que dá 8,5:1).
- Cor nunca é o único sinal: seleção, acerto/erro, vencimento e estado
  têm ícone, rótulo ou forma junto.
- Movimento reduzido do sistema/app: press vira só opacidade, flip e
  transição viram crossfade, celebração vira selo estático, shake vira
  borda de aviso — o significado muda de canal, não some.
- Rótulos e papéis de acessibilidade em todo elemento interativo,
  localizados (pt-BR primeiro, en-US junto); ordem de leitura = ordem
  visual; foco visível onde houver teclado (Windows depois).

## 10. Adaptação por tema/material

Temas mudam **aparência apenas** — hierarquia, navegação, posição e
comportamento são fixos. Oito temas + seguir o sistema; espaçamento e
movimento compartilhados por construção.

- **goStudy (padrão)**: esta identidade — preto, gradientes vivos de
  área, vidro nos tiles, CTA branco, ilha violeta.
- **Liquid Glass**: translucidez real (superfícies rgba alpha < 0,6)
  sobre gradiente ambiente colorido (`#1D4ED8`, `#913CFF`, `#DB2777`,
  `#0D9488` a 60%), highlight especular na borda superior, blur nativo
  só onde é seguro/barato (header e barra fixa, com fronteira de erro);
  cards/ilha/chips são vidro translúcido sem blur — ver através, sem
  crash. Texto continua AA composto sobre o pior fundo; superfícies que
  flutuam sobre conteúdo usam vidro escuro mais denso (alpha ~0,59).
- **Material 3 (claro/escuro)**: sistema tonal baseline fiel (primary
  `#6750A4`/`#D0BCFF`, escada surface-container, forma 4/8/12/16/28,
  elevação tonal, state layers 8%/10%, indicador pílula atrás do ícone).
  Sem gradiente nem decoração — autenticidade acima de marca.
- **One UI (claro/escuro)**: squircle generoso (card 30, hero 38),
  sombras suaves e largas, cards pastel, pílula azul.
- **Minimalista (claro/escuro)**: plano, sem gradiente/decoração/sombra,
  hairlines, raios contidos; a marca sobrevive no monograma e na voz.

Em qualquer tema, o monograma e a faísca não mudam; o que muda é o
material ao redor deles.

## 11. Voz

Português brasileiro direto, caloroso e sem burocracia — o app decide e
o aluno estuda. Frases curtas, verbo no começo, zero jargão de sistema
(nada de "sincronizando entidades" ou "configurar provedor").

- **Faça**: "Continue de onde parou", "Questões do dia — 5 questões, uns
  4 minutos", "Quase! O erro foi o sinal — tenta de novo?", "Primeira
  vitória: você já estudou hoje."
- **Não faça**: culpar ("Você falhou de novo"), pressionar ("Última
  chance!"), esconder o custo ("Grátis*" com asterisco), pedir trabalho
  manual ("Organize seus módulos para começar"), mostrar resposta antes
  da tentativa, ou transformar IA em vitrine ("Pergunte qualquer coisa
  à IA") — IA é infraestrutura invisível, sem prompt do aluno.
- Números honestos e próximos: tempo estimado, contagem de questões e
  progresso real; celebração proporcional ao marco, sem confete a cada
  toque. Erro é informação, não punição.

## 12. Checklist rápido de peça nova

1. Uma só superfície vívida? Gradiente oficial, diagonal, sem terceira
   parada?
2. Texto AA nos dois extremos do gradiente e sobre o pior fundo (vidro)?
3. Monograma com respiro de 1/4, ≥24dp, fundo permitido, sem recolorir?
4. Leitura de questão neutra, 16–18sp, resposta escondida até tentar?
5. Seleção/estado com ícone+rótulo, não só cor? Alvo ≥48dp?
6. Movimento por intenção, sutil no repetido, variante de movimento
   reduzido definida?
7. Voz pt-BR curta e encorajadora, próximo passo em 1 toque?
