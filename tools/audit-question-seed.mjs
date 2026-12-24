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
const P = { provider: 0, id: 1, type: 2, prompt: 3, payload: 5, banca: 9, year: 10, tier: 13, note: 16 };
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
  leadingHeader: /^\s*quest[aã]o\s*0*\d{1,3}\s*[-–—:.]?\s+(?=[A-ZÀ-Þ"“'(])/i,
  headerAnywhere: /\bquest[aã]o\s*0*\d{1,3}\b/i,
  footerBullet: /•\s*\d{1,3}\s*•/,
  footerPag: /\bP[ÁA]G\.?\s*\d{1,3}(?:\s*\/\s*\d{1,3})?\b/i,
  footerDatetime: /\b\d{1,2}\/\d{1,2}\/\d{4}[, ]+\d{1,2}:\d{2}(?::\d{2})?\b/,
  footerVestibulinho: /\bVESTIBULINHO\b/i,
  watermark: /(ENEM\s?20\d\d){3,}/,
  softHyphen: /¬/,
  control: /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/,
  ligature: /[ﬁﬂ]/,
  ligatureSplit: /\b(fi|fl)\s+(?=[a-zà-ÿ]{2,})/,
  pua: /[\ue000-\uf8ff]/,
  answerLeak: /Alternativa Correta:\s*[a-eA-E]\b|\bresposta\s+correta\s*[:=]\s*[a-e]\b/,
  exoticGlyph: /[\u0b80-\u0bff\u0c00-\u0c7f\u0900-\u097f\u1200-\u137f\u0600-\u06ff]/,
  standaloneEquals: /(?:^|\n)\s*=\s*(?:\n|$)/,
  figureStrong:
    /\b(figura|imagem|gr[aá]fico|charge|mapa|esquema|diagrama|tirinha|fotografia|infogr[aá]fico|cartum|quadrinho)\b[^.\n]{0,50}\b(abaixo|acima|a seguir|ao lado|seguinte)\b|\b(de acordo com|com base n[ao]|observando|analisando|a partir d[ao]|na|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|gr[aá]fico|charge|mapa|esquema|diagrama|tirinha)\b|\b(figura|gr[aá]fico|tabela)\s+\d+\b/i,
  missingBase:
    /\b(de acordo com|segundo|conforme|no|do|da)\s+(o\s+|a\s+)?(texto|trecho|poema|fragmento|autor|autora|can[çc][ãa]o|f[áa]bula|letra|m[úu]sica|hist[óo]ria)\b|\b(linha|verso)s?\s+\d+\b|\btexto\s+(i{1,3}|iv|v|\d+)\b/i,
};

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
    return (
      t.length === 0 ||
      /^\(\s*\)$/.test(t) ||
      t === "cm" ||
      /^[^0-9a-zA-ZÀ-ÿ]+$/.test(t)
    );
  });
}
function optionContamination(row) {
  return optionsOf(row).some((o) => CONTAMINATION_MARKERS.some((re) => re.test(o)));
}
const CONTAMINATION_MARKERS = [
  /\n[ \t]*TEXTO\s+(?:[IVX]+|\d+)\b/i,
  /\n[ \t]*Texto para (?:as|a) quest/i,
  /\n[ \t]*(?:Leia|Analise|Observe|Considere)\b[^\n]{0,60}\b(?:texto|trecho|poema|can[çc][ãa]o|f[áa]bula|imagem|figura)\b/i,
  /\bVESTIBULINHO\b/i,
  /\bFolha de Respostas\b/i,
  /\n[ \t]*Quest[aã]o\s*0*\d{1,3}\b/i,
  /\bpara responder [àa]s quest[õo]es\b/i,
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
  return opts.length >= 4 && opts.filter((o) => o.trim().length > 12 && row[P.prompt].includes(o.trim())).length >= 3;
}

