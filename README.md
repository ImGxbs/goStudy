<p align="center">
  <img src="assets/repo-banner.png" alt="goStudy — Estude sem montar nada. O app monta o seu dia." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/vers%C3%A3o-0.3.1-FF2D96?style=flat-square&labelColor=150F1F" alt="versão 0.3.1">
  <img src="https://img.shields.io/badge/Android-APK-59DB8F?style=flat-square&labelColor=150F1F" alt="Android APK">
  <img src="https://img.shields.io/badge/dados-no%20aparelho-7DD3FC?style=flat-square&labelColor=150F1F" alt="dados no aparelho">
  <img src="https://img.shields.io/badge/conta-nenhuma-C4B5FD?style=flat-square&labelColor=150F1F" alt="nenhuma conta">
</p>

<p align="center">
  <a href="https://github.com/ImGxbs/goStudy/releases/download/v0.3.1/gostudy-0.3.1.apk"><img src="https://img.shields.io/badge/Baixar%20o%20APK-0.3.1-FFFFFF?style=for-the-badge&labelColor=913CFF" alt="Baixar o APK 0.3.1"></a>
  &nbsp;·&nbsp; <a href="https://github.com/ImGxbs/goStudy/releases">todas as releases</a>
</p>

<p align="center"><strong>Português</strong> | <a href="README.en.md">English</a></p>

Plataforma de estudos pessoal, offline-first e local-first. Android primeiro (APK instalável), Windows depois. Sem backend, conta, sincronização em nuvem, colagem de chave de API nem distribuição em loja de aplicativos planejada: este repositório guarda a versão pessoal do Gabriel. Os dados de estudo vivem no aparelho (SQLite) e só mudam de dispositivo por arquivos `.studyprofile` transferidos manualmente pelo usuário.

> O GitHub não tem seletor de idioma nativo para repositório, então aqui vale a convenção padrão: este `README.md` é o português brasileiro (principal) e o [README.en.md](README.en.md) é a versão completa em inglês. Use os links no topo de cada arquivo para trocar.

## Por onde começar

|  |  |
|---|---|
| 🟣 **Seu dia montado** | Aula + flashcards + questões do dia numa fila só, montada pelo app. Um toque começa; nada para marcar, revisar ou confirmar. |
| 🔴 **Provas anteriores reais** | 335 cadernos completos de 8 bancas (ETEC, ENEM, FUVEST, COTUCA, UNICAMP, COTIL, EsPCEx e UPE), fiéis ao caderno oficial — ordem, tempo e gabarito só no fim. |
| 🟠 **Praticar sem escolher** | Questões do dia, Fixação, Revisar conteúdos, Desafie-se e Simulado sorteados do que você está aprendendo. Oficiais primeiro; resposta nunca antes da tentativa. |

## O que o app faz

- **Estudo sem marcação:** uma escolha de objetivo/trilha semeia matérias, módulos prontos, linhas de aula pré-computadas, questões e flashcards. Toque numa matéria e as aulas são oferecidas; toque em Praticar e as questões são sorteadas automaticamente.
- **Trilhas:** ENEM, vestibulares, concursos, ensino médio, ensino fundamental e vestibulinhos (ETEC, COTUCA, COTIL, IFSP, Pedro II, Colégio Militar, FAETEC, EPCAR e institutos semelhantes).
- **Praticar:** Questões do dia, Fixação, Revisar conteúdos, Desafie-se e Simulado, com questões oficiais primeiro, banco não oficial claramente marcado depois e IA como último recurso com teto e distratores plausíveis. Respostas nunca aparecem antes da tentativa.
- **Provas anteriores:** 335 cadernos completos de 8 bancas reconstruídos dos cadernos e gabaritos oficiais (27.627 questões no banco, figuras baixadas sob demanda com cache permanente), com cronômetro, mapa de questões, pausa e retomada exata. Parcial nunca é maquiada de completa; anulada fica sem gabarito inventado.
- **Progresso que pede ação:** o ponto fraco mais urgente vira treino de 5 questões em 1 toque, semana sem culpa, nível/XP e conquistas — e o Desempenho completo organizado por pergunta, sem rolagem infinita.
- **Loops de aprendizagem:** escada de exemplos resolvidos, feedback de distrator com nova tentativa de reparo, retorno espaçado das erradas, caderno de erros automático, domínio, calibração, flashcards com FSRS e animação de pilha de cartas de verdade.
- **Interface:** 4 abas em ilha flutuante (Início, Estudar, Praticar, Progresso), um herói em gradiente por tela, tipografia de leitura nas questões, temas autênticos (Liquid Glass pelo critério Apple, com refração nativa nas gavetas e botões flutuantes; Material 3 Expressive pelo critério Google, seguindo as cores do sistema), animações adaptadas à taxa de atualização da tela (60–144 Hz), acessibilidade e fonte grande.
- **IA como infraestrutura invisível:** gratuita e sem chaves por padrão; o aluno nunca escreve prompt. Chave própria é opcional e avançada. A busca de aulas no YouTube funciona sem chave.
- **Redação, planejamento e desempenho:** correção de redação ENEM C1–C5, agenda/Pomodoro, consistência (5 de 7 dias), marcos próximos honestos e planos se–então.

