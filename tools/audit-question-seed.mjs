#!/usr/bin/env node
/**
 * Audit + repair + quarantine the embedded question seed
 * (Gabriel, 2026-12-24: enunciado formatting problems and
 * alternatives containing another question's enunciado).
 *
 * Usage:
 *   node tools/audit-question-seed.mjs            # dry run, report only
 *   node tools/audit-question-seed.mjs --write    # rewrite seed chunks
 *   node tools/audit-question-seed.mjs --write --rescue <rescue.json>
 *
 * Deterministic repairs only (key-preserving): strip leading item
 * numbers/headers, cut alternatives embedded in the prompt, truncate
 * last-option contamination (next texto-base/section/footer), move
 * "Note e adote" and displaced ETEC texto-base to where they belong,
 * strip footers/watermarks, fix ligature/control-glyph damage,
 * split an embedded 5th alternative, normalize whitespace/decimal.
 * Rows that cannot be repaired without inventing content (merged
 * questions, duplicate/fragment alternatives, missing base text or
 * figure, answer leak, scrambled equations) are quarantined:
 * removed from the seed. Web-rescued rows (exact question + key
 * verified against a source, provenance noted) can be reinstated
 * via --rescue. See docs/QUESTION-SEED-AUDIT.md.
 *
 * Figure audit (Gabriel, 2026-12-24): images are hosted externally
 * and download on demand, never preinstalled. Every row flagged by
 * the strengthened figure detector was classified by reading it —
 * transcribed/answerable rows stay (FIGURE_KEEP), unanswerable
 * rows are quarantined (FIGURE_QUARANTINE, exported in
 * docs/FIGURE-QUARANTINE.md) until a hosted crop listed in
 * tools/figure-rescue-manifest.json reinstates them. Dead http
 * image citations are stripped; the two affected rows are
 * answerable from their text alone.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedDir = join(root, "apps/mobile/src/practice/question-seed");
const write = process.argv.includes("--write");
const rescuePath = process.argv.includes("--rescue")
  ? process.argv[process.argv.indexOf("--rescue") + 1]
  : null;

// Tuple: [provider, externalId, type, prompt, difficulty, payload,
// attribution, license, sourceUrl, banca, year, subject, area, tier,
// sourceName, catalogSubjectId, provenanceNote]
const P = {
  provider: 0,
  id: 1,
  type: 2,
  prompt: 3,
  payload: 5,
  banca: 9,
  year: 10,
  tier: 13,
  note: 16,
};
const PROVIDERS = ["expanded", "mmmlu", "oab", "poscomp", "etec-archive"];

function decodeChunks() {
  const files = readdirSync(seedDir)
    .filter((f) => /^chunk-\d+\.ts$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const rows = [];
  for (const file of files) {
    const src = readFileSync(join(seedDir, file), "utf8");
    const b64 = src.match(/"([A-Za-z0-9+/=]+)"/)[1];
    const raw = gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
    for (const line of raw.split("\n")) if (line) rows.push(JSON.parse(line));
  }
  return { files, rows };
}

const optionsOf = (row) => (row[P.type] === 0 ? row[P.payload].slice(0, -1).map(String) : []);
const norm = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------- detectors
const RE = {
  leadingNumber: /^\s*(?:quest[aã]o\s*)?\d{1,3}\s*[-–.)]\s+(?=[A-ZÀ-Þ"“'(])/i,
  leadingHeader: /^\s*quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\s*[-–—:.]?\s+(?=[A-ZÀ-Þ"“'(])/i,
  headerAnywhere: /\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i,
  footerBullet: /•\s*\d{1,3}\s*•/,
  footerPag: /\bP[ÁA]G\.?\s*\d{1,3}(?:\s*\/\s*\d{1,3})?\b/i,
  footerDatetime: /\b\d{1,2}\/\d{1,2}\/\d{4}[, ]+\d{1,2}:\d{2}(?::\d{2})?\b/,
  footerVestibulinho: /\bVESTIBULINHO\b/i,
  watermark: /(ENEM\s?20\d\d){3,}/,
  softHyphen: /¬/,
  control: /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u0080-\u009f\ufffd]/,
  ligature: /[ﬁﬂ]/,
  ligatureSplit: /\b(fi|fl)\s+(?=[a-zà-ÿ]{2,})/,
  pua: /[\ue000-\uf8ff]/,
  answerLeak: /Alternativa Correta:\s*[a-eA-E]\b|\bresposta\s+correta\s*[:=]\s*[a-e]\b/,
  exoticGlyph: /[\u0b80-\u0bff\u0c00-\u0c7f\u0900-\u097f\u1200-\u137f\u0600-\u06ff\u0400-\u04ff]/,
  valorOnlyPrompt: /^\s*Valor:\s*[\d.,]+\s*$/i,
  literalTabMarker: /\\t\/\d+/,
  standaloneEquals: /(?:^|\n)\s*=\s*(?:\n|$)/,
  // Support-text reference v2 (Gabriel 2026-12-24, simulado stem
  // "De acordo com a fábula," with no fable): genre nouns, feminine
  // article, deictic/positional forms, eu lírico, paragraph/verse
  // pointers. Mirrors expanded-bank missingContextReason.
  missingBase:
    /\b(de acordo com|segundo|conforme|com base n[ao]s?|a partir d[ao]s?)\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|artigo|not[íi]cia|reportagem|entrevista|can[çc][aã]o|m[úu]sica|letra|narrativa|lenda|di[áa]logo|carta|passagem|excerto)\b|\b(desse|deste|nesse|neste|dessa|desta|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\b(aplica|aplique|refere|referem|relaciona|relacionam|interpreta|interpretem|analisa|analisem)\w*\s+(ao|a|o|do|da)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\binterpreta[çc][aã]o\s+(do|da|de)\s+(texto|trecho|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\bsobre\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto|poesia|resenha|obra)\b|\bainda sobre\b|\beu l[íi]rico\b|\b(primeiro|segundo|terceiro|[úu]ltimo)\s+(par[áa]grafo|verso|estrofe)\b|\b(verso|linha|estrofe)s?\s+\d+\b|\btexto\s+(i{1,3}|iv|v|\d+)\b|\b(leia|observe|analise|considere)\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\baccording to the (text|passage|author|poem|story|excerpt)\b|\b(in|from|of) the (text|passage)\b|\bmentioned in the text\b|\blines?\s+\d+\b|\bparagraphs?\s+\d+\b|\bsegún el texto\b|\bde acuerdo con el texto\b|\ben el texto\b|\bdans le texte\b|\bselon le texte\b|\ble texte\b|\bel autor\b|\btextos?\s+(acima|abaixo|desta prova|da prova)\b|\bqual dos textos\b|\b(palavras?|termos?|express[ãa]o|express[õo]es|trechos?|item|itens|voc[áa]bulos?)\s+(destacad\w+|sublinhad\w+|grifad\w+|em negrito)\b|\b(underlined|highlighted)\s+(words?|expressions?|terms?)\b|\b(o|a)\s+(autor|autora|narrador|narradora)\b|\bpersonagem (principal|central)\b|\b(t[íi]tulo|tema|assunto)\s+d[oa]\s+(texto|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|obra)\b|\b(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto|poesia|resenha|obra)\s+(acima|abaixo)\b|\b(no|na|do|da|ao|esse|este|essa|esta|nesse|neste|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|passagem|excerto)\b/i,
};

function hasQuotedBasePassage(prompt) {
  let total = 0;
  for (const match of prompt.matchAll(/[“"]([^“”"]{40,})[”"]/g)) {
    total += (match[1] ?? "").length;
    if (total >= 60) return true;
  }
  return false;
}

function missingBaseText(prompt) {
  if (hasQuotedBasePassage(prompt) || /figura de linguagem/i.test(prompt)) return false;
  // "Texto 1/II" cited with no texto-base block: booklet texts were
  // stripped at extraction, however long the assertion stem is.
  if (
    /\btextos?\s+(\d+|i{1,3}|iv|v|vi{1,3})\b/i.test(prompt) &&
    !/^\s*texto\s+(\d+|i{1,3}|iv|v)\s*[:.-]?\s*$/im.test(prompt)
  ) {
    return true;
  }
  return prompt.length < 350 && RE.missingBase.test(prompt);
}

// Figure-reference detector, mirrored from the runtime gates
// (packages/discovery expanded-bank missingContextReason +
// unofficial gate): positional both orders (inverted "seguinte
// mapa"), "refere-se ao mapa", plurals ("observe os mapas"),
// deictic data visuals ("no gráfico/mapa/charge/infográfico"),
// strong "na figura", with false-positive guards ("figura de
// linguagem", generic "tabela periódica", "desenho de
// experimentos", "quadro alérgico", function graphs) and a
// transcribed-data exemption (explicit "descrição da figura" or a
// data table/quadro whose values are in the text; axis labels
// alone do not count).
const FIGURE_WORDS =
  "(figuras?|imagens|imagem|graficos?|tabelas?|quadros?|mapas?|fotos?|fotografias?|ilustracoes|ilustracao|diagramas?|esquemas?|charges?|tirinhas?|cartuns?|cartum|desenhos?|gravuras?|vinhetas?|quadrinhos?|infograficos?|cartogramas?)";
const FIGURE_DATA_WORDS =
  "(mapas?|graficos?|charges?|tirinhas?|fotografias?|infograficos?|cartogramas?)";
const FIGURE_PATTERNS = [
  new RegExp(
    `\\b${FIGURE_WORDS}\\b[^.]{0,60}\\b(abaixo|acima|ao lado|seguintes?|a seguir|anterior|precedente)\\b`,
  ),
  new RegExp(`\\b(seguintes?|abaixo|acima|a seguir)\\b[^.]{0,40}\\b${FIGURE_WORDS}\\b`),
  new RegExp(
    `\\b(observando|observe|analisando|analise|considere|veja|examine|leia)\\b[^.]{0,40}\\b${FIGURE_WORDS}\\b`,
  ),
  new RegExp(`\\brefere[-\\s]se\\b[^.]{0,60}\\b${FIGURE_WORDS}\\b`),
  new RegExp(
    `\\b(no|na|nos|nas|ao|aos|do|da|dos|das|pelo|pela)\\s+(a\\s+|o\\s+)?${FIGURE_DATA_WORDS}\\b`,
  ),
  new RegExp(
    `\\b(de acordo com|com base n[ao]s?|a partir d[ao]s?|auxilio d[ao]s?|ajuda d[ao]s?)\\s+(a\\s+|o\\s+|as\\s+|os\\s+)?${FIGURE_WORDS}\\b`,
  ),
  /\b(figura|grafico|tabela|quadro|imagem|mapa)\s+\d+\b/,
  /\b(na|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|esquema|diagrama)\b/,
  new RegExp(
    `\\b${FIGURE_WORDS}\\b[^.]{0,40}\\b(observ\\w*|representad\\w*|mostr\\w*|apresent\\w*|indicad\\w*)\\b`,
  ),
];
function stripFigureFalsePositives(normalized) {
  let text = ` ${normalized} `;
  text = text
    .replace(/\bfiguras? de linguagem\b/g, " ")
    .replace(/\bimagem (plurissensorial|simbolica)\b/g, " ")
    .replace(/\bimagens bitmap\b/g, " ")
    .replace(/\btabelas? de (verdade|contingencia)\b/g, " ")
    .replace(/\bdesenhos? de experimentos?\b/g, " ")
    .replace(/\besquemas? de (criptografia|simulacao)\b/g, " ")
    .replace(/\besquema criminoso\b/g, " ")
    .replace(/\bquadro (alergico|clinico|eletrico|negro|de avisos|permanente|geral)\b/g, " ")
    .replace(/\bgraficos? (de|da|das|do) (funcao|funcoes|equacao)\b/g, " ")
    .replace(/\bgrafico dessa funcao\b/g, " ")
    .replace(/\bgraficos? dessas? funcoes?\b/g, " ")
    .replace(/\bgrafico de f\b/g, " ")
    .replace(/\bgrafico (original|resultante)\b/g, " ")
    .replace(/\bfiguras? (historicas?|do seculo)\b/g, " ")
    .replace(/\bqueimar o mapa\b/g, " ");
  if (!/(hipotetic|representacao a seguir|parte superior da tabela)/.test(text)) {
    text = text.replace(/\btabela periodica\b/g, " ");
  }
  return text;
}
const figureRef = (text) =>
  FIGURE_PATTERNS.some((re) => re.test(stripFigureFalsePositives(norm(text))));
/** Alternatives only count when they themselves point at a visual
 * ("Na figura, observam-se..."); conceptual mentions in options
 * ("imagem de mulheres unidas") do not quarantine the row. */
