# Correções OTA — patch sem APK novo

Gabriel, 2026-12-30: correções e features pequenas em
JavaScript/TypeScript e assets chegam como patch OTA
(over-the-air), sem reinstalar o APK — **a partir do primeiro
APK com o bootstrap nativo sincronizado** (ver defeito abaixo;
a 0.4.1 não é esse APK). Módulo nativo
novo, permissão nova ou troca de SDK continuam exigindo APK —
a `runtimeVersion` por **fingerprint** garante isso: se o
nativo muda, o patch nem é oferecido ao aparelho.

## Como funciona

- O APK traz o `expo-updates` com a URL do Worker e o
  certificado de assinatura embutidos **no AndroidManifest**
  (meta-data geradas pelo `expo prebuild` a partir do
  `app.json`). Sem re-rodar o prebuild depois de mexer em
  `updates`/`runtimeVersion` no `app.json`, o manifesto fica
  velho e o OTA nasce desligado — foi o defeito da 0.4.1.
- Na abertura o app pergunta ao Worker se há patch (peek a cada
  abertura fria; repetições na sessão com throttle de 15 min,
  **só Wi-Fi/Ethernet**, economia de dados respeitada) e a folha
  de atualização oferece baixar. Aplica **na próxima abertura** —
  nunca reinicia no meio do estudo. Botão manual "Verificar
  correções" visível em Configurações → Meus dados, ao lado de
  "Verificar atualizações" (toque explícito pode usar dados
  móveis e baixa na hora); cópia também no fim do card Offline.
- O Worker (`tools/ota-server/`, Cloudflare gratuito) não guarda
  segredo nenhum: ele lê o manifesto **assinado** e os bundles
  do GitHub público (`updates/`) e responde no protocolo do
  Expo Updates. Quem assina é a chave privada fora do repo
  (`~/workspace/gostudy-signing/ota/`, permissão restrita); o
  app confere a assinatura contra o certificado do APK. Worker
  comprometido não consegue forjar patch.
- Patch que quebra na abertura cai para o bundle embutido
  (emergency launch do expo-updates). Rollback manual também
  existe (abaixo).

## Estado (2026-12-30)

- Conta Cloudflare criada pelo Gabriel e conectada; Worker
  `gostudy-ota` deployado pela Muse via API, rota workers.dev
  ativa: `https://gostudy-ota.gabrielxsanches.workers.dev/manifest`
  (já no `app.json`). Teste com headers Expo: 204 gracioso
  enquanto `updates/` não é pushado; depois do push, serve a
  diretiva no-update assinada do runtime atual.
- Falta do Gabriel: backup da chave privada OTA junto da chave de assinatura do
   APK (Drive + segunda cópia). Perder a chave = nunca mais
   patch para os APKs já instalados; só APK novo com
   certificado novo resolve.

## Publicar um patch (Muse, com autorização)

```sh
node tools/publish-ota.mjs --message "corrige X"
# escreve updates/<runtime>/android/manifest.json + .sig
# e updates/assets/<hash>; push de updates/ é autorização separada
```

O script recusa se o fingerprint nativo mudou em relação ao
runtime alvo — nesse caso é APK novo, não patch.

## Rollback

```sh
node tools/publish-ota.mjs --rollback
# push de updates/; aparelhos voltam ao bundle embutido
# na próxima abertura
```

## Defeito de bootstrap da 0.4.1 (2027-01-01)

A 0.4.1 saiu com `expo.modules.updates.ENABLED=false`,
`CHECK_ON_LAUNCH=ALWAYS` e **sem** `EXPO_UPDATE_URL`,
`EXPO_RUNTIME_VERSION` e certificado no manifesto: o
`app.json` já tinha OTA ligado, mas o `expo prebuild` nunca
foi re-rodado depois que o `expo-updates` entrou. Resultado:
`Updates.isEnabled=false` no APK instalado, **nenhum patch
OTA foi entregável à 0.4.1** (drawer, lag, discovery, filtro,
botão — todos só no papel), e a tela dizia "não disponíveis
aqui (Expo Go)" num APK de verdade. Pacotes de conteúdo
funcionaram porque não dependem do expo-updates.

Correção: `expo prebuild --platform android` sincronizou o
manifesto (ENABLED=true, CHECK=NEVER, URL do Worker, runtime
`file:fingerprint`, certificado + metadata de assinatura) e
o JS agora distingue Expo Go de "correções desativadas nesta
versão". O teste `ota-native-config.test.ts` reprova se
manifesto e `app.json` divergirem de novo. **Só um APK novo
entrega isso** — a 0.4.1 instalada não tem como se consertar
por OTA. O fingerprint nativo muda com a sincronização, então
patches futuros miram o runtime do APK novo, não o da 0.4.1.

## Limites honestos

- Só JS/TS e assets. Nativo/permissão/SDK = APK.
- Expo Go ignora OTA (mostra "não disponível aqui (Expo Go)");
  APK com updates desligados mostra mensagem própria.
- A 0.4 e a 0.4.1 instaladas não recebem patch: o leitor OTA
  funcional estreia no próximo APK (bootstrap sincronizado).
- Sem push de `updates/`, o Worker responde 204 e nada quebra.
