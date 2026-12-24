# APK 0.2 no GitHub — plano de publicação (preparado, aguardando aprovação da interface)

Gabriel (2026-12-24): depois da interface aprovada e pushada, o APK 0.2
fica disponível no GitHub para baixar e instalar.

## Limitação binária (verificada)

- O conector do GitHub só grava texto UTF-8: binário enviado por ele
  corrompe (testado com WebP em 2026-12-24). Não existe ferramenta de
  criar release nem de subir asset no catálogo atual do conector —
  só leitura (`list_releases`, `get_release_by_tag`, `get_latest_release`).
- Base64 no repositório (como as figuras) não serve para APK: ~42 MB
  viram ~56 MB de texto em pedaços, não instala direto e incha o repo.
  Rejeitado, exceto emergência.

## Caminho recomendado: release manual do Gabriel (5 minutos)

1. Muse builda local assinado (mesma chave do 0.1, fora do repo):
   `versionName 1.2.0`, `versionCode 3`, arquivo `gostudy-0.2.apk`,
   entrega aqui na conversa + SHA-256.
2. Gabriel, no GitHub `ImGxbs/goStudy`: **Releases → Draft a new release**.
3. Tag `v0.2`, título `goStudy 0.2`, notas abaixo.
4. Arrastar `gostudy-0.2.apk` em **Attach binaries** → **Publish release**.
5. Muse verifica sem login: asset responde 200, tamanho e SHA-256
   conferem com o build local.
6. Gabriel baixa pelo celular e instala **por cima** do 0.1 (sem
   desinstalar), confere perfil/progresso/migração. Antes: exportar
   `.studyprofile` por segurança.

URL final: `https://github.com/ImGxbs/goStudy/releases/tag/v0.2`
Download direto:
`https://github.com/ImGxbs/goStudy/releases/download/v0.2/gostudy-0.2.apk`

## Alternativa futura: GitHub Actions builda e publica

Workflow manual (`workflow_dispatch`) compila na nuvem e sobe o asset
com `gh release upload`. Pré-requisitos, decisão do Gabriel:

- Permissão de workflows para a integração (hoje 403; o `ci.yml`
  local segue fora do repo por isso) ou ele sobe o YAML pela interface.
- APK assinado exige keystore + senhas como **secrets** do repositório
  público (secrets não são visíveis, mas é confiar a chave ao GitHub).
  Sem isso, a nuvem só gera APK de teste não assinado, que **não**
  instala por cima do 0.1 assinado.
- Enquanto isso não for decidido, build local + release manual é o
  caminho seguro. Backup da chave em 2 lugares continua pendente e
  é pré-requisito de qualquer caminho.

## Notas da release (rascunho pt-BR)

```markdown
## goStudy 0.2

- Banco de questões auditado: 17.266 questões, figuras extraídas das
  provas oficiais e baixadas sob demanda, textos de apoio anexados.
- Temas autênticos: Liquid Glass, One UI e Material seguindo as cores
  do aparelho; carrossel de flashcards de volta na Home.
- Tela de responder renovada: alternativas em card, texto de apoio
  dobrável, mapa de questões do simulado, leitura em voz alta compacta
  e figura com botão Ampliar.
- Instale por cima da versão anterior, sem desinstalar, para manter
  seu progresso. Android 10 ou superior.
```

## Sequência combinada

1. Gabriel testa e aprova a interface (pacote 2) no Expo Go.
2. Push autorizado do código.
3. Bump 1.2.0/code 3 + build local assinado + SHA-256.
4. Release manual `v0.2` com o asset; Muse verifica o download.
5. Instalação por cima + checklist no S24+.
