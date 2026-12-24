**Português** | [English](README.en.md)

# goStudy

Plataforma de estudos pessoal, offline-first e local-first. Android primeiro (APK instalável), Windows depois. Sem backend, conta, sincronização em nuvem, colagem de chave de API nem distribuição em loja de aplicativos planejada: este repositório guarda a versão pessoal do Gabriel. Os dados de estudo vivem no aparelho (SQLite) e só mudam de dispositivo por arquivos `.studyprofile` transferidos manualmente pelo usuário.

> O GitHub não tem seletor de idioma nativo para repositório, então aqui vale a convenção padrão: este `README.md` é o português brasileiro (principal) e o [README.en.md](README.en.md) é a versão completa em inglês. Use os links no topo de cada arquivo para trocar.

## O que o app faz

- **Estudo sem marcação:** uma escolha de objetivo/trilha semeia matérias, módulos prontos, linhas de aula pré-computadas, questões e flashcards. Toque numa matéria e as aulas são oferecidas; toque em Praticar e as questões são sorteadas automaticamente.
- **Trilhas:** ENEM, vestibulares, concursos, ensino médio, ensino fundamental e vestibulinhos (ETEC, COTUCA, COTIL, IFSP, Pedro II, Colégio Militar, FAETEC, EPCAR e institutos semelhantes).
- **Praticar:** Questões do dia, Fixação, Revisar conteúdos, Desafie-se e Simulado, com questões oficiais primeiro, banco não oficial claramente marcado depois e IA como último recurso com teto e distratores plausíveis. Respostas nunca aparecem antes da tentativa.
- **Banco de questões:** cerca de 35 mil questões gated alcançáveis (oficiais de múltipla escolha, oficiais certo/errado e fontes não oficiais marcadas), deduplicação cruzada entre fontes, extração das provas e gabaritos oficiais de vestibulinhos conferindo o banco antes de extrair, e pacote offline automático (meta de 600 questões oficiais, consciente de Wi-Fi).
- **Loops de aprendizagem:** escada de exemplos resolvidos, feedback de distrator com nova tentativa de reparo, retorno espaçado das erradas, caderno de erros automático, domínio, calibração, flashcards com FSRS e animação de pilha de cartas de verdade.
- **Interface:** 4 abas em ilha flutuante (Início, Estudar, Praticar, Progresso), um herói em gradiente por tela, tipografia de leitura nas questões, 8 temas autênticos (incluindo Liquid Glass com blur real e Material 3), animações adaptadas à taxa de atualização da tela (60–144 Hz), acessibilidade e fonte grande.
- **IA como infraestrutura invisível:** gratuita e sem chaves por padrão; o aluno nunca escreve prompt. Chave própria é opcional e avançada. A busca de aulas no YouTube funciona sem chave.
- **Redação, planejamento e desempenho:** correção de redação ENEM C1–C5, agenda/Pomodoro, consistência (5 de 7 dias), marcos próximos honestos e planos se–então.

## Estado

Etapas 0–10, Refinamentos 1–2, refinamento de UI/UX, onboarding Primeira vitória, loops de aprendizagem e APK marco 0.1 (versão 1.1.0) implementados. O desenvolvimento segue no Expo Go até o MVP da próxima versão. A Etapa 12 (Windows, Tauri) não começou. O histórico detalhado está em [docs/](docs/README.md).

## Como rodar

Requisitos: Node.js ^22.13.0 || ^24.3.0 (Expo SDK 58), pnpm 9.15.4.

```bash
node tools/generate-assets.mjs   # restaura os PNGs de ícone/splash (byte a byte, SHA-256 conferido)
pnpm install
pnpm run typecheck && pnpm run lint && pnpm run test
pnpm dev   # servidor de desenvolvimento Expo; abrir no Expo Go no Android
```

Estrutura do monorepo: `apps/mobile` (Expo/React Native, Android), `packages/core` (domínio, schemas Zod, UUIDv7, portas), `packages/db` (schema/migrações/repositórios SQLite), `packages/profile` (formato .studyprofile), `packages/i18n` (pt-BR padrão, en-US), `packages/theme` (tokens de design), `packages/ai` (cadeia de IA sem chaves + chave própria opcional), `packages/discovery` (busca de aulas no YouTube sem chave, bancos oficial/não oficial, extração de vestibulinhos). Caminhos de build (EAS + Gradle local): [docs/BUILD.md](docs/BUILD.md).

## Documentação

Comece pelo [índice da documentação](docs/README.md). Documentos principais: [PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md), [ROADMAP.md](docs/ROADMAP.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [DATABASE.md](docs/DATABASE.md), [STUDYPROFILE_FORMAT.md](docs/STUDYPROFILE_FORMAT.md), [I18N.md](docs/I18N.md), [THEMING.md](docs/THEMING.md), [AI.md](docs/AI.md), [SECURITY.md](docs/SECURITY.md), [QUALITY.md](docs/QUALITY.md), [QUESTION-HOSTING.md](docs/QUESTION-HOSTING.md).

A documentação técnica e o código seguem em inglês; a interface do app é pt-BR por padrão com suporte a inglês, e a porta de entrada deste repositório é português primeiro.

## Regras de trabalho

- Implementar somente nas etapas explicitamente autorizadas; nunca adiantar etapa futura.
- Sem commits, pushes, publicação ou operações remotas no Git sem permissão explícita.
- A chave de assinatura e sua senha nunca entram neste repositório.
- Funcionalidade de verdade, não tela de demonstração; offline sempre que aplicável; testes nas funcionalidades importantes.
