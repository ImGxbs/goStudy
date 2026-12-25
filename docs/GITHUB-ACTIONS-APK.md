# Gerar o APK pelo GitHub Actions (do celular)

Workflow manual (`.github/workflows/build-apk.yml`) para compilar o
APK do goStudy na nuvem do GitHub e baixar o arquivo pelo celular,
sem precisar do computador. Ele **não** substitui o processo atual
(Expo Go para testar, APK só em marcos aprovados) — é só mais um
caminho de build, ao lado do local descrito em
[BUILD.md](BUILD.md).

> Estado: o workflow foi criado e validado localmente (sintaxe e
> revisão), mas **ainda não foi executado** e o arquivo ainda precisa
> ser enviado ao GitHub (push aprovado pelo Gabriel; o conector
> atual não tem permissão de `workflow`). A primeira execução é o
> teste de verdade — se algo falhar nela, o log da execução diz em
> qual passo.

## Os dois modos

| Modo | Secrets? | Assinatura | Para quê |
|---|---|---|---|
| `release` (padrão) | Sim, os 4 abaixo | Sua keystore de release | APK de verdade: instala por cima do app atual, mantendo os dados |
| `debug` | Não | Chave de teste gerada no runner | Só testar se compila/abre, em aparelho ou emulador descartável |

O APK `debug` **não instala por cima** do goStudy de release
(assinatura diferente). Para instalar ele seria preciso desinstalar
o app atual antes — e isso **apaga os dados locais** (progresso,
flashcards). Não faça isso no seu aparelho principal.

Nos dois modos o APK é só `arm64-v8a` (o seu S24+ e praticamente
todo Android atual), igual aos builds locais.

## Configuração única: os 4 secrets (só para release)

A keystore de release **nunca** entra no repositório. Ela vive como
secret do GitHub, decodificada só dentro do runner efêmero durante
o build e apagada no fim. Se qualquer secret faltar, o build
`release` falha antes de compilar — nunca cai para a chave debug
(fail-closed, mesma regra do build local).

Secrets exatos (nomes idênticos aos das propriedades `GOSTUDY_*` do
build local):

| Secret | Conteúdo |
|---|---|
| `GOSTUDY_KEYSTORE_BASE64` | O arquivo da keystore codificado em base64 (uma linha só) |
| `GOSTUDY_STORE_PASSWORD` | Senha da keystore |
| `GOSTUDY_KEY_ALIAS` | Alias da chave dentro da keystore |
| `GOSTUDY_KEY_PASSWORD` | Senha da chave |

### 1. Gerar o base64 (uma vez, no computador)

Base64 **não é criptografia** — é só uma codificação. Quem tiver
esse texto tem a sua keystore. Trate como a própria chave: nunca
cole em chat, issue, commit ou print; copie direto para o GitHub e
limpe a área de transferência depois.

No computador onde está a keystore:

```bash
# Linux
base64 -w0 caminho/para/gostudy.keystore | xclip -selection clipboard
# macOS
base64 -i caminho/para/gostudy.keystore | pbcopy
# Sem copiar automático (mostra na tela; copie com cuidado):
base64 -w0 caminho/para/gostudy.keystore
```

### 2. Cadastrar os secrets (pode ser pelo celular)

1. Abra o repositório privado `ImGxbs/goStudy` no navegador do
   celular (ou app do GitHub, se a opção aparecer).
2. **Settings → Secrets and variables → Actions**.
3. **New repository secret**, um de cada vez, com os nomes exatos da
   tabela acima, colando o valor.
4. Depois de salvar, o GitHub **não mostra o valor de novo** — só
   permite substituir ou apagar. Isso é esperado.
5. Limpe a área de transferência do computador/celular.

Lembrete que continua valendo: mantenha a keystore e as senhas com
backup em pelo menos dois lugares seguros. O secret do GitHub
**não** é backup (não dá para ler de volta); perder a keystore
significa nunca mais atualizar o app instalado.