const OPTION_FIGURE_PATTERNS = [
  /\b(na|no|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|grafico|mapa|charge|tirinha|diagrama|esquema)\b/,
  new RegExp(`\\b${FIGURE_WORDS}\\b[^.]{0,40}\\b(abaixo|acima|seguintes?|a seguir)\\b`),
  new RegExp(
    `\\b(observando|observe|analisando|analise|considere|veja|examine|leia)\\b[^.]{0,40}\\b${FIGURE_WORDS}\\b`,
  ),
];
const optionFigureRef = (opts) => {
  const matches = opts.filter((o) =>
    OPTION_FIGURE_PATTERNS.some((re) => re.test(stripFigureFalsePositives(norm(o)))),
  );
  // One conceptual mention in a single alternative is not a
  // missing image; alternatives that open by pointing at the
  // visual, or several that describe it, are.
  return (
    matches.length >= 2 ||
    matches.some((o) =>
      /^\s*(na|no|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|grafico|mapa|charge|tirinha|diagrama|esquema)\b/.test(
        norm(o),
      ),
    )
  );
};
function hasTranscribedFigureData(text) {
  const normalized = norm(text);
  if (
    /\bdescricao d[ao]s?\s+(figura|grafico|infografico|fotografias?|quadro|imagem|mapa)\b/.test(
      normalized,
    )
  )
    return true;
  const numbers = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return /\b(tabelas?|quadros?)\b/.test(normalized) && numbers.length >= 4;
}
/** A hosted image already attached to the row (download on demand).
 * Renderable only — https raster, never http (cleartext blocked on
 * device) and never SVG (no RN-core decoder): an unrenderable ref
 * must not exempt a figure-dependent row from quarantine. */
