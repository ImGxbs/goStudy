# Ícone definitivo do goStudy

Monograma vetorial **gS**: `g` minúsculo rosa-violeta entrelaçado com `S` maiúsculo laranja-rosa, fita de página virando e faísca. Desenhado em código (não imagem de IA) para legibilidade em 48px.

- Fonte: `apps/mobile/assets/icon.svg` e `tools/icon-art.py` (`python3 tools/icon-art.py --write` regenera os PNGs).
- Android: `adaptive-icon.png` (frente transparente, zona segura 72%), fundo `#000000` e `monochrome-icon.png` para o tema do sistema.
- iOS: `icon-ios-light.png`, `icon-ios-dark.png` e `icon-ios-tinted.png` ligados em `app.json` (`ios.icon`).
- Splash e favicon usam o mesmo monograma.
- PNGs viajam no GitHub via `tools/generate-assets.mjs` (base64 + SHA-256), como os demais binários.

## Liquid Glass (iOS 26+)

- Pacote Icon Composer em `apps/mobile/assets/AppIcon.icon/` (`icon.json` + `Assets/` com camadas transparentes `s-layer.png`, `g-layer.png`, `spark-layer.png`), gerado por `python3 tools/icon-liquid-glass.py`.
- Dois grupos de vidro (S embaixo, g+faísca em cima), `specular: true`, translucidez 0,30–0,35 e sombra cromática por camada; o entrelaçamento é recorte transparente real na camada do S, não fundo pintado, para o modo Clear mostrar o papel de parede através dele.
- Fundo em gradiente escuro no padrão e preto no Dark; Clear/Tinted são derivados pelo sistema das camadas (mono), como manda o Icon Composer.
- `app.json`: `ios.icon` aponta para `./assets/AppIcon.icon` (Expo SDK 54+; estamos no 58). Build iOS precisa de Xcode 26+; em iOS antigo o Xcode gera os ícones planos de fallback a partir do mesmo pacote. Os PNGs light/dark/tinted anteriores continuam no repo como referência/fallback manual.
- Limite honesto: sem Mac/Xcode aqui, o pacote foi montado no formato documentado do Icon Composer e validado por estrutura, não renderizado pelo `ictool` da Apple nem provado em build iOS; Expo Go mantém o ícone do próprio Expo Go. A prévia é simulação aproximada do material.
