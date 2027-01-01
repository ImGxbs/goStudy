# Correções OTA — patch sem APK novo

Gabriel, 2026-12-30: a partir da **0.4.1**, correções e
features pequenas em JavaScript/TypeScript e assets chegam como
patch OTA (over-the-air), sem reinstalar o APK. Módulo nativo
novo, permissão nova ou troca de SDK continuam exigindo APK —
a `runtimeVersion` por **fingerprint** garante isso: se o
nativo muda, o patch nem é oferecido ao aparelho.

## Como funciona

- O APK 0.4.1 traz o `expo-updates` com a URL do Worker e o
  certificado de assinatura embutidos.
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

## Limites honestos

- Só JS/TS e assets. Nativo/permissão/SDK = APK.
- Expo Go ignora OTA (mostra "não disponível aqui").
- A 0.4 instalada não recebe patch: o leitor estreia na 0.4.1.
- Sem push de `updates/`, o Worker responde 204 e nada quebra.