const hasHostedImage = (text) =>
  /!\[[^\]]*\]\(https:\/\/[^)\s]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^)\s]*)?\)/i.test(text) ||
  /https:\/\/[^\s"')\]]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^\s"')\]]*)?\b/i.test(text);

/** Sequential alternatives run inside a prompt: a) b) c) d) line-start. */
function altRunInPrompt(prompt) {
  const markers = [...prompt.matchAll(/(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.)[ \t]+/g)].map((m) =>
    m[1].toLowerCase(),
  );
  let run = 0;
  let expected = "a";
  for (const letter of markers) {
    if (letter === expected) {
      run++;
      expected = String.fromCharCode(expected.charCodeAt(0) + 1);
      if (run >= 4) return true;
    } else if (letter === "a") {
      run = 1;
      expected = "b";
    }
  }
  return false;
}

function duplicateOptions(row) {
  const opts = optionsOf(row).map((o) => norm(o));
  return new Set(opts).size < opts.length;
}
function fragmentOption(row) {
  return optionsOf(row).some((o) => {
    const t = o.trim();
    return t.length === 0 || /^\(\s*\)$/.test(t) || t === "cm" || /^[^0-9a-zA-ZÀ-ÿ]+$/.test(t);
  });
}
function optionContamination(row) {
  return optionsOf(row).some((o) => CONTAMINATION_MARKERS.some((re) => re.test(o)));
}
const CONTAMINATION_MARKERS = [
  /\n[ \t]*TEXTO\s+(?:[IVX]+|\d+)\b/i,
  /\n[ \t]*Texto para (?:as|a) quest/i,
  /\n[ \t]*(?:Leia|Analise|Observe|Considere)\b[^\n]{0,60}\b(?:texto|trecho|poema|can[çc][ãa]o|f[áa]bula|imagem|figura|charge|diagrama|gr[áa]fico|mapa|tabela|cartum)\b/i,
  /\n[ \t]*(?:Com base|De acordo)\b[^\n]{0,80}\b(?:imagem|figura|charge|diagrama|gr[áa]fico|mapa|tabela|cartum)\b[^\n]*\bprecedente\b/i,
  /\n[ \t]*(?:Imagem|Figura)\s*\d+[ \t]*$/i,
  /\bVESTIBULINHO\b/i,
  /\bFolha de Respostas\b/i,
  /\n[ \t]*Quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i,
  /\bpara responder [àa]s quest[õo]es\b/i,
  /\n[ \t]*(?:PARA AS QUEST[ÕO]ES|NAS QUEST[ÕO]ES|QUEST[ÕO]ES \d+ A \d+)\b/i,
  /\n[ \t]*Utilize a tabela para responder\b/i,
  /\n[ \t]*(?:F[ÍI]SICA|QU[ÍI]MICA|BIOLOGIA|MATEM[ÁA]TICA|HIST[ÓO]RIA|GEOGRAFIA|PORTUGU[ÊE]S|INGL[ÊE]S|ESPANHOL|LITERATURA|FILOSOFIA|SOCIOLOGIA|REDA[ÇC][ÃA]O)\s*(?:\n|$)/,
  /\n[ \t]*COMANDO\b/i,
  /\n[ \t]*DIRETORIA\b/i,
  /\n[ \t]*PR[ÓO]-REITORIA\b/i,
  /\n[ \t]*EXAME DE ADMISS[ÃA]O\b/i,
  /\n[ \t]*PROVA DE REDA[ÇC][ÃA]O\b/i,
  /\n[ \t]*Directions:\s*Read\b/i,
  /\n[ \t]*(?:matem[áa]tica|f[íi]sica|qu[íi]mica|biologia|hist[óo]ria|geografia|portugu[êe]s|ingl[êe]s)\s*\n/i,
  /\n[ \t]*Prezado\(a\) candidato/i,
  /•\s*\d{1,3}\s*•/,
  /\bP[ÁA]G\.?\s*\d{1,3}\s*\/\s*\d{1,3}\b/i,
];

function inlineOptionsInPrompt(row) {
  if (row[P.type] !== 0) return false;
  const opts = optionsOf(row);
  return (
    opts.length >= 4 &&
    opts.filter((o) => o.trim().length > 12 && row[P.prompt].includes(o.trim())).length >= 3
  );
}

function detect(row) {
  const found = new Set();
  const prompt = row[P.prompt];
  const opts = optionsOf(row);
  const all = [prompt, ...opts].join("\n");
  if (
    RE.leadingNumber.test(prompt) ||
    RE.leadingHeader.test(prompt) ||
    (row[P.type] === 1 &&
      /^\s*\d{1,3}\s+(?=(?:[A-ZÀ-Þ][a-zà-ÿ]{2,}|[AO]\s+[a-zà-ÿ]))/.test(prompt)) ||
    (() => {
      const n = row[P.id].match(/(?:^|[-_])q0*(\d{1,3})(?:\b|[-_])/)?.[1];
      return n ? new RegExp(`^\\s*0*${n}\\s*[-–.)]?\\s+(?=[A-ZÀ-Þ"“'(])`).test(prompt) : false;
    })()
  )
    found.add("leading-number/header");
  if (inlineOptionsInPrompt(row)) found.add("options-embedded-in-prompt");
  else if (altRunInPrompt(prompt)) found.add("merged-alt-block-in-prompt");
  if (optionContamination(row)) found.add("option-contaminated-next-content");
  if (opts.some((o) => RE.headerAnywhere.test(o))) found.add("option-contains-questao-header");
  if (duplicateOptions(row)) found.add("duplicate-options");
  if (fragmentOption(row)) found.add("fragment-option");
  if (RE.footerBullet.test(all) || RE.footerPag.test(all) || RE.footerDatetime.test(all))
    found.add("page-footer");
  if (RE.footerVestibulinho.test(all)) found.add("vestibulinho-footer");
  if (RE.watermark.test(all)) found.add("watermark-garbage");
  if (
    RE.softHyphen.test(all) ||
    RE.control.test(all) ||
    RE.ligature.test(all) ||
    RE.ligatureSplit.test(all)
  )
    found.add("glyph/ligature-damage");
  if (RE.pua.test(all) || RE.exoticGlyph.test(all)) found.add("exotic/private-glyph");
  if (RE.answerLeak.test(all)) found.add("answer-leak");
  if (RE.standaloneEquals.test(prompt)) found.add("scrambled-equation");
  if (figureRef(prompt) || optionFigureRef(opts)) {
    if (
      FIGURE_KEEP.has(row[P.id]) ||
      hasTranscribedFigureData(all) ||
      hasHostedImage(all) ||
      FIGURE_MANIFEST_IDS.has(row[P.id])
    )
      found.add("figure-reference-transcribed-kept");
    else found.add("figure-reference");
  }
  if (missingBaseText(prompt)) found.add("missing-base-text");
  if (opts.some((o) => /^\(\s*\)\s+/.test(o))) found.add("checkbox-option-prefix");
  if (opts.some((o, i) => new RegExp(`^\\s*\\(?${"abcde"[i]}\\)\\s+`, "i").test(o)))
    found.add("option-letter-prefix");
  if (/Enunciado\s+\d+\s*\|/.test(prompt)) found.add("enunciado-pipe-assertions");
  if (row[P.provider] === 1 && opts.some((o) => /^-?\d+\.\d+$/.test(o.trim())))
    found.add("decimal-point-option");
  if (/[^\S\n]{2,}|\u00a0|\u200b/.test(all)) found.add("whitespace-noise");
  // `!` of image markdown (`![figura|…](url)`) is not punctuation.
  if (/[a-zà-ÿ]\s+(?:[.,;:?]|!(?!\[))/.test(all)) found.add("space-before-punctuation");
  if (/\b(m|cm|km|mm)2\b|\b(m|cm|km)3\b/.test(all)) found.add("flattened-unit-exponent");
  if (opts.some((o) => /[,;]$/.test(o.trim()) && o.trim().length > 20))
    found.add("option-ends-comma/semicolon");
  // 18,250-row audit (2026-12-24): IME items whose stem was lost,
  // leaving only the item value ("Valor: 0,2") -- unanswerable.
  if (RE.valorOnlyPrompt.test(prompt)) found.add("valor-only-prompt");
  // PAS/UnB texto-base line markers leaked as literal "\t/1".
  if (RE.literalTabMarker.test(all)) found.add("literal-tab-marker");
  // ETEC 2014/1: alternative bullets extracted as leading "?".
  if (opts.some((o) => /^\?[A-Za-zÀ-ÿ0-9]/.test(o.trim()))) found.add("option-question-bullet");
  return found;
}

// ---------------------------------------------------------------- repairs
function cleanGlyphs(text, repairs) {
  let out = text;
  const before = out;
  out = out
    .replace(/\u001f\s*/g, "fi") // dropped fi ligature (ETEC 2013)
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/¬\s*/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/g, "")
    .replace(/\uf0b3/g, "≥")
    .replace(/\uf0a3/g, "≤")
    .replace(/(ENEM\s?20\d\d){3,}/g, " ")
    .replace(/\bfi\s+(?=[a-zà-ÿ]{2,})/gi, "fi")
    .replace(/\bfl\s+(?=(ores|oresta|utuante|ex[íi]vel|uido|uxo|ama|echa|oco|or)\b)/gi, "fl")
    // PAS/UnB literal line marker between texto-base words.
    .replace(/\s*\\t\/\d+\s*/g, " ")
    // C1 control ellipsis (MMMLU) and Cyrillic look-alike for ≈
    // between numbers (FUVEST 2014 q15: "sen 60° у 0,9").
    .replace(/\u0085/g, "…")
    .replace(/([\d°])\s*у\s*(?=[\d])/g, "$1 ≈ ")
    .replace(/[\u0080-\u009f]/g, "")
    // LaTeX commands the renderer does not know (it drops the
    // backslash and shows the word): fold to the school glyph.
    .replace(/\\(?:texttt|texto)\{([^{}]*)\}/g, "$1")
    .replace(/\\top\b/g, "⊤")
    .replace(/\\nabla\b/g, "∇")
    .replace(/\\oplus\b/g, "⊕")
    .replace(/\\lceil\b/g, "⌈")
    .replace(/\\rceil\b/g, "⌉")
    .replace(/\\ell\b/g, "ℓ")
    .replace(/\\star\b/g, "⋆")
    .replace(/\\dotsb?\b/g, "…");
  if (out !== before) repairs.add("glyph/ligature-damage");
  return out;
}

function stripFooters(text, repairs) {
  let out = text;
  const before = out;
  out = out
    .replace(/^[ \t]*\d{0,3}[ \t]*VESTIBULINHO[^\n]*$/gim, "")
    .replace(/^[ \t]*VESTIBULINHO[^\n]*$/gim, "")
    .replace(/\s*•\s*\d{1,3}\s*•\s*/g, " ")
    .replace(/\s*\bP[ÁA]G\.?\s*\d{1,3}(?:\s*\/\s*\d{1,3})?(?:\s+[A-Z]\s+\d+)?\s*/gi, " ")
    .replace(/\s*\b\d{1,2}\/\d{1,2}\/\d{4}[, ]+\d{1,2}:\d{2}(?::\d{2})?\s*/g, " ")
    .replace(/\n{3,}/g, "\n\n");
  if (out !== before) repairs.add("page-footer");
  return out.trim();
}

/** Truncate an option at the first next-content marker; return [kept, tail]. */
function truncateOption(option) {
  let cut = -1;
  for (const re of CONTAMINATION_MARKERS) {
    const m = option.match(re);
    if (m && m.index > 0 && (cut === -1 || m.index < cut)) cut = m.index;
  }
  // "Note e adote" is this question's data: handled by caller via tail.
  const note = option.match(/\n[ \t]*Note e adote:?[^\n]*/i);
  if (note && note.index > 0 && (cut === -1 || note.index < cut)) cut = note.index;
  if (cut === -1) return [option, ""];
  return [option.slice(0, cut).trim(), option.slice(cut).trim()];
}

/** Strip a dead plain-http image citation ("(http://…/2.jpg Acesso
 * em: …)"): the host is gone/insecure and images are never
 * preinstalled. The two seed rows carrying one are answerable
 * from their text; https source citations stay untouched. */
function stripDeadHttpImage(text, repairs) {
  const out = text
    .replace(/\s*\([^)]*http:\/\/[^\s)]+\.(?:jpe?g|png|gif|webp)\b[^)]*\)/gi, " ")
    .replace(/\s*http:\/\/[^\s)]+\.(?:jpe?g|png|gif|webp)\b/gi, " ");
  if (out !== text) repairs.add("dead-http-image-url-stripped");
  return out;
}

