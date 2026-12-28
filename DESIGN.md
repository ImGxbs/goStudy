---
name: goStudy
version: 1.0.0
description: >-
  Identidade visual do goStudy em tokens verificáveis. Fonte de verdade do
  código: packages/theme/src/index.ts (goStudyBrand + initialDarkTheme) e
  apps/mobile/assets/icon.svg (monograma). Guia narrativo completo:
  docs/VISUAL-IDENTITY.md. Os prints aprovados por Gabriel (2026-12-23)
  são a especificação: cores, layout e fonte exatamente como nos prints.
colors:
  brand:
    noite: "#0B0714"
    faisca: "#FFFFFF"
    g-rosa: "#FF2D96"
    g-violeta: "#913CFF"
    s-laranja: "#FF8C00"
    s-rosa: "#FF2D6E"
  gradients:
    g: ["#FF2D96", "#913CFF"]
    s: ["#FF8C00", "#FF2D6E"]
    direction: "diagonal, canto superior esquerdo → inferior direito, sem terceira parada, sem inverter"
  neutrals:
    background: "#0B0714"
    surface: "#150F1F"
    surface-elevated: "#21242D"
    surface-variant: "#21242D"
    surface-container: "#1A1424"
    surface-bright: "#2B2E38"
    on-surface: "#FFFFFF"
    on-surface-muted: "#B8BDC9"
    outline: "#707888"
    divider: "#3A3E49"
    island-surface: "#24262D"
    island-border: "#3A3E49"
    island-selected: "#913CFF"
    on-island-selected: "#FFFFFF"
    cta-surface: "#FFFFFF"
    on-cta-surface: "#111318"
    chip-surface: "#21242D"
    chip-border: "#707888"
    badge-surface: "#21242D"
    glass-surface: "rgba(255,255,255,0.18)"
    glass-border: "rgba(255,255,255,0.30)"
  primary:
    primary: "#B276FF"
    on-primary: "#1E0538"
    primary-container: "#471F7E"
    on-primary-container: "#E4CEFF"
    secondary: "#FF76BB"
    on-secondary: "#38071F"
    secondary-container: "#6D1648"
    on-secondary-container: "#FFCAE5"
    tertiary: "#6CA4FF"
    on-tertiary: "#061A38"
    tertiary-container: "#193672"
    on-tertiary-container: "#CADEFF"
  semantic:
    success: "#59DB8F"
    success-container: "#084127"
    on-success-container: "#BFF1D4"
    warning: "#FFA940"
    warning-container: "#59320E"
    on-warning-container: "#FFE2BF"
    error: "#FF768B"
    error-container: "#68152A"
    on-error-container: "#FFCAD2"
  areas:
    home: { gradient: ["#075985", "#1E3A8A"], accent: "#7DD3FC", on-container-muted: "#7DD3FC" }
    study: { gradient: ["#047857", "#065F46"], accent: "#6EE7B7", on-container-muted: "#C1F5E0" }
    practice: { gradient: ["#BE185D", "#831843"], accent: "#F9A8D4", on-container-muted: "#FCD4EA" }
    planning: { gradient: ["#C2410C", "#7C2D12"], accent: "#FDBA74", on-container-muted: "#FEEDDB" }
    settings: { gradient: ["#0F766E", "#134E4A"], accent: "#5EEAD4", on-container-muted: "#B7F6EC" }
    ai: { gradient: ["#6D28D9", "#4C1D95"], accent: "#C4B5FD", on-container-muted: "#D3C8FE" }
  subject-palette:
    ["#7DD3FC", "#6EE7B7", "#FDBA74", "#F9A8D4", "#C4B5FD", "#5EEAD4", "#FF8C00", "#FF2D96"]
typography:
  font-family: "NotoSans"
  font-files: "apps/mobile/assets/fonts/ (Regular, Medium, SemiBold, Bold; embutida, offline)"
  display: 29
  title: 24
  heading: 17
  body: 15
  label: 14
  caption: 12
  line-height-multiplier: 1.35
  weights: { body: 400, emphasis: 600, title-cta: 700 }
  question-reading:
    stem-sp: "16-18"
    alternatives-sp: "15-17"
    base-text: "um passo abaixo do enunciado"
    metadata-sp: "12-13"
    line-height-min: 1.45
    surface: "card neutro, nunca gradiente"
shape:
  extra-small: 6
  small: 10
  medium: 13
  large: 20
  extra-large: 22
  card: 20
  hero: 22
  tile: 13
  chip: 999
  button: 999
  island: 999
  corner-curve: continuous
spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 }
elevation: { level0: 0, level1: 0, level2: 0, level3: 0, level4: 0, level5: 0 }
effects:
  decorative-shape-opacity: 0.10
  decorative-icon-opacity: 0
  glass-border-width: 1
  card-border-width: 0
  shadow-opacity: 0