## Gerar um APK (pelo celular, depois da configuração)

1. Repositório → aba **Actions** → **Build APK** (menu lateral).
2. Botão **Run workflow**.
3. Escolha:
   - **variant**: `release` para o APK de verdade; `debug` só para
     teste descartável.
   - **version_name / version_code** (opcionais): vazio usa o que
     está no `apps/mobile/app.json` (hoje `1.2.0`, versionCode `3`).
     Preencha só se quiser uma versão diferente **neste build** —
     o valor não é commitado de volta. Para o Android aceitar
     instalar por cima, o `versionCode` precisa ser **maior** que o
     do app já instalado; depois, lembre de atualizar o `app.json`
     no repositório para os dois não divergirem.
4. **Run workflow** e aguarde a execução terminar (build Android
   completo na nuvem: pode levar vários minutos; o limite do job é
   60).
5. Abra a execução concluída → seção **Artifacts** → baixe
   `gostudy-apk-release-<número>` (zip com
   `gostudy-<versão>-code<código>-release-arm64.apk` dentro).
   Artifacts expiram em **14 dias** — baixe e guarde o APK se
   quiser manter.
6. Extraia o zip, abra o `.apk` no celular e instale por cima do
   app atual (dados preservados, mesma assinatura).

Se a execução falhar, abra o passo vermelho: as mensagens dizem o
que faltou (ex.: nome do secret ausente) sem nunca mostrar valores.

## Segurança, em resumo

- Só roda manualmente (`workflow_dispatch`): disparar exige acesso
  de escrita ao repositório. Não roda em push nem em pull request,
  então secrets nunca são expostos a forks/PRs.
- Permissão mínima (`contents: read`); o APK sai como artifact,
  nada é commitado nem publicado como release.
- Actions de terceiros fixadas por SHA completo (versão em
  comentário), resolvidos via API do GitHub em 2026-12-24:
  `actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1,
  `actions/setup-node` v7.2.0, `actions/setup-java` v6.3.0,
  `actions/upload-artifact` v7.0.2. Atualizar = trocar SHA e
  comentário juntos, conferindo o novo SHA na página da action.
- Senhas chegam ao Gradle por variáveis de ambiente
  (`ORG_GRADLE_PROJECT_GOSTUDY_*`), nunca por linha de comando nem
  arquivo no repositório; o GitHub mascara os valores nos logs e
  nenhum passo imprime secret.
- A keystore decodificada fica fora do workspace
  (`$RUNNER_TEMP`, permissão restrita) e é apagada ao fim do job,
  mesmo em caso de falha. O runner é descartado de qualquer forma.
- Node 24 (engines do projeto: `^22.13 || ^24.3 || ^26 || >=27`,
  Expo SDK 58), JDK 17 (Temurin), pnpm pela versão do
  `packageManager` (9.15.4), instalação com lockfile congelado,
  `expo prebuild` gerando o `android/` (que não é commitado) e
  `tools/sync-android-icons.py` antes do Gradle, como no build
  local.
- Opcional, se um dia quiser uma trava extra: mover os secrets
  para um *environment* chamado `release` com aprovação manual.
  Para uso pessoal solo isso só adiciona um toque a mais; o
  desenho atual já é fail-closed.

## Limites conhecidos (primeira execução)

- Nunca executado ainda: a primeira rodada pode revelar ajustes
  (ex.: download de SDK/NDK pelo runner, tempo de build). O
  `debug` é o jeito de testar o pipeline sem tocar nos secrets.
- Sem cache do Gradle (o `android/` é gerado no job), então cada
  build baixa dependências Android de novo — mais lento, porém
  simples e previsível.
- O arquivo `.github/workflows/build-apk.yml` (como o `ci.yml`)
  está só local até um push aprovado com permissão de `workflow`;
  enquanto isso, a aba Actions não mostra o **Build APK**.
