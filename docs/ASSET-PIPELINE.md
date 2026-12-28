# Asset pipeline — FFmpeg fora do APK

Pilotos A+B (aprovados pelo Gabriel, integrados localmente em
2026-12-27) + Piloto D frente 1 (diagramas por incidência,
integrada localmente em 2026-12-28). A ferramenta vive **fora do APK**; só o *resultado* —
leve, acessível e com licença conferida item a item — entra no
app, embutido (asset pequeno) ou via pacote de conteúdo
(`docs/CONTENT-PACKS.md`).

## Ferramentas

| Arquivo | O que é |
|---|---|
| `tools/optimize-asset.py` | Script reproduzível (Python só com biblioteca padrão + FFmpeg/ffprobe via CLI, argumentos em lista, nunca shell). Recebe imagem ou vídeo e gera pôster WebP/JPEG, vídeo H.264 leve (se for vídeo) e `report.json` com tamanhos, dimensões e SHA-256. |
| `tools/assets.schema.json` | Schema do registro de origem/licença (JSON Schema 2020-12). Sem registro completo, o asset não entra — o schema reprova vídeo/áudio sem transcrição. |
| `apps/mobile/assets/diagrams/assets.json` | Registro dos 11 diagramas embutidos (origem, autor, licença, atribuição, alt text, hash, bytes), validado em teste contra o schema. |
| `assets/diagrams-src/*.svg` | Fontes SVG dos diagramas (repo, **não** embutidas no APK; o app empacota só o WebP). |

```bash
# Imagem/figura: WebP até 1080px (nunca amplia)
python3 tools/optimize-asset.py figura.png --out-dir saida/ --max-width 1080

# Diagrama embutido (nome limpo, sem sufixo -poster)
python3 tools/optimize-asset.py diagrama.png \
  --out-dir apps/mobile/assets/diagrams/ \
  --max-width 1080 --poster-format webp --name celula-eucarionte

# Vídeo: pôster (WebP+JPEG) + MP4 H.264 até 720px, CRF 28, teto 30 fps
python3 tools/optimize-asset.py aula.mp4 --out-dir saida/ --max-width 720 --crf 28
# Opções: --max-fps 30 --preset medium --audio-kbps 64
#         --poster-format webp|jpeg|both --poster-quality 82 --poster-seek 3.5
```

Saídas por vídeo: pôster WebP/JPEG, MP4 H.264 High@4.0, yuv420p,
AAC, `faststart` (o índice `moov` vai no início, o player começa
sem baixar tudo) e `report.json`. Metadados do original são
removidos (`-map_metadata -1`).

Teste real do piloto (2026-12-27, amostras sintéticas locais,
nenhum conteúdo de terceiros): vídeo 1280×720/10s de 8.123.170 →
526.652 bytes (−93,5%, ~3,0 MB/min); imagem PNG 1920×1080 de
927.812 → 92.238 bytes (−90,1%). Percentuais são otimistas contra
originais pesados de propósito; o orçamento absoluto é a métrica
confiável.

## Embutido ou pacote de conteúdo?

- **Embutido no APK** quando o conjunto é pequeno, fixo e precisa
  funcionar offline desde a primeira abertura. É o caso dos 11
  diagramas dos Pilotos A+B+D: Piloto A 73.486 + 51.312 + 40.834 =
  165.632 bytes; Piloto B 59.366 + 47.236 + 44.368 + 40.758 =
  191.728 bytes; Piloto D 63.782 + 62.096 + 70.802 + 54.136 =
  250.816 bytes; **608.176 bytes** no total — um pacote
  (manifesto, download, hash, ativação) custaria mais
  complexidade que o próprio conteúdo.
- **Pacote de conteúdo** (`docs/CONTENT-PACKS.md`) para conjuntos
  grandes ou que crescem sem novo APK: manifesto com arquivo,
  bytes, SHA-256, dimensões/duração, pôster, alt text,
  transcrição/legenda e atribuição por asset; tamanho total
  exibido **antes** de baixar; download sob demanda + cache
  permanente chaveado pelo hash; hash mudou = asset novo, nunca
  sobrescrever silenciosamente.

## Diagramas de apoio (Pilotos A+B+D)

11 diagramas originais (clean-room, código local): Piloto A —
célula eucarionte (animal), circuito elétrico simples (série) e
função quadrática; Piloto B — célula vegetal, vetores (soma pelo
paralelogramo + decomposição), escala de pH e ciclo
trigonométrico; Piloto D (frente 1, por incidência no banco) —
probabilidade (275 questões), sólidos geométricos/volume (185),
calor × temperatura (178) e média/mediana/moda (166). Registry tipado em
`apps/mobile/src/assets/diagrams.ts` (metadados + matcher puro em
`diagrams-logic.ts`, testado).

**Regra de uso (inviolável):** só em explicação **após** a
tentativa, verso de flashcard ou apoio de aula. Nunca antes de
responder e nunca apresentado como figura oficial de prova —
rodapé na imagem e rótulo na tela declaram "Diagrama original
goStudy · simplificado — não é figura oficial de prova".

