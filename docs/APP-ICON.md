# Ícone definitivo do goStudy

Monograma vetorial **gS**: `g` minúsculo rosa-violeta entrelaçado com `S` maiúsculo laranja-rosa, fita de página virando e faísca. Desenhado em código (não imagem de IA) para legibilidade em 48px.

- Fonte: `apps/mobile/assets/icon.svg` e `tools/icon-art.py` (`python3 tools/icon-art.py --write` regenera os PNGs).
- Android: `adaptive-icon.png` (frente transparente, zona segura 72%), fundo `#000000` e `monochrome-icon.png` para o tema do sistema.
- iOS: `icon-ios-light.png`, `icon-ios-dark.png` e `icon-ios-tinted.png` ligados em `app.json` (`ios.icon`).
- Splash e favicon usam o mesmo monograma.
- PNGs viajam no GitHub via `tools/generate-assets.mjs` (base64 + SHA-256), como os demais binários.
