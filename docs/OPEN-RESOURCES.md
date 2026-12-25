# Open resources — análise de plataformas (FMHY) e pacote implementado

Gabriel, 2026-12-24: analisar profundamente as plataformas listadas
no FMHY e adicionar funcionalidades úteis ao goStudy, **clean-room**:
nada de roubar código, espelhar site ou raspar conteúdo. Inspiração
em conceitos/UX, implementação própria, conteúdo só com licença.

## Análise ranqueada

| Plataforma | O que aproveitar | Licença / acesso | Decisão |
|---|---|---|---|
| **PhET** | Simulações interativas de Matemática/Física/Química/Biologia ligadas ao módulo; arquivo HTML único roda offline | Arquivos regulares CC BY-NC 4.0 (página atual de licenciamento; acordo antigo citava CC BY — vale o termo atual, mais restritivo), atribuição obrigatória, nome/logo só para atribuição. PhET-iO/Studio é licenciado à parte — fora | **Implementado**: download sob demanda do próprio PhET, cache permanente no aparelho, abertura offline em WebView, atribuição + licença visíveis, remover download |
| **OpenStax** | Teoria + exercícios por capítulo (Funções, Cinemática, Átomo, DNA) | CC BY-NC-SA 4.0, atribuição, derivados na mesma licença, sem ingestão em LLM sem permissão | **Link na fonte** por módulo; não copiar texto para dentro do app (evita SA sobre o app e tradução sem revisão) |
| **LibreTexts** | Teoria/exercícios por tópico, remixável | Predominantemente CC BY-NC-SA, varia por página | Link na fonte, conferindo página a página; sem importação em massa |
| **Wikiversidade** | Material em português, quizzes | CC BY-SA 4.0/GFDL, mídia varia, qualidade irregular | Link revisado pontual; importar só página revisada com atribuição |
| **Anki/AnkiDroid** | Interoperabilidade `.apkg`/CSV do próprio usuário | App aberto; cada baralho tem licença própria | Não baixar baralhos de terceiros; **import/export .apkg do usuário implementado** (docs/ANKI-APKG.md) |
| **Khan Academy** | Reforço por habilidade | CC BY-NC-SA com atribuição específica e aviso de gratuidade; sem API pública suportada para coleta | Só link externo futuro; nunca raspar nem embutir |
| **MIT OCW / Saylor / OpenLearn** | Cursos avançados | CC BY-NC-SA variando por curso | Catálogo de links futuro, pouca relevância ENEM/ETEC |
| **Museus open access** | Imagens legais Artes/História | Domínio público/CC0 por item | Frente de figuras, registrando obra/autor/licença |
| **CK-12, Quizlet, Studocu, Brainly, dumps** | — | Termos restritivos ou conteúdo de terceiros sem licença de redistribuição | **Rejeitados** |

## Implementado (2026-12-24)

- `apps/mobile/src/catalog/open-resources.ts` — registro curado
  chaveado por ID de módulo do catálogo: 30 simulações PhET +
  7 links de teoria aberta, cada um com fonte, licença e
  atribuição. Resolução matéria/módulo do perfil → catálogo
  reutiliza o mesmo matcher dos ícones (EF×EM incluído).
- `apps/mobile/src/services/open-resource-cache.ts` — download
  único do arquivo HTML regular do PhET (pt-BR/en), validação de
  tamanho (50 KB–12 MB) e conteúdo, cache em `documentDirectory`,
  remoção pelo aluno. Nada embutido no APK.
- `apps/mobile/src/components/catalog/open-resources-panel.tsx` —
  seção “Laboratório e teoria aberta” no módulo expandido
  (Estudar): baixar/abrir offline, abrir online, abrir teoria na
  fonte, licença e atribuição sempre visíveis, TalkBack pelos
  componentes existentes.
- Testes: módulos reais, licença/atribuição obrigatórias, IDs
  únicos, resolução nos dois locales, URL localizada, validação
  de download.

## Limites honestos

- Uso **não comercial** (CC BY-NC): se o goStudy um dia cobrar,
  simulações PhET e teoria NC precisam sair ou ser licenciadas.
- Simulação baixada é cópia local do aluno; o app não redistribui.
- Teoria aberta está majoritariamente em inglês; link, não tradução.
- Cobertura inicial: Matemática, Física, Química, Biologia,
  Geografia e Ciências EF. Expandir é curadoria, não scraping.
