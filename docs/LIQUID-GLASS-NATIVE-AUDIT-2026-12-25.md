# Liquid Glass nativo — auditoria e protótipo (2026-12-25)

Escopo autorizado por Gabriel depois da situação das questões:
auditar e prototipar Liquid Glass real somente na ilha flutuante e
no botão Responder. Sem APK novo, sem commit/push.

## Diagnóstico do estado anterior

No Android/Expo Go, o tema Liquid Glass era aproximação: superfícies
translúcidas com borda especular e borda inferior escura; blur nativo
apenas em superfícies estáticas opt-in sobre o fundo ambiente da tela.
Não havia captura do conteúdo rolando atrás da ilha, lente, refração
nem dispersão. No iOS 26+, o app já usa o material real da Apple via
`expo-glass-effect` (`GlassView`/`UIGlassEffect`), mantido intacto.

## Candidatas auditadas (não instaladas)

### himanshu-lal4/react-native-liquid-glassmorphism

- Commit inspecionado: `78fa986617769b20bb930e69cdcf239d7a3d0116`;
  MIT; repositório jovem (criado em 2026-07-02, 72 commits na
  inspeção), zero dependências runtime declaradas.
- Promete `UIGlassEffect` no iOS 26 e shader AGSL de refração no
  Android 13+, fallback blur/tint abaixo, plugin Expo opcional e
  suporte Fabric/old architecture; exige development build/prebuild,
  não roda no Expo Go.
- Técnica declarada: captura do backdrop em bitmap reduzido a cada
  pre-draw, blur GPU e shader AGSL. É a mesma família de solução do
  protótipo próprio, mas cada superfície captura por si e a API é
  ampla (shapes, merge, tilt, presets) para um uso de duas superfícies.
- Risco: dependência nativa jovem, superfície de API grande, custo de
  captura por view e comportamento em rolagem/modal ainda não provado
  neste app. Não instalada.

### sbaiahmed1/react-native-blur

- Commit inspecionado: `9891858569dfc73a561deb282c6614a1a77979de`;
  MIT; 664 commits, 54 releases na inspeção.
- Promete blur/progressive blur/vibrancy e Liquid Glass
  (`UIGlassEffect` iOS 26+, shader GPU Android 13+), Fabric, RN 0.80+,
  Expo somente com development build.
- Créditos declaram shader Android derivado de `AndroidLiquidGlassView`
  e blur antigo de `QmBlurView` (ambos MIT segundo o README), ou seja,
  mais uma cadeia de proveniência para auditar.
- Risco: substituir `expo-blur` inteiro por uma biblioteca ampla para
  ganhar duas superfícies; maior raio de regressão em blur, modal e
  acessibilidade. Não instalada.

## Decisão: módulo local clean-room

Implementado `apps/mobile/modules/liquid-glass` (Android, Kotlin,
Expo Modules API v1, sem dependência nova):

- Captura compartilhada e reduzida apenas da união ilha + Responder
  (+32dp de margem para amostrar fora da borda), excluindo os próprios
  controles sem alternar visibilidade.
- Android 13+: blur GPU + AGSL original com SDF de retângulo
  arredondado, refração de borda, dispersão cromática, saturação,
  tinta adaptativa e rim Fresnel/especular. Rótulos/ícones são filhos
  do view nativo e ficam nítidos, sem fantasma na captura.
- Android 12: backdrop capturado + blur GPU + tinta/rim.
- Expo Go, Android < 12, low-end, reduzir transparência, alto
  contraste, temas não-glass, falha de captura ou custo repetido acima
  do orçamento de frame: fallback translúcido anterior, sem placeholder
  nativo no Expo Go.
- Somente ilha/Now Bar e Responder optam; cartões/chips/listas não.
  Geometria da ilha, posição do Responder acima dela, labels, TalkBack
  e estados busy/disabled preservados.

## Verificação e limite honesto

Verificação local executada nesta entrega: 9/9 testes focados de
política/tinta, 13/13 testes de componente, typecheck mobile, lint sem
erros novos nos arquivos tocados, autolinking resolvendo
`gostudy-liquid-glass`, bundle Android do Metro compilado e Kotlin do
módulo compilado com `kotlinc` contra `android.jar` API 36 (stubs
mínimos só das assinaturas Expo/AndroidX). O daemon Gradle da VM falhou
ao receber a mensagem do cliente (`Could not dispatch a message to the
daemon`), portanto a compilação Gradle completa do módulo continua
pendente e nenhum APK foi gerado. O efeito visual e a fluidez só
podem ser provados num build nativo no Galaxy S24+: conteúdo colorido
rolando sob ilha + Responder, troca de abas, Now Bar, sessão de
questões, teclado/modal e TalkBack. Até lá, é protótipo compilado,
não Liquid Glass aprovado no aparelho.