function detect(row) {
  const found = new Set();
  const prompt = row[P.prompt];
  const opts = optionsOf(row);
  const all = [prompt, ...opts].join("\n");
  if (
    RE.leadingNumber.test(prompt) ||
    RE.leadingHeader.test(prompt) ||
    (row[P.type] === 1 && /^\s*\d{1,3}\s+(?=(?:[A-ZÀ-Þ][a-zà-ÿ]{2,}|[AO]\s+[a-zà-ÿ]))/.test(prompt)) ||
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
  if (RE.softHyphen.test(all) || RE.control.test(all) || RE.ligature.test(all) || RE.ligatureSplit.test(all))
    found.add("glyph/ligature-damage");
  if (RE.pua.test(all) || RE.exoticGlyph.test(all)) found.add("exotic/private-glyph");
  if (RE.answerLeak.test(all)) found.add("answer-leak");
  if (RE.standaloneEquals.test(prompt)) found.add("scrambled-equation");
  if (RE.figureStrong.test(prompt) && !/figura de linguagem/i.test(prompt))
    found.add("figure-reference");
  if (prompt.length < 350 && RE.missingBase.test(prompt) && !prompt.includes("“") && !prompt.includes('"'))
    found.add("missing-base-text");
  if (opts.some((o) => /^\(\s*\)\s+/.test(o))) found.add("checkbox-option-prefix");
  if (opts.some((o, i) => new RegExp(`^\\s*\\(?${"abcde"[i]}\\)\\s+`, "i").test(o)))
    found.add("option-letter-prefix");
  if (/Enunciado\s+\d+\s*\|/.test(prompt)) found.add("enunciado-pipe-assertions");
  if (row[P.provider] === 1 && opts.some((o) => /^-?\d+\.\d+$/.test(o.trim())))
    found.add("decimal-point-option");
  if (/[^\S\n]{2,}|\u00a0|\u200b/.test(all)) found.add("whitespace-noise");
  if (/[a-zà-ÿ]\s+[.,;:!?]/.test(all)) found.add("space-before-punctuation");
  if (/\b(m|cm|km|mm)2\b|\b(m|cm|km)3\b/.test(all)) found.add("flattened-unit-exponent");
  if (opts.some((o) => /[,;]$/.test(o.trim()) && o.trim().length > 20)) found.add("option-ends-comma/semicolon");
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
    .replace(/\bfl\s+(?=(ores|oresta|utuante|ex[íi]vel|uido|ama|echa|oco|or)\b)/gi, "fl");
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

function repairRow(row, repairs, displacedBases) {
  const out = [...row];
  let prompt = cleanGlyphs(String(out[P.prompt]), repairs);
  let opts = optionsOf(out).map((o) => cleanGlyphs(o, repairs));

  // Leading item number / own header.
  let stripped = prompt
    .replace(/^\s*\d{1,3}[ªa]\s+QUEST[ÃA]O\s*\n?/i, "")
    .replace(RE.leadingHeader, "")
    .replace(RE.leadingNumber, "");
  const idNumber = out[P.id].match(/(?:^|[-_])q0*(\d{1,3})(?:\b|[-_])/)?.[1];
  if (idNumber) {
    stripped = stripped.replace(new RegExp(`^\\s*0*${idNumber}\\s*[-–.)]?\\s+(?=[A-ZÀ-Þ"“'(])`), "");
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
      } else if (out[P.provider] === 4 && i === opts.length - 1 && !/Folha de Respostas/i.test(tail)) {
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
      let next = o.replace(/^\(\s*\)\s+/, "");
      if (next !== o) repairs.add("checkbox-option-prefix");
      const letter = new RegExp(`^\\s*\\(?${"abcde"[i]}\\)\\s+`, "i");
      if (letter.test(next) && opts.every((x, j) => new RegExp(`^\\s*\\(?${"abcde"[j]}\\)\\s+`, "i").test(x))) {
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
        const lines = o.split("\n").map((l) => l.trim()).filter(Boolean);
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
      .replace(/([a-zà-ÿ])\s+([.,;:!?])/g, "$1$2")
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
const ANNULLED = new Set(["oab:2022-03-50"]); // annulled after appeals; no correct alternative

function quarantineReason(row) {
  if (ANNULLED.has(row[P.id])) return "annulled-question";
  const prompt = row[P.prompt];
  const opts = optionsOf(row);
  const all = [prompt, ...opts].join("\n");
  if (RE.answerLeak.test(all)) return "answer-leak";
  if (altRunInPrompt(prompt) && !inlineOptionsInPrompt(row)) return "merged-alt-block-in-prompt";
  if (opts.some((o) => RE.headerAnywhere.test(o))) return "option-contains-questao-header";
  const statement = prompt
    .replace(/para responder [àa]s quest[õo]es[^.\n]*/gi, "")
    .replace(/quest[õo]es de n[úu]meros?\s*\d+\s*(?:a|e)\s*\d+/gi, "");
  if (/\bquest[aã]o\s*0*\d{1,3}\b/i.test(statement)) return "merged-header-in-prompt";
  if (opts.some((o) => /[a-zà-ÿ]\s\([A-E]\)\s[a-zà-ÿ]/.test(o)))
    return "option-alt-label-splice";
  if (optionContamination(row)) return "option-contaminated-unrepairable";
  if (duplicateOptions(row)) return "duplicate-options";
  if (fragmentOption(row)) return "fragment-option";
  if (RE.exoticGlyph.test(all) || RE.pua.test(all)) return "exotic/private-glyph";
  if (RE.standaloneEquals.test(prompt)) return "scrambled-equation";
  if (
    RE.figureStrong.test(prompt) &&
    !/figura de linguagem/i.test(prompt) &&
    !/\d+[.,]?\d*\s*(cm|mm|km|m\b|kg|g\b|%|reais)/i.test(prompt.slice(prompt.search(RE.figureStrong)))
  )
    return "figure-reference-missing";
  if (prompt.length < 350 && RE.missingBase.test(prompt) && !prompt.includes("“") && !prompt.includes('"'))
    return "missing-base-text";
  if (opts.some((o) => /[,;]$/.test(o.trim()) && o.trim().length > 20 && row[P.provider] === 0))
    return "option-truncated";
  return null;
}

// ---------------------------------------------------------------- main
const { files, rows } = decodeChunks();
const rescue = rescuePath && existsSync(rescuePath) ? JSON.parse(readFileSync(rescuePath, "utf8")) : {};
const report = {
  totalBefore: rows.length,
  found: {},
  repairedRowsByCategory: {},
  quarantinedByReason: {},
  quarantinedIds: {},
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
  if (reason === "missing-base-text" && repaired[P.provider] === 4) {
    heldMissingBase.push({ row: repaired, repairs });
    continue;
  }
  if (reason) {
    bump(report.quarantinedByReason, reason);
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
for (const { row, repairs } of heldMissingBase) {
  const reason = quarantineReason(row);
  if (reason) {
    bump(report.quarantinedByReason, reason);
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
const VESTIBULINHO_BANCAS = new Set(["ETEC","COTUCA","COTIL","Colégio Pedro II","CEFET-MG","IFES","IFSC","IFFar","IFPA","IFG","IFPE"]);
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
