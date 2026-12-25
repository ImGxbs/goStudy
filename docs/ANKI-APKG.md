# Anki .apkg — import/export dos baralhos do próprio usuário

Frente autorizada por Gabriel (2026-12-24). Interoperabilidade com
os baralhos **do próprio usuário** — nenhum baralho de terceiros é
baixado, embutido ou redistribuído.

## Como funciona

- UI: Praticar › Ferramentas › Anki (seção existente, junto do
  txt/csv). Um toque importa, um toque exporta e abre o
  compartilhamento. Sem prévia/confirmação item a item
  (automation-first); o resultado mostra contagens exatas.
- Código: `apps/mobile/src/anki/`
  - `anki-logic.ts` — puro: unzip seguro com fflate (MIT),
    HTML→texto, cloze, templates, nomes de baralho/tag,
    conversão de agendamento, SHA-1 (checksum/guid do Anki).
  - `anki-format.ts` — leitura/escrita da coleção SQLite legada
    (schema 11) sobre o `DatabaseDriver` do core.
  - `anki-import.ts` — aplica no banco do goStudy (transação
    única) e coleta flashcards para exportar.
  - `anki-service.ts` — aparelho: picker, `deserializeDatabaseAsync`
    (import), banco temporário + `serializeAsync` (export),
    cache + share sheet. Sem WASM, sem módulo nativo novo —
    só expo-sqlite já presente. Compatível com Expo Go/SDK 58.
- Dependência nova: `fflate@^0.8.4` (MIT), já presente no
  lockfile como transitiva; virou dependência direta do app.

## Importação

- Lê `collection.anki21` (preferido) ou `collection.anki2`
  (schema legado 11, o que o Anki gera com "suporte a versões
  antigas"). Arquivo só com `collection.anki21b` (formato novo,
  comprimido com zstd) recebe erro claro pedindo reexportar com
  suporte a versões antigas — nada é importado pela metade.
- Segurança: teto de 256 MB do arquivo, 128 MB da coleção
  descomprimida, 100 mil entradas/cartões; nomes de entrada
  inseguros (`..`, absolutos, backslash) são ignorados; mídia
  nunca é extraída nem gravada em disco (zip-slip sem destino);
  só a coleção e o manifesto `media` são descomprimidos.
- Mapeamento: baralho `Matéria::Tópico::Sub` → matéria + tópico
  (`Tópico › Sub`), casando com matérias/tópicos existentes por
  nome normalizado (sem acento/caixa) e criando os que faltam;
  baralho `Default` → matéria "Anki". Templates decidem
  frente/verso (cartão invertido troca certo); campos fora do
  template vão para o verso rotulados; cloze mantém
  `{{c1::...}}` com as outras lacunas preenchidas; tags viram
  tags do goStudy. Versos continuam ocultos até revelar.
- Agendamento preservado: estado (novo/aprendendo/revisão/
  reaprendendo), vencimento, intervalo, facilidade (factor),
  repetições, lapsos, última revisão (revlog) e estado FSRS
  (`cards.data` s/d) quando presente. Suspensos/enterrados
  voltam como novos e são contados.
- Dedup por frente+verso normalizados (contra o perfil e dentro
  do arquivo): reimportar o mesmo .apkg importa 0.
- Mídia: flashcards do goStudy são texto. Imagens/áudios viram
  marcador visível no cartão (`[imagem: arquivo.png]`) e são
  contados no resultado — nunca somem em silêncio, nunca quebram
  a importação. Os arquivos de mídia não são copiados.

## Exportação

- Todos os flashcards vivos do perfil → `gostudy-flashcards.apkg`
  (ZIP com `collection.anki21` + `collection.anki2` idênticos +
  manifesto `media` vazio), schema 11 que o Anki importa
  nativamente. Matéria/tópico → baralho `Matéria::Tópico`; tags
  com espaço viram `tag_com_underscore`; cloze sai como nota
  Cloze, o resto como Basic; agendamento e FSRS (s/d) viajam.
- Guid determinístico por conteúdo: reexportar e reimportar no
  Anki atualiza em vez de duplicar.
- Histórico de revisões (revlog) não é exportado — o estado de
  agendamento atual viaja nos cartões.

## Limites conhecidos

- `collection.anki21b` (formato novo sem legado) não é lido.
- Mídia não é importada/exportada (marcador + contagem).
- Passos de aprendizado em andamento (`left`) não são
  reconstruídos na exportação; o cartão mantém estado/vencimento.
- Verificação em aparelho (Expo Go) pendente do teste do Gabriel;
  round-trip export→import e fixture sintético estão em
  `apps/mobile/src/anki/anki.test.ts`.