function repairRow(row, repairs, displacedBases) {
  const out = [...row];
  let prompt = stripDeadHttpImage(cleanGlyphs(String(out[P.prompt]), repairs), repairs);
  let opts = optionsOf(out).map((o) => stripDeadHttpImage(cleanGlyphs(o, repairs), repairs));

  // Leading item number / own header. CEFET parenthesized own
  // header keeps its content: "A questão (50) refere-se à porção…"
  // becomes "Refere-se à porção…".
  let stripped = prompt
    .replace(/^\s*a\s+quest[aã]o\s*\(\s*0*\d{1,3}\s*\)\s+(refere-se\b)/i, "Refere-se")
    .replace(/^\s*\d{1,3}[ªa]\s+QUEST[ÃA]O\s*\n?/i, "")
    .replace(RE.leadingHeader, "")
    .replace(RE.leadingNumber, "");
  const idNumber = out[P.id].match(/(?:^|[-_])q0*(\d{1,3})(?:\b|[-_])/)?.[1];
  if (idNumber) {
    stripped = stripped.replace(
      new RegExp(`^\\s*0*${idNumber}\\s*[-–.)]?\\s+(?=[A-ZÀ-Þ"“'(])`),
      "",
    );
  }
  if (out[P.type] === 1) {
    // PAS/UnB TF items keep their exam item number ("14 A contribuição…").
    stripped = stripped.replace(/^\s*\d{1,3}\s+(?=(?:[A-ZÀ-Þ][a-zà-ÿ]{2,}|[AO]\s+[a-zà-ÿ]))/, "");
  }
  if (stripped !== prompt) {
    repairs.add("leading-number/header");
    prompt = stripped;
  }

  // Options embedded verbatim in the prompt (OAB): cut at first marker.
  if (out[P.type] === 0 && inlineOptionsInPrompt({ ...out, [P.prompt]: prompt })) {
    const first = opts[0].trim();
    const idxA = Math.max(prompt.indexOf(`A) ${first}`), prompt.indexOf(`a) ${first}`));
    const idxParen = prompt.indexOf(`(A) ${first}`);
    const idx = idxA >= 0 ? idxA : idxParen;
    if (idx > 20) {
      prompt = prompt.slice(0, idx).trim();
      repairs.add("options-embedded-in-prompt");
    }
  }

  // Option contamination: truncate suffix; displaced texto-base is
  // collected so it can be reattached to the following ETEC rows.
  if (out[P.type] === 0) {
    opts = opts.map((option, i) => {
      const [kept, tail] = truncateOption(option);
      if (!tail) return option;
      repairs.add("option-contaminated-next-content");
      if (/^Note e adote/i.test(tail)) {
        prompt = `${prompt.trim()}\n${tail}`;
        repairs.add("note-e-adote-moved-to-prompt");
      } else if (
        out[P.provider] === 4 &&
        i === opts.length - 1 &&
        !/Folha de Respostas/i.test(tail)
      ) {
        // Tail may start with a page footer, then the next texto-base.
        const base = tail
          .replace(/^[ \t]*\d{0,3}[ \t]*VESTIBULINHO[^\n]*\n?/i, "")
          .replace(/^\d{1,3}\s*\n/, "")
          .trim();
        if (base.length >= 200) displacedBases.push({ fromId: out[P.id], tail: base });
      }
      return kept;
    });
    // Embedded 5th alternative inside the 4th: split it out.
    if (opts.length === 4) {
      const m = opts[3].match(/^([\s\S]{3,}?)[\s\n]+(?:\[E\]|e\)|E\s*\(\s*\))\s+([\s\S]{2,})$/);
      if (m) {
        opts = [...opts.slice(0, 3), m[1].trim(), m[2].trim()];
        repairs.add("embedded-5th-alternative-split");
      }
    }
    // Checkbox / letter prefixes.
    opts = opts.map((o, i) => {
      let next = o.replace(/^\(\s*\)\s+/, "").replace(/^\?(?=[A-Za-zÀ-ÿ0-9])/, "");
      if (next !== o) repairs.add("checkbox-option-prefix");
      const letter = new RegExp(`^\\s*\\(?${"abcde"[i]}\\)\\s+`, "i");
      if (
        letter.test(next) &&
        opts.every((x, j) => new RegExp(`^\\s*\\(?${"abcde"[j]}\\)\\s+`, "i").test(x))
      ) {
        next = next.replace(letter, "");
        repairs.add("option-letter-prefix");
      }
      return next;
    });
    // Decimal point in purely numeric MMMLU options.
    if (out[P.provider] === 1) {
      opts = opts.map((o) => {
        if (/^-?\d+\.\d+$/.test(o.trim())) {
          repairs.add("decimal-point-option");
          return o.trim().replace(".", ",");
        }
        return o;
      });
    }
    // Prose wrap inside options (unofficial/ETEC): join hard-wrapped lines.
    if (out[P.provider] !== 0) {
      opts = opts.map((o) => {
        if (!o.includes("\n")) return o;
        const lines = o
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length > 1 && lines.every((l) => l.length > 12)) {
          repairs.add("option-wrap-joined");
          return lines.join(" ");
        }
        return o;
      });
    }
  }

  if (/Enunciado\s+\d+\s*\|/.test(prompt)) {
    prompt = prompt.replace(/\s*Enunciado\s+(\d+)\s*\|\s*/g, "\nEnunciado $1: ");
    repairs.add("enunciado-pipe-assertions");
  }

  prompt = stripFooters(prompt, repairs);
  opts = opts.map((o) => stripFooters(o, repairs));

  // Whitespace / punctuation / unit exponents (cosmetic, key-safe).
  const cosmetic = (text) => {
    let next = text
      .replace(/\u00a0/g, " ")
      .replace(/\u200b/g, "")
      .replace(/[ \t]{2,}/g, " ")
      // Never glue image markdown to the preceding word ("de![figura").
      .replace(/([a-zà-ÿ])\s+([.,;:?]|!(?!\[))/g, "$1$2")
      .replace(/\b(m|cm|km|mm)2\b/g, "$1²")
      .replace(/\b(m|cm|km)3\b/g, "$1³");
    if (next !== text) repairs.add("whitespace/punctuation-normalized");
    return next;
  };
  prompt = cosmetic(prompt).trim();
  opts = opts.map((o) => cosmetic(o).trim());

  out[P.prompt] = prompt;
  if (out[P.type] === 0) {
    const correct = out[P.payload].at(-1);
    out[P.payload] = [...opts, correct];
  }
  return out;
}