## Estado

Versão **0.3.1** publicada como pré-release (APK `gostudy-0.3.1.apk`, Android, versionName 1.3.1): provas anteriores reais, Material 3 Expressive, Liquid Glass nas gavetas e as abas Início/Estudar/Praticar/Progresso redesenhadas. Etapas 0–10 e refinamentos implementados e aprovados no aparelho; o desenvolvimento segue no Expo Go entre marcos, com APK só em marco aprovado. A Etapa 12 (Windows, Tauri) não começou. O histórico detalhado está em [docs/](docs/README.md).

## Como rodar

Requisitos: Node.js ^22.13.0 || ^24.3.0 (Expo SDK 58), pnpm 9.15.4.

```bash
node tools/generate-assets.mjs   # restaura os PNGs de ícone/splash (byte a byte, SHA-256 conferido)
pnpm install
pnpm run typecheck && pnpm run lint && pnpm run test
pnpm dev   # servidor de desenvolvimento Expo; abrir no Expo Go no Android
```

Estrutura do monorepo: `apps/mobile` (Expo/React Native, Android), `packages/core` (domínio, schemas Zod, UUIDv7, portas), `packages/db` (schema/migrações/repositórios SQLite), `packages/profile` (formato .studyprofile), `packages/i18n` (pt-BR padrão, en-US), `packages/theme` (tokens de design), `packages/ai` (cadeia de IA sem chaves + chave própria opcional), `packages/discovery` (busca de aulas no YouTube sem chave, bancos oficial/não oficial, extração de vestibulinhos). Caminhos de build (EAS + Gradle local): [docs/BUILD.md](docs/BUILD.md).

O banner deste README (e o social preview do repositório) é gerado por `python3 tools/generate-repo-banner.py` a partir dos tokens de [DESIGN.md](DESIGN.md); os números das pílulas são reais e devem ser atualizados a cada marco.

## Documentação

Comece pelo [índice da documentação](docs/README.md). Documentos principais: [PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md), [ROADMAP.md](docs/ROADMAP.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [DATABASE.md](docs/DATABASE.md), [STUDYPROFILE_FORMAT.md](docs/STUDYPROFILE_FORMAT.md), [I18N.md](docs/I18N.md), [THEMING.md](docs/THEMING.md), [AI.md](docs/AI.md), [SECURITY.md](docs/SECURITY.md), [QUALITY.md](docs/QUALITY.md), [QUESTION-HOSTING.md](docs/QUESTION-HOSTING.md), [PAST-EXAMS-0.3.1.md](docs/PAST-EXAMS-0.3.1.md).

A documentação técnica e o código seguem em inglês; a interface do app é pt-BR por padrão com suporte a inglês, e a porta de entrada deste repositório é português primeiro.

## Regras de trabalho

- Implementar somente nas etapas explicitamente autorizadas; nunca adiantar etapa futura.
- Sem commits, pushes, publicação ou operações remotas no Git sem permissão explícita.
- A chave de assinatura e sua senha nunca entram neste repositório.
- Funcionalidade de verdade, não tela de demonstração; offline sempre que aplicável; testes nas funcionalidades importantes.
