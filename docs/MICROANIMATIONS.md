# Microanimações (Piloto B — Manim)

Integrado localmente em 2026-12-27 (aprovação do Gabriel; push/build
seguem separados, ele testa primeiro). Primeira microanimação:
"Função quadrática: o que cada coeficiente faz?" — 33,9 s, 720×1280,
H.264 yuv420p, sem áudio, legendas pt-BR queimadas, identidade gS.
Arte original clean-room (Manim Community 0.22.1, fonte em
`assets/manim-src/funcao-quadratica.py`, fora do APK).

## Onde aparece (regra inviolável, igual aos diagramas do Piloto A)

Só na explicação **pós-tentativa** (`AnswerKeyView`), ao lado do
diagrama de apoio quando o matcher conservador
(`matchSupportDiagram`) casa a questão com `funcao-quadratica`.
Nunca antes de responder, nunca no caderno de provas anteriores,
nunca como figura oficial — rótulo na tela e rodapé na imagem dizem
"Diagrama original goStudy · simplificado".

## Decisão de entrega: pôster embutido, MP4 sob demanda

| Peça | Onde | Bytes |
|---|---|---|
| Pôster WebP 720×1280 | APK (`apps/mobile/assets/microanimations/`) | 35.178 |
| Storyboard WebP 720×3840 | APK | 113.490 |
| Frame final WebP 720×1280 | APK | 44.686 |
| **Total novo no APK** | | **193.354** |
| MP4 | repo público, `content/assets/manim/` | 1.282.490 |
| Legenda WebVTT pt-BR | repo público, idem | 702 |

Por que o MP4 **não** vai embutido: sem `expo-asset` como dependência
direta não há caminho confiável de transformar o asset embutido num
`file://` que o WebView toque em build release — o Expo resolve
assets embutidos do Android para `file:///android_res/…`, que não é
diretamente acessível (o URI `http://` do servidor de dev só existe
no Expo Go; embutir fingiria funcionar no teste e quebraria no APK).
`expo-video` seria dependência nativa nova (build separado). Estender
o sistema de pacotes de conteúdo (hoje só questões) para um vídeo
seria desproporcional.

Então: pôster primeiro, **sem autoplay**; toque explícito mostra o
tamanho (1,3 MB) antes de baixar; download de
`raw.githubusercontent.com/ImGxbs/goStudy/main/content/assets/manim/…`
com espelho jsDelivr (mesmo padrão das figuras hospedadas), conferido
por tamanho + SHA-256 pinado em
`apps/mobile/src/assets/microanimations-logic.ts`, cache permanente
em `documentDirectory/microanimations/<sha256>.mp4`; reprodução do
arquivo local num player HTML5 em WebView (`react-native-webview` já
é dependência), controles nativos, sem autoplay. Offline depois de
baixado. Falha de download mantém a alternativa estática + tentar de
novo — nunca um player quebrado.

Consequência honesta: até o `content/assets/manim/` ser publicado
(push autorizado à parte), o toque de baixar retorna 404 e o card
mostra a versão estática com o aviso. Pôster/storyboard/transcrição
funcionam desde já, inclusive no Expo Go.

## Acessibilidade e celular fraco

- Movimento reduzido **ou** economia de dados (Wi-Fi only) sem cache:
  versão estática primeiro (frame final + storyboard ampliável +
  transcrição), sem baixar nada; assistir continua possível com
  toque explícito. Com o vídeo já em cache, economia de dados não
  bloqueia (não gasta dados).
- Legendas queimadas pt-BR nas duas línguas da UI (declarado no
  card); transcrição descritiva pt-BR/en-US no app; WebVTT no repo.
  Versão en-US do vídeo exige re-render da cena (~1,5 min).
- 720p/30 fps H.264: decode leve para celular fraco; nada baixa nem
  decodifica vídeo antes do toque.

## Registro e limites

Proveniência/licença/alt/transcrição:
`apps/mobile/assets/microanimations/assets.json` (padrão
`tools/assets.schema.json`, conferido em teste contra os arquivos
reais). Limites: eixos não isométricos (abertura comparativa), sem
LaTeX/narração, chips mostram valor-alvo da fase. **Playback em
aparelho real ainda não provado** — precisa do teste do Gabriel
(Expo Go após o push do conteúdo, e no APK quando houver build).