// ---------------------------------------------------------------- quarantine
// Figure audit 2026-12-24 (docs/FIGURE-QUARANTINE.md): every seed
// row flagged by the strengthened figure detector (positional both
// orders, inverted "seguinte mapa", "refere-se ao mapa", plurals,
// deictic "no gráfico/mapa/charge/infográfico", strong "na figura")
// was classified by reading it: transcribed/answerable rows stay,
// unanswerable rows are quarantined here until a hosted figure
// crop (tools/figure-rescue-manifest.json) reinstates them. Images
// are never preinstalled; they download on demand.
const FIGURE_QUARANTINE = new Map([
  // figure-reference-missing (177)
  ["expanded:cefetmg-2011-q049", "figure-reference-missing"],
  ["expanded:cefetmg-2012-q035", "figure-reference-missing"],
  ["expanded:cefetmg-2018-q054", "figure-reference-missing"],
  ["expanded:cefetmg-2023-q026", "figure-reference-missing"],
  ["expanded:cefetmg-2026-q026", "figure-reference-missing"],
  ["expanded:cefetmg-2026-q027", "figure-reference-missing"],
  ["expanded:cefetmg-2026-q028", "figure-reference-missing"],
  ["expanded:cotil-2025-q017", "figure-reference-missing"],
  ["expanded:enem-inep-2012-d2-azul-q158", "figure-reference-missing"],
  ["expanded:enem-inep-2012-d2-azul-q162", "figure-reference-missing"],
  ["expanded:enem-inep-2013-d2-azul-q143", "figure-reference-missing"],
  ["expanded:enem-inep-2014-d2-azul-q151", "figure-reference-missing"],
  ["expanded:enem-inep-2016-d2-azul-q136", "figure-reference-missing"],
  ["expanded:enem-inep-2017-d2-azul-q112", "figure-reference-missing"],
  ["expanded:enem-inep-2019-d2-azul-q164", "figure-reference-missing"],
  ["expanded:enem-inep-2019-d2-azul-q169", "figure-reference-missing"],
  ["expanded:enem-inep-2020-d2-azul-q106", "figure-reference-missing"],
  ["expanded:enem-inep-2020-d2-azul-q145", "figure-reference-missing"],
  ["expanded:enem-inep-2020-d2-azul-q174", "figure-reference-missing"],
  ["expanded:enem-inep-2023-d2-azul-q109", "figure-reference-missing"],
  ["expanded:epcar-2022-q022", "figure-reference-missing"],
  ["expanded:espcex-2018-1dia-q037", "figure-reference-missing"],
  ["expanded:fuvest-2008-1fase-prova-v-q024", "figure-reference-missing"],
  ["expanded:fuvest-2018-1fase-prova-v-q056", "figure-reference-missing"],
  ["expanded:fuvest-2019-primeira-fase-q018", "figure-reference-missing"],
  ["expanded:ime-2019-cfg-prova-objetiva-20-q020", "figure-reference-missing"],
  ["expanded:ime-2022-provaobjetiva2022-q016", "figure-reference-missing"],
  ["expanded:obf-2017-provaniel2fase1final2017b-q014", "figure-reference-missing"],
  ["expanded:obf-2017-provanivel1fase1final2017b-q016", "figure-reference-missing"],
  ["expanded:obf-2017-provanivel3fase1final2017b-q010", "figure-reference-missing"],
  ["expanded:obmep-2007-1fase-n1-q016", "figure-reference-missing"],
  ["expanded:obmep-2007-1fase-n2-q007b", "figure-reference-missing"],
  ["expanded:obmep-2007-1fase-n2-q009", "figure-reference-missing"],
  ["expanded:obmep-2008-1fase-n1-q008b", "figure-reference-missing"],
  ["expanded:obmep-2008-1fase-n1-q014", "figure-reference-missing"],
  ["expanded:obmep-2008-1fase-n2-q007b", "figure-reference-missing"],
  ["expanded:obmep-2008-1fase-n2-q015", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n1-q016", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n1-q017", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n2-q010", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n3-q012", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n3-q013", "figure-reference-missing"],
  ["expanded:obmep-2009-1fase-n3-q018", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n1-q005b", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n1-q014", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n2-q009", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n2-q010", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n3-q009", "figure-reference-missing"],
  ["expanded:obmep-2010-1fase-n3-q018", "figure-reference-missing"],
  ["expanded:obmep-2018-1fase-n1-q010", "figure-reference-missing"],
  ["expanded:obmep-2018-1fase-nivela-q019", "figure-reference-missing"],
  ["expanded:obmep-2024-1fase-n3-q010", "figure-reference-missing"],
  ["expanded:obmep-2025-1fase-n2-q001b", "figure-reference-missing"],
  ["expanded:pas-unb-2018-etapa3-q043", "figure-reference-missing"],
  ["expanded:pas-unb-2019-etapa2-q076", "figure-reference-missing"],
  ["expanded:pas-unb-2023-etapa3-q090", "figure-reference-missing"],
  ["expanded:unb-2019-dia2-q035", "figure-reference-missing"],
  ["expanded:unb-2019-dia2-q036", "figure-reference-missing"],
  ["expanded:unb-2024-conhecimentos3-q023", "figure-reference-missing"],
  ["expanded:unb-2026-conhecimentos3-q057", "figure-reference-missing"],
  ["expanded:unicamp-2025-f12025q-z-q010", "figure-reference-missing"],
  ["expanded:upe-2016-ssa3-dia2-q022", "figure-reference-missing"],
  ["expanded:upe-2018-ssa1-dia2-q006", "figure-reference-missing"],
  ["expanded:upe-2019-ssa1-dia1-q013", "figure-reference-missing"],
  ["expanded:upe-2022-ssa1-dia2-q035", "figure-reference-missing"],
  ["official:etec-2017-2017/2-q35-npv611", "figure-reference-missing"],
  ["official:etec-2016-2016/2-q45-148si3o", "figure-reference-missing"],
  ["official:etec-2014-2014/2-q22-1p6bgvk", "figure-reference-missing"],
  ["expanded:afa-2021-q024", "figure-reference-missing"],
  ["expanded:afa-2022-q018", "figure-reference-missing"],
  ["expanded:afa-2024-q017", "figure-reference-missing"],
  ["expanded:cefetmg-2008-q054", "figure-reference-missing"],
  ["expanded:cefetmg-2013-q059", "figure-reference-missing"],
  ["expanded:cefetmg-2016-q038", "figure-reference-missing"],
  ["expanded:cotil-2016-q042", "figure-reference-missing"],
  ["expanded:cotil-2017-q045", "figure-reference-missing"],
  ["expanded:cotuca-2010-q021", "figure-reference-missing"],
  ["expanded:cotuca-2014-q026", "figure-reference-missing"],
  ["expanded:cotuca-2015-q026", "figure-reference-missing"],
  ["expanded:cotuca-2024-q025", "figure-reference-missing"],
  ["expanded:enem-inep-2019-d2-azul-q174", "figure-reference-missing"],
  ["expanded:enem-inep-2024-d2-azul-q141", "figure-reference-missing"],
  ["expanded:enem-inep-2025-d2-azul-q147", "figure-reference-missing"],
  ["expanded:epcar-2026-q022", "figure-reference-missing"],
  ["expanded:espcex-2005-matematica-geografia-historia-q015", "figure-reference-missing"],
  ["expanded:fuvest-2009-1fase-prova-v-q043", "figure-reference-missing"],
  ["expanded:fuvest-2009-1fase-prova-v-q050", "figure-reference-missing"],
  ["expanded:fuvest-2010-1fase-prova-v-q046", "figure-reference-missing"],
  ["expanded:fuvest-2010-1fase-prova-v-q047", "figure-reference-missing"],
  ["expanded:fuvest-2011-1fase-prova-v-q003", "figure-reference-missing"],
  ["expanded:fuvest-2012-1fase-prova-v-q001", "figure-reference-missing"],
  ["expanded:fuvest-2012-1fase-prova-v-q004", "figure-reference-missing"],
  ["expanded:fuvest-2013-1fase-prova-v-q002", "figure-reference-missing"],
  ["expanded:fuvest-2013-1fase-prova-v-q063", "figure-reference-missing"],
  ["expanded:fuvest-2013-1fase-prova-v-q065", "figure-reference-missing"],
  ["expanded:fuvest-2013-1fase-prova-v-q066", "figure-reference-missing"],
  ["expanded:fuvest-2014-1fase-prova-v-q001", "figure-reference-missing"],
  ["expanded:fuvest-2015-1fase-prova-v-q018", "figure-reference-missing"],
  ["expanded:fuvest-2016-1fase-prova-v-q072", "figure-reference-missing"],
  ["expanded:fuvest-2020-primeira-fase-prova-v-q054", "figure-reference-missing"],
  ["expanded:fuvest-2021-primeira-fase-q026", "figure-reference-missing"],
  ["expanded:fuvest-2022-primeira-fase-tipo-k-q010", "figure-reference-missing"],
  ["expanded:fuvest-2022-primeira-fase-tipo-k-q015", "figure-reference-missing"],
  ["expanded:fuvest-2023-primeira-fase-prova-k-q070", "figure-reference-missing"],
  ["expanded:fuvest-2023-primeira-fase-prova-k-q085", "figure-reference-missing"],
  ["expanded:fuvest-2025-primeira-fase-prova-v1-q048", "figure-reference-missing"],
  ["expanded:fuvest-2026-fase1-prova-v1-q075", "figure-reference-missing"],
  ["expanded:ime-2021-cfg1fase2021-q027", "figure-reference-missing"],
  ["expanded:pas-unb-2018-etapa1-q095", "figure-reference-missing"],
  ["expanded:pas-unb-2018-etapa2-q046", "figure-reference-missing"],
  ["expanded:pas-unb-2024-etapa2-q060", "figure-reference-missing"],
  ["expanded:unb-2018-dia2-q093", "figure-reference-missing"],
  ["expanded:unb-2023-dia2-q031", "figure-reference-missing"],
  ["expanded:unicamp-2011-f12011qz-q043", "figure-reference-missing"],
  ["expanded:unicamp-2011-f12011sx-q043", "figure-reference-missing"],
  ["expanded:unicamp-2011-f12011tw-q043", "figure-reference-missing"],
  ["expanded:unicamp-2015-f12015qw-q044", "figure-reference-missing"],
  ["expanded:upe-2016-ssa1-dia2-q032", "figure-reference-missing"],
  ["expanded:upe-2016-ssa3-dia2-q029", "figure-reference-missing"],
  ["expanded:upe-2023-ssa3-dia2-q043", "figure-reference-missing"],
  ["official:etec-2023-2023/1-q20-1m1c2z5", "figure-reference-missing"],
  ["expanded:encceja-2020-ef-matematica-ppl-q039", "figure-reference-missing"],
  ["expanded:enem-inep-2013-d2-azul-q137", "figure-reference-missing"],
  ["expanded:enem-inep-2017-d2-azul-q093", "figure-reference-missing"],
  ["expanded:enem-inep-2017-d2-azul-q099", "figure-reference-missing"],
  ["expanded:enem-inep-2017-d2-azul-q147", "figure-reference-missing"],
  ["expanded:enem-inep-2018-d2-azul-q142", "figure-reference-missing"],
  ["expanded:enem-inep-2018-d2-azul-q160", "figure-reference-missing"],
  ["expanded:enem-inep-2019-d2-azul-q146", "figure-reference-missing"],
  ["expanded:enem-inep-2019-d2-azul-q178", "figure-reference-missing"],
  ["expanded:enem-inep-2022-d2-azul-q111", "figure-reference-missing"],
  ["expanded:fuvest-2005-prova-primeira-fase-q048", "figure-reference-missing"],
  ["expanded:fuvest-2005-prova-primeira-fase-q056", "figure-reference-missing"],
  ["expanded:fuvest-2005-prova-primeira-fase-q062", "figure-reference-missing"],
  ["expanded:fuvest-2005-prova-primeira-fase-q070", "figure-reference-missing"],
  ["expanded:fuvest-2006-1fase-prova-v-q052", "figure-reference-missing"],
  ["expanded:fuvest-2006-1fase-prova-v-q053", "figure-reference-missing"],
  ["expanded:fuvest-2006-1fase-prova-v-q070", "figure-reference-missing"],
  ["expanded:fuvest-2007-1fase-prova-v-q028", "figure-reference-missing"],
  ["expanded:fuvest-2008-1fase-prova-v-q081", "figure-reference-missing"],
  ["expanded:fuvest-2019-primeira-fase-q010", "figure-reference-missing"],
  ["expanded:fuvest-2022-primeira-fase-tipo-k-q011", "figure-reference-missing"],
  ["expanded:fuvest-2024-primeira-fase-prova-q-q032", "figure-reference-missing"],
  ["expanded:fuvest-2026-fase1-prova-v1-q017", "figure-reference-missing"],
  ["expanded:ifes-2023-q019", "figure-reference-missing"],
  ["expanded:obf-2008-1fase-1-2serie-q014", "figure-reference-missing"],
  ["expanded:obf-2009-f1-1-2o-v1-q013", "figure-reference-missing"],
  ["expanded:pas-unb-2018-etapa3-q085", "figure-reference-missing"],
  ["expanded:pas-unb-2019-etapa1-q053", "figure-reference-missing"],
  ["expanded:pas-unb-2019-etapa3-q118", "figure-reference-missing"],
  ["expanded:unb-2016-conhecimentos3-q030", "figure-reference-missing"],
  ["expanded:unb-2019-dia1-q089", "figure-reference-missing"],
  ["expanded:unb-2022-conhecimentos3-q121", "figure-reference-missing"],
  ["expanded:unb-2023-dia2-q050", "figure-reference-missing"],
  ["expanded:unb-2024-conhecimentos3-q004", "figure-reference-missing"],
  ["expanded:unicamp-2015-f12015qw-q076", "figure-reference-missing"],
  ["expanded:upe-2018-ssa2-dia2-q031", "figure-reference-missing"],
  ["official:etec-2024-2024/2-q42-rvn04w", "figure-reference-missing"],
  ["official:etec-2024-2024/1-q28-9yd8ix", "figure-reference-missing"],
  ["official:etec-2023-2023/2-q39-1qmnl6j", "figure-reference-missing"],
  ["official:etec-2023-2023/2-q38-pnj757", "figure-reference-missing"],
  ["official:etec-2018-2018/2-q27-1n2gg9r", "figure-reference-missing"],
  ["official:etec-2018-2018/2-q11-sze6u5", "figure-reference-missing"],
  ["official:etec-2017-2017/2-q33-107ulpf", "figure-reference-missing"],
  ["expanded:cefetmg-2014-q049", "figure-reference-missing"],
  ["expanded:fuvest-2013-1fase-prova-v-q057", "figure-reference-missing"],
  ["expanded:fuvest-2015-1fase-prova-v-q020", "figure-reference-missing"],
  ["expanded:pas-unb-2018-etapa1-q058", "figure-reference-missing"],
  ["expanded:pas-unb-2020-etapa1-parte2-q089", "figure-reference-missing"],
  ["expanded:unb-2022-conhecimentos2-q084", "figure-reference-missing"],
  ["official:etec-2023-2023/2-q28-lfctzq", "figure-reference-missing"],
  ["official:etec-2018-2018/1-q27-pgovdg", "figure-reference-missing"],
  ["expanded:cotuca-2019-q013", "figure-reference-missing"],
  ["expanded:fuvest-2024-primeira-fase-prova-k-q012", "figure-reference-missing"],
  ["official:etec-2015-2015/1-q50-1ojejc1", "figure-reference-missing"],
  ["expanded:cefetmg-2025-q025", "figure-reference-missing"],
  ["expanded:unicamp-2017-f12017qy-q082", "figure-reference-missing"],
  // merged-questions (6)
  ["expanded:efomm-2027-dia2-q036", "merged-questions"],
  ["expanded:espcex-2016-2dia-q019", "merged-questions"],
  ["official:etec-2018-2018/1-q14-jd0tsu", "merged-questions"],
  ["official:etec-2016-2016/1-q30-6ki2pj", "merged-questions"],
  ["expanded:enem-inep-2011-d1-azul-q070", "merged-questions"],
  ["expanded:enem-inep-2011-d2-azul-q153", "merged-questions"],
  // missing-context (3)
  ["expanded:pas-unb-2018-etapa1-q061", "missing-context"],
  ["expanded:pas-unb-2022-etapa3-parte1e2-q059", "missing-context"],
  ["expanded:unb-2018-dia2-q098", "missing-context"],
]);
/** Flagged but classified answerable from the text alone
 * (transcribed data, text-complete geometry, concept mentions). */
const FIGURE_KEEP = new Set([
  "expanded:cefetmg-2010-q036",
  "expanded:cefetmg-2018-q027",
  "expanded:cefetmg-2023-q034",
  "expanded:cefetmg-2024-q027",
  "expanded:cefetmg-2025-q020",
  "expanded:cp2-2015-2-q019",
  "expanded:encceja-2018-em-matematica-ppl-q035",
  "expanded:encceja-2018-em-matematica-ppl-q048",
  "expanded:enem-inep-2014-d2-azul-q142",
  "expanded:enem-inep-2014-d2-azul-q169",
  "expanded:enem-inep-2015-d2-azul-q148",
  "expanded:enem-inep-2016-d2-azul-q138",
  "expanded:enem-inep-2016-d2-azul-q166",
  "expanded:enem-inep-2016-d2-azul-q169",
  "expanded:enem-inep-2018-d2-azul-q144",
  "expanded:enem-inep-2019-d2-azul-q106",
  "expanded:enem-inep-2019-d2-azul-q145",
  "expanded:enem-inep-2020-d2-azul-q172",
  "expanded:enem-inep-2023-d2-azul-q136",
  "expanded:enem-inep-2024-d2-azul-q150",
  "expanded:escola-naval-2021-dia1-q014",
  "expanded:escola-naval-2026-dia2-q035",
  "expanded:espcex-2005-fisica-quimica-idioma-q004",
  "expanded:espcex-2024-2dia-q019",
  "expanded:fuvest-2009-1fase-prova-v-q082",
  "expanded:fuvest-2018-1fase-prova-v-q002",
  "expanded:fuvest-2019-primeira-fase-q045",
  "expanded:fuvest-2019-primeira-fase-q052",
  "expanded:fuvest-2024-primeira-fase-prova-q-q061",
  "expanded:fuvest-2026-fase1-prova-v1-q072",
  "expanded:ime-2020-prova-objetiva-1-fase-q016",
  "expanded:ime-2023-prova-objetiva-1-fase-q019",
  "expanded:obmep-2008-1fase-n1-q007b",
  "expanded:obmep-2008-1fase-n2-q016",
  "expanded:obmep-2009-1fase-n1-q010",
  "expanded:obmep-2009-1fase-n2-q012",
  "expanded:obmep-2009-1fase-n2-q019",
  "expanded:obmep-2009-1fase-n3-q009",
  "expanded:obmep-2009-1fase-n3-q014",
  "expanded:obmep-2009-1fase-n3-q016",
  "expanded:obmep-2009-1fase-n3-q017",
  "expanded:obmep-2018-1fase-nivela-q010",
  "expanded:obmep-2019-1fase-n3-q011",
  "expanded:obmep-2024-1fase-n2-q013",
  "expanded:pas-unb-2018-etapa1-q089",
  "expanded:pas-unb-2020-etapa1-parte2-q091",
  "expanded:unicamp-2012-f12012qz-q010",
  "expanded:unicamp-2012-f12012sx-q010",
  "expanded:unicamp-2012-f12012tw-q010",
  "expanded:unicamp-2017-f12017qy-q044",
  "expanded:upe-2022-ssa1-dia1-q021",
  "mmmlu:PT_BR:high_school_european_history:3434",
  "mmmlu:PT_BR:high_school_european_history:3443",
  "mmmlu:PT_BR:high_school_european_history:3446",
  "mmmlu:PT_BR:high_school_geography:3493",
  "mmmlu:PT_BR:high_school_geography:3611",
  "mmmlu:PT_BR:high_school_geography:3629",
  "mmmlu:PT_BR:high_school_statistics:5525",
  "oab:2019-01-57",
  "official:etec-2027-2027/1-q43-1cot4hx",
  "official:etec-2027-2027/1-q22-1mqbin8",
  "official:etec-2024-2024/2-q33-1gcddux",
  "official:etec-2019-2019/2-q40-1g4o31n",
  "official:etec-2016-2016/2-q26-y8ir4y",
  "official:etec-2014-2014/2-q21-1bmffps",
  "official:etec-2014-2014/1-q26-1ei77x4",
  "official:etec-2013-2013/1-q32-189hp3d",
  "official:etec-2013-2013/1-q31-2dtlaf",
  "expanded:cp2-2019-1-q013",
  "expanded:enem-inep-2015-d2-azul-q169",
  "expanded:enem-inep-2022-d2-azul-q170",
  "expanded:espcex-2017-1dia-q024",
  "expanded:fuvest-2007-1fase-prova-v-q055",
  "expanded:fuvest-2012-1fase-prova-v-q005",
  "expanded:ime-2008-objetiva-cfg-q026",
  "expanded:obf-2007-1fase-8serie-prova1-q002",
  "expanded:upe-2016-ssa1-dia2-q042",
  "expanded:upe-2018-ssa2-dia1-q012",
  "expanded:upe-2019-ssa2-dia2-q001",
  "expanded:upe-2023-ssa2-dia1-q022",
  "mmmlu:PT_BR:high_school_physics:4777",
  "mmmlu:PT_BR:high_school_statistics:5586",
  "official:etec-2015-2015/1-q2-w4arw3",
  "expanded:cefetmg-2014-q053",
  "expanded:enem-inep-2013-d2-azul-q162",
  "expanded:enem-inep-2019-d2-azul-q143",
  "expanded:enem-inep-2023-d1-azul-q076",
  "expanded:enem-inep-2024-d2-azul-q101",
  "expanded:espcex-2015-2dia-q027",
  "expanded:espcex-2021-2dia-q020",
  "expanded:etec-2024-1s-q028",
  "expanded:fuvest-2006-1fase-prova-v-q046",
  "expanded:fuvest-2020-primeira-fase-prova-v-q085",
  "expanded:fuvest-2026-simulado-fase1-prova-s1-q086",
  "expanded:ime-2007-provaobj-2008-q037",
  "expanded:pas-unb-2023-etapa1-q015",
  "expanded:uerj-2018-2s-q008",
  "expanded:unb-2025-conhecimentos2-q119",
  "expanded:unicamp-2013-f12013qz-q002",
  "expanded:unicamp-2013-f12013qz-q018",
  "expanded:unicamp-2013-f12013ry-q018",
  "expanded:unicamp-2013-f12013sx-q018",
  "expanded:upe-2021-ssa3-dia1-q008",
  "expanded:upe-2024-ssa3-dia2-q016",
  "mmmlu:PT_BR:college_mathematics:1132",
  "mmmlu:PT_BR:high_school_european_history:3317",
  "mmmlu:PT_BR:high_school_european_history:3324",
  "mmmlu:PT_BR:high_school_mathematics:4263",
  "mmmlu:PT_BR:high_school_mathematics:4399",
  "official:etec-2026-2026/2-q27-mbkx4n",
  "official:etec-2026-2026/1-q41-erx0ft",
  "official:etec-2022-2022/2-q41-1rmfl2p",
  "official:etec-2022-2022/2-q40-190blpe",
  "official:etec-2018-2018/2-q10-3t8gpj",
  "official:etec-2016-2016/1-q40-9s0xi2",
  "official:etec-2015-2015/2-q25-1jz82ft",
  "expanded:cefetmg-2009-q020",
  "expanded:cefetmg-2019-q048",
  "expanded:encceja-2022-em-ciencias-q013",
  "expanded:enem-inep-2018-d2-azul-q128",
  "expanded:fuvest-2017-1fase-prova-v-q043",
  "expanded:fuvest-2020-primeira-fase-prova-v-q084",
  "expanded:pas-unb-2018-etapa2-q044",
  "expanded:pas-unb-2020-etapa1-parte2-q065",
  "expanded:pas-unb-2023-etapa3-q026",
  "expanded:pas-unb-2023-etapa3-q118",
  "expanded:pas-unb-2025-etapa3-q015",
  "expanded:unb-2019-dia1-q111",
  "expanded:unb-2019-dia1-q117",
  "expanded:unb-2022-conhecimentos3-q088",
  "expanded:unb-2022-conhecimentos3-q090",
  "expanded:unb-2023-dia2-q004",
  "expanded:upe-2021-ssa3-dia2-q021",
  "mmmlu:PT_BR:high_school_world_history:5985",
  "official:etec-2024-2024/2-q34-18lul38",
  "official:etec-2024-2024/2-q2-1glefmt",
  "official:etec-2024-2024/1-q2-1jh4k2",
  "official:etec-2020-2020/1-q7-17gd1g7",
  "official:etec-2019-2019/1-q17-46t4km",
  "official:etec-2019-2019/1-q16-jg6287",
]);

const ANNULLED = new Set(["oab:2022-03-50"]); // annulled after appeals; no correct alternative

/**
 * Hosted figure crops produced by the figure-rescue pipeline
 * (external hosting, download on demand — never preinstalled).
 * When tools/figure-rescue-manifest.json exists, rows it lists are
 * reinstated: their figure is supplied externally. Accepted
 * shapes: an array of ids/objects, {figures: [{questions:
 * [{externalId}]}]} (the extractor's manifest), {questions|items:
 * [{externalId|id}]}, or an object keyed by externalId.
 */
function loadFigureManifestIds() {
  const path = join(root, "tools/figure-rescue-manifest.json");
  if (!existsSync(path)) return new Set();
  const data = JSON.parse(readFileSync(path, "utf8"));
  const ids = new Set();
  const take = (entry) => {
    if (typeof entry === "string") ids.add(entry);
    else if (entry && typeof entry === "object") {
      const id = entry.externalId ?? entry.id;
      if (typeof id === "string") ids.add(id);
      // Extractor manifest nests questions under each figure; the
      // figure entry itself carries no externalId.
      if (Array.isArray(entry.questions)) entry.questions.forEach(take);
    }
  };
  if (Array.isArray(data)) data.forEach(take);
  else if (data && typeof data === "object") {
    for (const key of ["figures", "questions", "items", "entries"]) {
      if (Array.isArray(data[key])) data[key].forEach(take);
    }
    if (ids.size === 0 && !("figures" in data)) Object.keys(data).forEach((key) => ids.add(key));
  }
  return ids;
}
const FIGURE_MANIFEST_IDS = loadFigureManifestIds();

/**
 * Support-text quarantine list (Gabriel 2026-12-24): rows the
 * full-seed classifier audit proved point at a texto-base absent
 * from the stem (booklet assertions, implicit deictics) that the
 * pattern detector cannot reach. Reinstate only with the base
 * text attached from the official exam (tools/base-text-rescue.json
 * entries are applied before this check and exempt the row).
 */
function loadBaseTextQuarantineIds() {
  const path = join(root, "tools/base-text-quarantine.json");
  if (!existsSync(path)) return new Set();
  const data = JSON.parse(readFileSync(path, "utf8"));
  const ids = new Set();
  for (const entry of data.rows ?? []) {
    if (entry && typeof entry.externalId === "string") ids.add(entry.externalId);
  }
  return ids;
}
const BASE_TEXT_QUARANTINE_IDS = loadBaseTextQuarantineIds();

function quarantineReason(row) {
  if (ANNULLED.has(row[P.id])) return "annulled-question";
  // Classified figure-audit quarantine (docs/FIGURE-QUARANTINE.md).
  // A hosted crop in the rescue manifest reinstates figure rows;
  // merged/missing-context rows stay quarantined regardless.
  const classified = FIGURE_QUARANTINE.get(row[P.id]);
  if (
    classified &&
    !(classified === "figure-reference-missing" && FIGURE_MANIFEST_IDS.has(row[P.id]))
  )
    return classified;
  const prompt = row[P.prompt];
  const opts = optionsOf(row);
  const all = [prompt, ...opts].join("\n");
  if (RE.answerLeak.test(all)) return "answer-leak";
  if (RE.valorOnlyPrompt.test(prompt)) return "valor-only-prompt-missing-stem";
  if (altRunInPrompt(prompt) && !inlineOptionsInPrompt(row)) return "merged-alt-block-in-prompt";
  if (opts.some((o) => RE.headerAnywhere.test(o))) return "option-contains-questao-header";
  const statement = prompt
    .replace(/^\s*(?:a\s+)?quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\s*[-–—:.]?\s*/i, "")
    .replace(/para responder [àa]s quest[õo]es[^.\n]*/gi, "")
    .replace(/quest[õo]es de n[úu]meros?\s*\d+\s*(?:a|e)\s*\d+/gi, "");
  if (/\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i.test(statement)) return "merged-header-in-prompt";
  if (opts.some((o) => /[a-zà-ÿ]\s\([A-E]\)\s[a-zà-ÿ]/.test(o))) return "option-alt-label-splice";
  if (optionContamination(row)) return "option-contaminated-unrepairable";
  if (duplicateOptions(row)) return "duplicate-options";
  if (fragmentOption(row)) return "fragment-option";
  if (RE.exoticGlyph.test(all) || RE.pua.test(all)) return "exotic/private-glyph";
  if (RE.standaloneEquals.test(prompt)) return "scrambled-equation";
  if (
    (figureRef(prompt) || optionFigureRef(opts)) &&
    !FIGURE_KEEP.has(row[P.id]) &&
    !FIGURE_MANIFEST_IDS.has(row[P.id]) &&
    !hasTranscribedFigureData(all) &&
    !hasHostedImage(all)
  )
    return "figure-reference-missing";
  if (missingBaseText(prompt)) return "missing-base-text";
  if (BASE_TEXT_QUARANTINE_IDS.has(row[P.id])) return "missing-base-text";
  if (opts.some((o) => /[,;]$/.test(o.trim()) && o.trim().length > 20 && row[P.provider] === 0))
    return "option-truncated";
  return null;
}

// ---------------------------------------------------------------- main
const { files, rows } = decodeChunks();
const rescue =
  rescuePath && existsSync(rescuePath) ? JSON.parse(readFileSync(rescuePath, "utf8")) : {};
const report = {
  totalBefore: rows.length,
  found: {},
  repairedRowsByCategory: {},
  quarantinedByReason: {},
  quarantinedByBanca: {},
  quarantinedIds: {},
  figureManifestIds: FIGURE_MANIFEST_IDS.size,
  rescued: [],
  remaining: {},
};
const bump = (obj, key) => (obj[key] = (obj[key] ?? 0) + 1);

report.foundUniqueRows = 0;
for (const row of rows) {
  const cats = detect(row);
  if (cats.size) report.foundUniqueRows++;
  for (const cat of cats) bump(report.found, cat);
}
report.repairedUniqueRows = 0;

const seenExact = new Map();
const kept = [];
const heldMissingBase = [];
const displacedBases = [];
let deduped = 0;
for (const row of rows) {
  const exactKey = `${row[P.prompt]}${JSON.stringify(row[P.payload])}`;
  if (seenExact.has(exactKey)) {
    deduped++;
    bump(report.quarantinedByReason, "exact-duplicate");
    (report.quarantinedIds["exact-duplicate"] ??= []).push(row[P.id]);
    continue;
  }
  seenExact.set(exactKey, row[P.id]);

  const repairs = new Set();
  let repaired = repairRow(row, repairs, displacedBases);

  // Web rescue: exact question + key verified against a source.
  const rescueEntry = rescue[row[P.id]];
  if (rescueEntry) {
    repaired = [...repaired];
    repaired[P.prompt] = rescueEntry.prompt;
    repaired[P.payload] = [...rescueEntry.options, rescueEntry.correctIndex];
    repaired[P.note] = [repaired[P.note], `Formatação conferida na fonte: ${rescueEntry.source}`]
      .filter(Boolean)
      .join(" · ");
    repairs.add("web-rescued-exact-match");
    report.rescued.push(row[P.id]);
  }

  const reason = quarantineReason(repaired);
  if (reason === "missing-base-text") {
    heldMissingBase.push({ row: repaired, repairs });
    continue;
  }
  if (reason) {
    bump(report.quarantinedByReason, reason);
    bump(report.quarantinedByBanca, row[P.banca] ?? "MMMLU");
    (report.quarantinedIds[reason] ??= []).push(row[P.id]);
    continue;
  }
  for (const cat of repairs) bump(report.repairedRowsByCategory, cat);
  if (repairs.size) report.repairedUniqueRows++;
  kept.push(repaired);
}

// Reattach displaced ETEC texto-base to following same-edition rows
// whose prompt references a base that is missing (short prompt).
let basesReattached = 0;
const editionOf = (id) => id.match(/etec-(\d{4}-\d{4}\/\d)/)?.[1] ?? null;
const questionNumberOf = (id) => Number(id.match(/-q0*(\d{1,3})-/)?.[1] ?? NaN);
for (const { fromId, tail } of displacedBases) {
  const edition = editionOf(fromId);
  const fromNumber = questionNumberOf(fromId);
  for (const candidate of [...kept, ...heldMissingBase.map((h) => h.row)]) {
    if (editionOf(candidate[P.id]) !== edition) continue;
    const n = questionNumberOf(candidate[P.id]);
    if (!(n > fromNumber && n <= fromNumber + 5)) continue;
    if (candidate[P.prompt].length < 400 && RE.missingBase.test(candidate[P.prompt])) {
      candidate[P.prompt] = `${tail}\n\n${candidate[P.prompt]}`;
      basesReattached++;
    }
  }
}
// Range texto-base sharing (Gabriel 2026-12-24): a head row whose
// prompt carries "Leia … para responder às questões de 21 a 24" +
// passage shares that passage with every covered sibling that
// references the base without carrying it (ETEC 2026/1 Q23/Q24
// starved while Q21/Q22 carried the song). Wrapped instructions
// and enumerated ranges included; passage extraction drops the
// head row's own stem (last short line before its alternatives,
// which are not in the prompt tuple).
let rangeBasesShared = 0;
{
  const examOf = (id) => {
    const expanded = id.match(/^expanded:(.+)-q0*(\d+)([a-z])?$/);
    if (expanded) return { exam: `exp:${expanded[1]}`, num: Number(expanded[2]) };
    const etec = id.match(/^official:(etec-\d{4}-\d{4}\/\d)-q0*(\d+)-/);
    if (etec) return { exam: `etec:${etec[1]}`, num: Number(etec[2]) };
    return null;
  };
  const rangeInstruction =
    /(?:leia|observe|analise|considere)[\s\S]{0,140}?quest[õo]es?\s+(?:de\s+)?(?:n[úu]meros?\s+)?0*(\d{1,3})(?:\s*,\s*0*\d{1,3})*\s*(?:a|e|à|-)\s*0*(\d{1,3})\b|para responder (?:a|à)s quest[õo]es?\s+(?:de\s+)?(?:n[úu]meros?\s+)?0*(\d{1,3})(?:\s*,\s*0*\d{1,3})*\s*(?:a|e|à|-)\s*0*(\d{1,3})\b/i;
  const allRows = [...kept, ...heldMissingBase.map((h) => h.row)];
  const byExam = new Map();
  for (const row of allRows) {
    const parsed = examOf(row[P.id]);
    if (!parsed) continue;
    if (!byExam.has(parsed.exam)) byExam.set(parsed.exam, []);
    byExam.get(parsed.exam).push({ row, num: parsed.num });
  }
  for (const [exam, entries] of byExam) {
    void exam;
    for (const head of entries) {
      const match = head.row[P.prompt].match(rangeInstruction);
      if (!match || match.index === undefined) continue;
      const from = Number(match[1] ?? match[3]);
      const to = Number(match[2] ?? match[4]);
      if (!(from >= 1 && to >= from && to - from <= 12)) continue;
      if (head.num < from || head.num > to) continue;
      const tail = head.row[P.prompt].slice(match.index).trim();
      const lines = tail.split("\n").filter((line) => line.trim());
      if (lines.length < 3) continue;
      const lastLine = lines.at(-1) ?? "";
      const passage =
        lastLine.length < 300 ? lines.slice(0, -1).join("\n").trim() : tail;
      if (passage.length < 120) continue;
      for (const sibling of entries) {
        if (sibling.row === head.row) continue;
        if (sibling.num < from || sibling.num > to) continue;
        if (!missingBaseText(sibling.row[P.prompt]) && sibling.row[P.prompt].length >= 400)
          continue;
        if (sibling.row[P.prompt].includes(passage.slice(80, 200))) continue;
        sibling.row[P.prompt] = `${passage}\n\n${sibling.row[P.prompt]}`;
        rangeBasesShared++;
      }
    }
  }
}
report.rangeBasesShared = rangeBasesShared;
for (const { row, repairs } of heldMissingBase) {
  const reason = quarantineReason(row);
  if (reason) {
    bump(report.quarantinedByReason, reason);
    bump(report.quarantinedByBanca, row[P.banca] ?? "MMMLU");
    (report.quarantinedIds[reason] ??= []).push(row[P.id]);
  } else {
    for (const cat of repairs) bump(report.repairedRowsByCategory, cat);
    bump(report.repairedRowsByCategory, "displaced-base-reattached");
    report.repairedUniqueRows++;
    kept.push(row);
  }
}
{
  const seenKept = new Set();
  for (let i = kept.length - 1; i >= 0; i--) {
    const key = `${kept[i][P.prompt]}${JSON.stringify(kept[i][P.payload])}`;
    if (seenKept.has(key)) {
      bump(report.quarantinedByReason, "exact-duplicate");
      (report.quarantinedIds["exact-duplicate"] ??= []).push(kept[i][P.id]);
      kept.splice(i, 1);
    } else seenKept.add(key);
  }
}
report.displacedBases = displacedBases.length;
report.basesReattached = basesReattached;
report.deduped = deduped;
report.totalAfter = kept.length;
report.officialAfter = kept.filter((r) => r[P.tier] === 0).length;
report.unofficialAfter = kept.filter((r) => r[P.tier] === 1).length;
report.etecAfter = kept.filter((r) => r[P.banca] === "ETEC").length;
const VESTIBULINHO_BANCAS = new Set([
  "ETEC",
  "COTUCA",
  "COTIL",
  "Colégio Pedro II",
  "CEFET-MG",
  "IFES",
  "IFSC",
  "IFFar",
  "IFPA",
  "IFG",
  "IFPE",
]);
report.vestibulinhoAfter = kept.filter((r) => VESTIBULINHO_BANCAS.has(r[P.banca])).length;
for (const row of kept) for (const cat of detect(row)) bump(report.remaining, cat);

console.log(JSON.stringify(report, null, 1));

if (write) {
  // Preserve chunk layout: same number of chunks, rows redistributed
  // proportionally in original order.
  const perChunk = Math.ceil(kept.length / files.length);
  files.forEach((file, i) => {
    const slice = kept.slice(i * perChunk, (i + 1) * perChunk);
    const raw = slice.map((r) => JSON.stringify(r)).join("\n") + "\n";
    const b64 = gzipSync(Buffer.from(raw, "utf8"), { level: 9 }).toString("base64");
    const name = `SEED_CHUNK_${i}`;
    writeFileSync(
      join(seedDir, file),
      `// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\nexport const ${name} =\n  "${b64}";\n`,
    );
    console.log(file, slice.length, "rows");
  });
  console.log(
    `seed ${report.totalBefore} -> ${report.totalAfter} (official ${report.officialAfter}, unofficial ${report.unofficialAfter}, ETEC ${report.etecAfter})`,
  );
}