Superfície atual: apenas dentro do `AnswerKeyView` (gabarito/
explicação pós-resposta, incluindo revisão pós-prova), **nunca**
na renderização do caderno de provas anteriores. O matcher é
conservador (palavra-chave + matéria quando conhecida; ambíguo =
nenhum): célula vegetal recebe o diagrama vegetal, nunca o
animal (e vice-versa; "célula" genérica e "fotossíntese" sozinha
não recebem nenhum; comparação animal × vegetal também não),
circuito só-paralelo não recebe o diagrama em série, "parábola"
sem contexto de função não recebe o gráfico, "vetor" biológico
(mosquito/dengue/transmissor) ou de programação não recebe o de
física/matemática, ácido/base sem pH não recebe a escala, e
"seno" sozinho ou trigonometria no triângulo retângulo não
recebe o ciclo. Piloto D: probabilidade só em matemática
(combinatória pura e probabilidade em biologia/genética ficam
sem), sólidos só em matemática com volume/área da base (pirâmide
alimentar, cilindro de motor, esfera social e cone de trânsito
ficam sem), calor × temperatura só em física/ciências/química
(gás ideal/Carnot, escalas termométricas puras e calor
metafórico/meteorológico ficam sem) e média/mediana/moda só em
matemática (velocidade/aceleração média, moda de vestuário e
média ponderada sozinha ficam sem). Limites declarados por diagrama ficam no
registry (`limits`) e no `assets.json`.

## Orçamentos de tamanho (por tipo de asset)

Tetos de planejamento — estourar exige justificativa no
registro, não exceção silenciosa:

| Tipo | Orçamento | Observação |
|---|---|---|
| Pôster de vídeo (720px, WebP) | ≤ 40 KB | JPEG de reserva ≤ 60 KB. |
| Figura/diagrama (1080px, WebP) | ≤ 120 KB | Zoom/detalhe fino: ≤ 250 KB. Diagramas atuais: 41–74 KB (11 arquivos, 608.176 bytes). |
| Vídeo explicativo curto (720px, CRF 28) | ≤ 3 MB/min, teto 5 MB/min | 5 min ≈ até 15 MB. |
| Animação curta (loop, no lugar de GIF) | ≤ 500 KB por loop de ~5 s | Sempre com pôster/alternativa estática. |
| Áudio de voz (AAC) | ≤ 480 KB/min (64 kbps) | Voz mono pode ir a 48 kbps (≈360 KB/min). |
| Legenda WebVTT + transcrição | ≤ 50 KB por 10 min | Texto é barato; nunca economizar aqui. |
| Pacote de um módulo | ≤ 25 MB (meta), ≤ 50 MB (teto) | Tamanho exibido antes do download; Wi-Fi sugerido, nunca imposto. |

## Guardrails

- **Licença por item, sempre.** Origem exata (URL da página do
  asset, não da home), autor, licença nomeada, atribuição como a
  licença exige e uso permitido conferido (redistribuir,
  recortar/comprimir, uso não comercial). "Estava livre na
  internet" não é licença; página pública não é domínio público.
  Sem isso, o asset não entra — mesmo que tecnicamente perfeito.
- **Sem pirataria.** Nada de baixar aula de cursinho/plataforma,
  re-hospedar vídeo do YouTube ou copiar conteúdo/código de
  terceiros sem licença. YouTube continua sendo busca/link
  keyless dentro do app — não vira download. Questões e figuras
  de prova seguem as regras já vigentes do goStudy (bancas,
  marcação de não oficial etc.); este pipeline não muda nenhuma.
- **WhisperX só em vídeo próprio/autorizado.** Transcrição
  automática apenas do que o goStudy produziu ou tem autorização
  expressa de transcrever. **Nunca transcrever aula alheia** para
  embutir no app. Transcrição gerada passa por revisão antes de
  virar legenda — erro em fórmula/termo técnico ensina errado.
- **Acessibilidade não é opcional.** Alt text em pt-BR para toda
  imagem/pôster (en-US quando a superfície é bilíngue),
  transcrição + legenda para vídeo/áudio com fala, alternativa
  estática para animação/vídeo, **pôster primeiro, sem autoplay
  com som** — vídeo só toca com toque do aluno — e respeito a
  movimento reduzido.
- **Privacidade.** Metadados do original (EXIF, localização,
  autor do arquivo) são removidos na saída; conferir mesmo assim
  antes de publicar qualquer asset real.
- **Celular fraco.** O app recebe só MP4/WebP/JPEG/WebVTT/texto:
  H.264 yuv420p, teto de 720px e 30 fps; nada de HEVC/AV1, que
  celular fraco sofre para decodificar. Imagem embutida decodifica
  sob demanda, sem PNG gigante no bundle.
- **Escopo.** Integrar, publicar pacote ou mudar o app exige
  aprovação explícita do Gabriel, como sempre. Push/build/release
  idem.

## Limites conhecidos

- O script **não** confere licença, não gera alt
  text/transcrição e não faz QA visual: ele otimiza e mede. O
  registro e a conferência são humanos (o schema ajuda a não
  esquecer campo).
- CRF 28 é ponto de partida: texto pequeno, lousa e diagrama fino
  podem borrar; validar com asset real em celular fraco (classe
  Galaxy A04) antes de fixar o padrão.
- Áudio sai sempre estéreo a 64 kbps (padrão); voz mono
  desperdiça bytes — ajuste futuro simples (`-ac 1` se mono).
- Não testado: vídeo vertical, 4K/HDR, rotação por metadado,
  múltiplas faixas de áudio/legenda, GIF animado de entrada.
- Os rótulos dos diagramas são pt-BR nas duas línguas da UI; o
  alt text en-US traduz os rótulos. Diagrama com rótulos en-US
  exigiria nova arte.