motion:
  duration-ms: { instant: 100, short: 150, medium: 300, long: 500, celebration: 450 }
  intent-ms:
    {
      press: 100,
      selection: 180,
      feedback: 300,
      shake: 250,
      card: 300,
      flip: 320,
      entrance: 240,
      transition: 260,
      ambient: 1600,
      celebration: 520,
    }
  curves:
    one-ui: [0.22, 0.25, 0, 1]
    emphasized: [0.2, 0, 0, 1]
    decelerate: [0.05, 0.7, 0.1, 1]
    accelerate: [0.3, 0, 0.8, 0.15]
  springs:
    press: { damping: 18, stiffness: 420, mass: 0.9 }
    pop: { damping: 11, stiffness: 320, mass: 0.8 }
    gentle: { damping: 24, stiffness: 260, mass: 1 }
  accordion: { expand-ms: 240, collapse-ms: 180, chevron-ms: 200, slide-dp: 6, fade-fraction: 0.6, max-expand-ms: 360, max-collapse-ms: 280, reference-height-dp: 240, reduced-ms: 80, low-end-ms: 160 }
  stagger-ms: 30
  max-staggered-entrances: 6
  press: { scale: 0.97, translate-y: 2, hero-scale: 0.985 }
  haptics: [tap, select, success, warning]
accessibility:
  contrast-floor: "WCAG AA — texto corrido ≥4.5:1, texto grande/ícone ≥3:1, nos dois extremos de cada gradiente"
  measured:
    white-on-noite: "19.9:1"
    white-on-g-violeta: "4.89:1 (AA)"
    white-on-g-rosa: "3.5:1 (só texto grande/gráfico)"
    white-on-s-rosa: "3.6:1 (só texto grande/gráfico)"
    white-on-s-laranja: "2.3:1 (PROIBIDO para texto; usar #0B0714 = 8.5:1)"
  touch-target-min-dp: 48
  color-never-alone: true
  reduced-motion: "press→opacidade, flip/transição→crossfade, celebração→selo estático, shake→borda de aviso"
---

# DESIGN.md — goStudy

Especificação verificável da identidade visual. Se este arquivo e o código
divergirem, o código (`packages/theme/src/index.ts`) e os prints aprovados
vencem — e este arquivo deve ser corrigido na mesma entrega.

## Essência

Noite violeta de fundo, energia em gradiente só onde é "faça agora" (uma
superfície vívida por tela — orçamento de ênfase), faísca branca rara.
Vívido sem ser infantil, escuro sem ser pesado, arredondado sem ser mole.
O app decide e o aluno só estuda: a identidade nunca pede trabalho manual,
nunca culpa, nunca vende.

## Regras que os tokens carregam

- **Gradiente é ação, não decoração.** Dois gradientes oficiais da marca
  (`g` rosa→violeta, `S` laranja→rosa), diagonais, sem terceira parada.
  Heróis de área usam os pares aprofundados de `colors.areas` (texto branco
  AA nos dois extremos). Nunca gradiente sobre gradiente, nunca texto em
  gradiente sobre cor, nunca gradiente em questão.
- **Plano como os prints.** Elevação zero no tema padrão: sem sombra de
  card (também é performance — sombra Android em todo card custava scroll).
  Separação por superfície + hairline.
- **Ilha flutuante**: pílula `#24262D` borda `#3A3E49`, 4 abas com ícone e
  rótulo sempre visíveis, selecionado `#913CFF` + ícone preenchido (nunca
  cor sozinha). No Liquid Glass a ilha é translúcida de verdade — ver
  através dela é o material, não defeito.
- **CTA primário**: pílula branca `#FFFFFF` tinta `#111318` sobre herói;
  fora de herói, filled `#913CFF` texto branco. Um por tela, próximo passo
  em 1 toque, rótulo é verbo curto.
- **Monograma `gS`**: fonte `apps/mobile/assets/icon.svg`; respiro ≥1/4 da
  largura, mínimo 24dp colorido (abaixo, monocromático), nunca recolorir,
  esticar, girar ou remover faísca/recorte. Assinatura "goStudy" — nunca
  "GoStudy"/"GOSTUDY".
- **Leitura de questão** é tipografia de leitura (ver
  `typography.question-reading`), notação como na escola, resposta e
  explicação só depois da tentativa.
- **Movimento por intenção e frequência**: repetido é sutil (press 100ms,
  ≤3% squash), expressivo só no raro (celebração 520ms, só marco).
  Acompanha a taxa da tela (60/90/120Hz+), degrada efeito em aparelho
  fraco em vez de travar, só transform/opacity no driver nativo.
- **Temas mudam aparência apenas** — hierarquia, navegação e comportamento
  fixos. Liquid Glass translúcido real, Material 3 Expressive fiel ao critério Google (ver docs/THEMING.md), One UI
  squircle, Minimalista plano; o monograma não muda em nenhum.

## Voz

pt-BR direto e caloroso, frases curtas, verbo no começo, números honestos.
Nunca culpar, pressionar, esconder custo, pedir organização manual ou
transformar IA em vitrine (IA é infraestrutura invisível, sem prompt).

## Checklist de peça nova

1. Uma só superfície vívida? Gradiente oficial, diagonal?
2. Texto AA nos dois extremos e sobre o pior fundo (vidro)?
3. Monograma com respiro, ≥24dp, fundo permitido?
4. Questão neutra 16–18sp, resposta escondida até tentar?
5. Estado com ícone+rótulo, alvo ≥48dp?
6. Movimento por intenção, variante de movimento reduzido definida?
7. Voz pt-BR curta, próximo passo em 1 toque?
