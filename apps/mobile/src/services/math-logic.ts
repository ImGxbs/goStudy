/**
 * Pure parser turning math written as text adaptations (x^2, sqrt(2),
 * 1/2, <=, \frac{1}{2}, $...$) into a render model for school-style
 * notation: stacked fractions, raised exponents, lowered subscripts,
 * radical with overline, Greek letters and proper symbols.
 *
 * Conservative by design: prose, dates (21/12/2026), URLs, file paths
 * and snake_case identifiers must pass through untouched. Only
 * explicit LaTeX, unambiguous plain adaptations, and already-unicode
 * math become math nodes.
 */
import { normalizeMathGlyphs } from "@study-platform/core";

export const RADICAL_SIGN = "\u221a";

export type MathNode =
  | { kind: "text"; text: string; math?: boolean }
  | { kind: "frac"; numerator: MathNode[]; denominator: MathNode[] }
  | { kind: "sup"; base: MathNode[]; exponent: MathNode[] }
  | { kind: "sub"; base: MathNode[]; subscript: MathNode[] }
  | { kind: "sqrt"; content: MathNode[]; index: MathNode[] | null }
  | { kind: "group"; open: string; close: string; children: MathNode[] };

const GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
};

const LATEX_SYMBOLS: Record<string, string> = {
  ...GREEK,
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  pm: "±",
  mp: "∓",
  times: "×",
  div: "÷",
  cdot: "·",
  infty: "∞",
  degree: "°",
  circ: "°",
  angle: "∠",
  perp: "⊥",
  parallel: "∥",
  triangle: "△",
  sim: "∼",
  cong: "≅",
  equiv: "≡",
  propto: "∝",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  supset: "⊃",
  subseteq: "⊆",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  forall: "∀",
  exists: "∃",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  leftrightarrow: "↔",
  mapsto: "↦",
  ldots: "…",
  cdots: "⋯",
  prime: "′",
  partial: "∂",
  nabla: "∇",
  sum: "∑",
  prod: "∏",
  int: "∫",
  log: "log",
  ln: "ln",
  sen: "sen",
  sin: "sin",
  cos: "cos",
  tan: "tan",
  tg: "tg",
  lim: "lim",
  max: "max",
  min: "min",
};

const SUPERSCRIPT_CHARS: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁺": "+",
  "⁻": "-",
  ⁿ: "n",
  ⁱ: "i",
  ˣ: "x",
};
const SUBSCRIPT_CHARS: Record<string, string> = {
  "₀": "0",
  "₁": "1",
  "₂": "2",
  "₃": "3",
  "₄": "4",
  "₅": "5",
  "₆": "6",
  "₇": "7",
  "₈": "8",
  "₉": "9",
  "₊": "+",
  "₋": "-",
  ₐ: "a",
  ₑ: "e",
  ₒ: "o",
  ₓ: "x",
  ₙ: "n",
};

function text(value: string, math = false): MathNode {
  return math ? { kind: "text", text: value, math: true } : { kind: "text", text: value };
}

function mergeText(nodes: MathNode[]): MathNode[] {
  const out: MathNode[] = [];
  for (const node of nodes) {
    const prev = out[out.length - 1];
    if (
      node.kind === "text" &&
      prev?.kind === "text" &&
      Boolean(node.math) === Boolean(prev.math)
    ) {
      prev.text += node.text;
    } else if (node.kind !== "text" || node.text.length > 0) {
      out.push(node.kind === "text" ? { ...node } : node);
    }
  }
  return out;
}

/** Read a balanced {...} or (...) group starting at index of opener. */
function readGroup(input: string, start: number): { content: string; end: number } | null {
  const open = input[start];
  const close = open === "{" ? "}" : open === "(" ? ")" : open === "[" ? "]" : null;
  if (!close) return null;
  let depth = 0;
  for (let i = start; i < input.length; i++) {
    if (input[i] === open) depth++;
    else if (input[i] === close) {
      depth--;
      if (depth === 0) return { content: input.slice(start + 1, i), end: i + 1 };
    }
  }
  return null;
}

/** Parse LaTeX-ish math content (inside $...$ or a command argument). */
export function parseLatexMath(rawInput: string): MathNode[] {
  const input = normalizeMathGlyphs(rawInput);
  const nodes: MathNode[] = [];
  let i = 0;
  const pushMath = (value: string) => nodes.push(text(value, true));

  const parseArgument = (): MathNode[] => {
    while (input[i] === " ") i++;
    if (input[i] === "{" || input[i] === "(") {
      const group = readGroup(input, i);
      if (group) {
        i = group.end;
        return parseLatexMath(group.content);
      }
    }
    if (input[i] === "\\") {
      const start = i;
      const parsed = parseCommand();
      return parsed.length > 0 ? parsed : [text(input.slice(start, i), true)];
    }
    const ch = input[i] ?? "";
    i++;
    return ch ? [text(ch, true)] : [];
  };

  const parseCommand = (): MathNode[] => {
    const match = /^\\([a-zA-Z]+)/.exec(input.slice(i));
    if (!match) {
      // Escaped char like \% or \, spacing.
      const ch = input[i + 1] ?? "";
      i += 2;
      return ch === "," || ch === ";" || ch === " " ? [text(" ", true)] : [text(ch, true)];
    }
    const name = match[1] ?? "";
    i += match[0].length;
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const numerator = parseArgument();
      const denominator = parseArgument();
      return [{ kind: "frac", numerator, denominator }];
    }
    if (name === "sqrt") {
      let index: MathNode[] | null = null;
      if (input[i] === "[") {
        const group = readGroup(input, i);
        if (group) {
          index = parseLatexMath(group.content);
          i = group.end;
        }
      }
      return [{ kind: "sqrt", content: parseArgument(), index }];
    }
    if (name === "text" || name === "mathrm" || name === "operatorname") {
      const arg = parseArgument();
      return arg.map((n) => (n.kind === "text" ? text(n.text) : n));
    }
    if (name === "left" || name === "right") {
      const ch = input[i] ?? "";
      i++;
      return ch && ch !== "." ? [text(ch, true)] : [];
    }
    const symbol = LATEX_SYMBOLS[name];
    if (symbol) return [text(symbol, true)];
    return [text(name, true)]; // unknown command: keep the word, drop backslash
  };

  while (i < input.length) {
    const ch = input[i] ?? "";
    if (ch === "\\") {
      nodes.push(...parseCommand());
    } else if (ch === "^" || ch === "_") {
      i++;
      const script = parseArgument();
      const base = nodes.length > 0 ? [nodes.pop() as MathNode] : [];
      // \circ as exponent is the degree sign, not a raised circle.
      if (
        ch === "^" &&
        script.length === 1 &&
        script[0]?.kind === "text" &&
        script[0].text === "°"
      ) {
        nodes.push(...base, text("°", true));
      } else {
        nodes.push(
          ch === "^"
            ? { kind: "sup", base, exponent: script }
            : { kind: "sub", base, subscript: script },
        );
      }
    } else if (ch === "{") {
      const group = readGroup(input, i);
      if (group) {
        nodes.push(...parseLatexMath(group.content));
        i = group.end;
      } else {
        i++;
      }
    } else if (ch === "}") {
      i++;
    } else if (ch === "-") {
      pushMath("−");
      i++;
    } else if (ch === "*") {
      pushMath("×");
      i++;
    } else {
      // Consume a run of ordinary math characters.
      let j = i;
      while (j < input.length && !"\\^_{}".includes(input[j] ?? "")) j++;
      pushMath(input.slice(i, j).replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/!=/g, "≠"));
      i = j;
    }
  }
  return mergeText(nodes);
}

// Currency guard (seed audit 2026-12-24): 347 seed rows contain
// "R$", 207 with two amounts in one field ("R$3,00 e R$4,00").
// A "$" directly after a letter (R$, US$) is currency, never a math
// delimiter, so the text between two amounts is not parsed as LaTeX.
// Only the opening delimiter is guarded: "$R$" still parses.
const EXPLICIT_MATH =
  /(?<![A-Za-z])\$\$([\s\S]+?)\$\$|(?<![A-Za-z])\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

interface PlainMatch {
  nodes: MathNode[];
  length: number;
}

function isUrlContext(input: string, index: number): boolean {
  const before = input.slice(Math.max(0, index - 12), index);
  return /https?:\/\/\S*$/.test(before) || (/[\w./-]$/.test(before) && before.includes("/"));
}

const PLAIN_MATH_WINDOW = 2048;
const SCRIPT_CHARS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱˣ₀₁₂₃₄₅₆₇₈₉₊₋ₐₑₒₓₙ";

/**
 * Cheap start gate: matchPlain runs a dozen regexes, so calling it
 * at every prose character made long stems quadratic in practice
 * (slice + regex per char; worst seed question ~75 ms on desktop,
 * far worse on Hermes). Only positions that can begin a plain-math
 * form reach the regexes; every other char stays prose untouched.
 */
function possiblePlainMathStart(input: string, i: number): boolean {
  const ch = input[i] ?? "";
  if (/[0-9\\√(<>=!+≤≥≠±×÷·∞°πθαβγΔλμσφΩ∠⊥∈∉∪∩∅∀∃→←⇒⇔≈≡∝∑∫∂ℤℝℕℚ]/.test(ch)) return true;
  if (!/[A-Za-z]/.test(ch)) return false;
  const next = input[i + 1] ?? "";
  const afterNext = input[i + 2] ?? "";
  if (next === "^" || next === "_" || next === "/" || SCRIPT_CHARS.includes(next)) return true;
  if (/[0-9]/.test(next)) return true; // flattened x4 / H2O / 2pi handled at digit
  if (/[A-Za-z]/.test(next) && (/[0-9]/.test(afterNext) || SCRIPT_CHARS.includes(afterNext)))
    return true; // cm2 / CO2
  const word = input.slice(i, i + 4).toLowerCase();
  return word.startsWith("sqrt") || word.startsWith("raiz") || word.startsWith("pi");
}

/** Try plain-adaptation math at position i; null = leave as prose. */
function matchPlain(input: string, i: number): PlainMatch | null {
  // Bounded window: plain adaptations are local; an unbounded
  // slice(i) per character allocated O(n²) on long base texts.
  const rest = input.slice(i, i + PLAIN_MATH_WINDOW);
  let m: RegExpExecArray | null;

  // LaTeX commands outside dollars.
  if ((m = /^\\(frac|dfrac|tfrac)\s*/.exec(rest))) {
    let pos = m[0].length;
    const read = (): MathNode[] | null => {
      if (rest[pos] === "{") {
        const g = readGroup(rest, pos);
        if (!g) return null;
        pos = g.end;
        return parseLatexMath(g.content);
      }
      return null;
    };
    const numerator = read();
    const denominator = numerator ? read() : null;
    if (numerator && denominator) {
      return { nodes: [{ kind: "frac", numerator, denominator }], length: pos };
    }
    return null;
  }
  if ((m = /^\\sqrt\s*/.exec(rest))) {
    let pos = m[0].length;
    let index: MathNode[] | null = null;
    if (rest[pos] === "[") {
      const g = readGroup(rest, pos);
      if (g) {
        index = parseLatexMath(g.content);
        pos = g.end;
      }
    }
    if (rest[pos] === "{") {
      const g = readGroup(rest, pos);
      if (g)
        return {
          nodes: [{ kind: "sqrt", content: parseLatexMath(g.content), index }],
          length: g.end,
        };
    }
    return null;
  }
  if ((m = /^\\([a-zA-Z]+)/.exec(rest)) && (m[1] ?? "") in LATEX_SYMBOLS) {
    return { nodes: [text(LATEX_SYMBOLS[m[1] ?? ""] ?? "", true)], length: m[0].length };
  }

  // sqrt(...) / raiz(...) plain
  if ((m = /^(?:sqrt|raiz)\s*/i.exec(rest)) && rest[m[0].length] === "(") {
    const g = readGroup(rest, m[0].length);
    if (g) {
      return {
        nodes: [{ kind: "sqrt", content: parseMathText(g.content), index: null }],
        length: g.end,
      };
    }
  }
  // Radical fraction: 2√5/5, √5/10, √5/√2, 1/√2, 3√2/2√3.
  // The COTIL 2018 alternatives Gabriel photographed are exactly
  // this shape once Indic digits are normalized and the lost
  // fraction bar (a newline in the source) is restored.
  if (
    (m =
      /^([0-9]+)?\s*√\s*([0-9]+(?:[.,][0-9]+)?|[a-zA-Z])\s*\/\s*([0-9]+)?\s*(√\s*([0-9]+(?:[.,][0-9]+)?|[a-zA-Z])|[0-9]+(?:[.,][0-9]+)?|[a-zA-Z])(?![\w/])/.exec(
        rest,
      ))
  ) {
    const numerator: MathNode[] = [
      ...(m[1] ? [text(m[1], true)] : []),
      { kind: "sqrt", content: [text(m[2] ?? "", true)], index: null },
    ];
    const denominator: MathNode[] = m[5]
      ? [
          ...(m[3] ? [text(m[3], true)] : []),
          { kind: "sqrt", content: [text(m[5], true)], index: null },
        ]
      : [text(m[4] ?? "", true)];
    return { nodes: [{ kind: "frac", numerator, denominator }], length: m[0].length };
  }
  if (
    (m =
      /^([0-9]+(?:[.,][0-9]+)?|[a-zA-Z])\s*\/\s*([0-9]+)?\s*√\s*([0-9]+(?:[.,][0-9]+)?|[a-zA-Z])(?![\w/])/.exec(
        rest,
      ))
  ) {
    return {
      nodes: [
        {
          kind: "frac",
          numerator: [text(m[1] ?? "", true)],
          denominator: [
            ...(m[2] ? [text(m[2], true)] : []),
            { kind: "sqrt", content: [text(m[3] ?? "", true)], index: null },
          ],
        },
      ],
      length: m[0].length,
    };
  }
  // √(...) or √token
  if (rest.startsWith("√")) {
    if (rest[1] === "(") {
      const g = readGroup(rest, 1);
      if (g)
        return {
          nodes: [{ kind: "sqrt", content: parseMathText(g.content), index: null }],
          length: g.end,
        };
    }
    if ((m = /^√\s*([0-9]+(?:[.,][0-9]+)?|[a-zA-Z])/.exec(rest))) {
      return {
        nodes: [{ kind: "sqrt", content: [text(m[1] ?? "", true)], index: null }],
        length: m[0].length,
      };
    }
  }

  // Parenthesized fraction (a+b)/(c)
  if (rest[0] === "(") {
    const g = readGroup(rest, 0);
    if (g && rest[g.end] === "/" && rest[g.end + 1] === "(") {
      const g2 = readGroup(rest, g.end + 1);
      if (g2) {
        return {
          nodes: [
            {
              kind: "frac",
              numerator: parseMathText(g.content),
              denominator: parseMathText(g2.content),
            },
          ],
          length: g2.end,
        };
      }
    }
  }

  // base^exp / base_sub — base is a single letter, digit run, ) or ].
  // Never inside a word (snake_case identifiers stay prose).
  if (
    !/[A-Za-z0-9_]/.test(input[i - 1] ?? "") &&
    (m = /^([a-zA-Z]|[0-9]+(?:[.,][0-9]+)?)([\^_])/.exec(rest))
  ) {
    const base = m[1] ?? "";
    const op = m[2] ?? "";
    let pos = m[0].length;
    let script: MathNode[] | null = null;
    if (rest[pos] === "{" || rest[pos] === "(") {
      const g = readGroup(rest, pos);
      if (g) {
        script = parseMathText(g.content);
        pos = g.end;
      }
    } else if ((m = /^[+-]?[0-9]+(?:[.,][0-9]+)?|^[+-]?[a-zA-Z]/.exec(rest.slice(pos)))) {
      script = [text(m[0], true)];
      pos += m[0].length;
    }
    if (script) {
      const baseNode = [text(base, true)];
      return {
        nodes: [
          op === "^"
            ? { kind: "sup", base: baseNode, exponent: script }
            : { kind: "sub", base: baseNode, subscript: script },
        ],
        length: pos,
      };
    }
    return null;
  }

  // Unicode super/subscript run attached to previous char handled by caller
  // via lookbehind-free approach: match char + script chars here.
  if ((m = /^([a-zA-Z0-9])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱˣ]+)/.exec(rest))) {
    const exp = [...(m[2] ?? "")].map((c) => SUPERSCRIPT_CHARS[c] ?? c).join("");
    return {
      nodes: [{ kind: "sup", base: [text(m[1] ?? "", true)], exponent: [text(exp, true)] }],
      length: m[0].length,
    };
  }
  if ((m = /^([a-zA-Z])([₀₁₂₃₄₅₆₇₈₉₊₋ₐₑₒₓₙ]+)/.exec(rest))) {
    const sub = [...(m[2] ?? "")].map((c) => SUBSCRIPT_CHARS[c] ?? c).join("");
    return {
      nodes: [{ kind: "sub", base: [text(m[1] ?? "", true)], subscript: [text(sub, true)] }],
      length: m[0].length,
    };
  }

  // Flattened scripts from PDF text layers: the exponent/subscript
  // position is lost, leaving x4 (x⁴), cm2 (cm²), H2O (H₂O), CO2.
  // Lowercase variable/unit + single digit 2-9 raises; element
  // symbol + digit lowers. Guarded to math-ish boundaries so prose
  // identifiers (sala A1, vitamina B12) stay untouched.
  if (!/[A-Za-z0-9_]/.test(input[i - 1] ?? "")) {
    if ((m = /^([a-z]{1,2})([2-9])(?=$|[\s+\-=<>≤≥.,;:!?)\]/×÷])/.exec(rest))) {
      return {
        nodes: [
          { kind: "sup", base: [text(m[1] ?? "", true)], exponent: [text(m[2] ?? "", true)] },
        ],
        length: m[0].length,
      };
    }
    if (
      (m = /^([A-Z][a-z]?)([0-9]+)(?=[A-Z(]|$|[\s.,;:!?)])/.exec(rest)) &&
      /[A-Z]/.test(rest[m[0].length] ?? " ") &&
      // Only when another element follows (H2O, CO2, H2SO4): a lone
      // capital+digit is a label (B2, A4 paper), not chemistry.
      /^[A-Z][a-z]?[0-9]*($|[\s.,;:!?)])/.test(rest.slice(m[0].length))
    ) {
      return {
        nodes: [
          { kind: "sub", base: [text(m[1] ?? "", true)], subscript: [text(m[2] ?? "", true)] },
        ],
        length: m[0].length,
      };
    }
  }

  // Simple fraction a/b (numeric or single-letter vars), not dates/paths.
  if (
    (m =
      /^([0-9]{1,3}(?:[.,][0-9]+)?|[a-zA-Z])\/([0-9]{1,3}(?:[.,][0-9]+)?|[a-zA-Z])(?![\w/])/.exec(
        rest,
      ))
  ) {
    const before = input.slice(Math.max(0, i - 16), i);
    const after = rest.slice(m[0].length, m[0].length + 8);
    const dateLike =
      /\/\s*\d/.test(after) || /\b(dia|data|em)\s*$/i.test(before) || /[\w/]$/.test(before);
    const bothNumeric = /^[0-9]/.test(m[1] ?? "") && /^[0-9]/.test(m[2] ?? "");
    // A bare d/m that looks exactly like a day/month in prose with no
    // math context stays prose; with operators nearby it is a fraction.
    const mathContext =
      /[=+\-×÷<>≤≥(^]\s*$/.test(before) ||
      /^\s*[=+\-×÷<>≤≥)]/.test(after) ||
      (before.trim() === "" && after.trim().replace(/[.!?;:,)]$/, "") === "");
    if (!dateLike && (!bothNumeric || mathContext || Number(m[1]) > 31 || Number(m[2]) > 12)) {
      return {
        nodes: [
          {
            kind: "frac",
            numerator: [text(m[1] ?? "", true)],
            denominator: [text(m[2] ?? "", true)],
          },
        ],
        length: m[0].length,
      };
    }
    return null;
  }

  // Comparison / operator adaptations between math-ish tokens.
  if ((m = /^(<=|>=|!=|\+-)/.exec(rest))) {
    const before = input.slice(Math.max(0, i - 8), i);
    const after = rest.slice(m[0].length, m[0].length + 8);
    if (/[\w)\]]\s*$/.test(before) || /^\s*[\w(]/.test(after)) {
      const symbol = { "<=": "≤", ">=": "≥", "!=": "≠", "+-": "±" }[m[1] ?? ""] ?? m[0];
      return { nodes: [text(` ${symbol} `, true)], length: m[0].length };
    }
    return null;
  }
  // Multiplication: 2*3, 2 x 3 (spaced x between digits)
  if ((m = /^([0-9])\s*\*\s*([0-9])/.exec(rest))) {
    return { nodes: [text(`${m[1]} × ${m[2]}`, true)], length: m[0].length };
  }
  if ((m = /^([0-9])\s+x\s+([0-9])/.exec(rest))) {
    return { nodes: [text(`${m[1]} × ${m[2]}`, true)], length: m[0].length };
  }
  // 2pi / pi next to math
  if ((m = /^([0-9])\s*pi\b/.exec(rest))) {
    return { nodes: [text(`${m[1]}π`, true)], length: m[0].length };
  }
  if ((m = /^pi\b/.exec(rest))) {
    const before = input.slice(Math.max(0, i - 8), i);
    const after = rest.slice(2, 10);
    if (
      /[0-9=+\-×÷(/]\s*$/.test(before) ||
      /^\s*[0-9=+\-×÷)^]/.test(after) ||
      (before.trim() === "" && after.trim() === "")
    ) {
      return { nodes: [text("π", true)], length: 2 };
    }
    return null;
  }
  // Already-unicode math symbols get math styling (serif + fallback).
  if (/^[≤≥≠±×÷·∞°πθαβγΔλμσφΩ√∠⊥∈∉∪∩∅∀∃→←⇒⇔≈≡∝∑∫∂ℤℝℕℚ]/.test(rest) && rest[0] !== " ") {
    return { nodes: [text(rest[0] ?? "", true)], length: 1 };
  }
  return null;
}

/**
 * A whole alternative/segment that is two short math lines is a
 * fraction whose bar the PDF text layer dropped, leaving only the
 * newline: "√5\n5" (COTIL 2018), "2√5\n5", "1\n2". Both lines must
 * be math-only (digits, radicals, operators, single variables) —
 * prose paragraphs never become fractions.
 */
function parseNewlineFraction(input: string): MathNode[] | null {
  const lines = input
    .trim()
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length !== 2) return null;
  const mathLine = /^[-+0-9√πθa-zA-Z\s.,()[\]{}^_+\-×÷=<>≤≥/]+$/;
  const [numerator, denominator] = lines as [string, string];
  if (!mathLine.test(numerator) || !mathLine.test(denominator)) return null;
  // A word of 3+ letters means prose, not a numerator ("sen" aside).
  const proseWord = (line: string) =>
    line
      .split(/[^A-Za-zÀ-ÿ]+/)
      .some((word) => word.length >= 3 && !/^(sen|cos|tan|log|lim|max|min)$/i.test(word));
  if (proseWord(numerator) || proseWord(denominator)) return null;
  if (!/[0-9√]/.test(numerator) || !/[0-9√a-zA-Z]/.test(denominator)) return null;
  return [
    {
      kind: "frac",
      numerator: parsePlainSegment(numerator),
      denominator: parsePlainSegment(denominator),
    },
  ];
}

/** Parse prose + math adaptations into render nodes. */
function parseMathTextUncached(rawInput: string): MathNode[] {
  if (!rawInput) return [];
  // Indic-block digits / math alphanumerics from PDF text layers
  // (√ହ -> √5, 𝑥 -> x) become plain forms before parsing; already
  // saved questions render correctly without reimport.
  const input = normalizeMathGlyphs(rawInput);
  const newlineFraction = parseNewlineFraction(input);
  if (newlineFraction) return newlineFraction;
  const nodes: MathNode[] = [];
  let last = 0;
  for (const match of input.matchAll(EXPLICIT_MATH)) {
    const start = match.index ?? 0;
    nodes.push(...parsePlainSegment(input.slice(last, start)));
    const content = match[1] ?? match[2] ?? match[3] ?? match[4] ?? "";
    nodes.push(...parseLatexMath(content));
    last = start + match[0].length;
  }
  nodes.push(...parsePlainSegment(input.slice(last)));
  return mergeText(nodes);
}

function parsePlainSegment(input: string): MathNode[] {
  const nodes: MathNode[] = [];
  let buffer = "";
  let i = 0;
  const flush = () => {
    if (buffer) nodes.push(text(buffer));
    buffer = "";
  };
  while (i < input.length) {
    // Never touch URLs.
    if (/^https?:\/\//.test(input.slice(i))) {
      const url = /^https?:\/\/[^\s]+/.exec(input.slice(i))?.[0] ?? "";
      buffer += url;
      i += url.length;
      continue;
    }
    const match =
      !possiblePlainMathStart(input, i) || isUrlContext(input, i) ? null : matchPlain(input, i);
    if (match && match.length > 0) {
      flush();
      nodes.push(...match.nodes);
      i += match.length;
    } else {
      buffer += input[i];
      i++;
    }
  }
  flush();
  return mergeText(nodes);
}

// Perf: stems repeat across bank/session/results and every list
// re-render re-parsed them 2-3x. Small LRU keyed by text; nodes are
// treated as immutable by renderers.
const PARSE_CACHE_LIMIT = 256;
const PARSE_CACHE_MAX_CHARS = 262_144;
let parseCacheChars = 0;
const parseCache = new Map<string, MathNode[]>();

export function parseMathText(input: string): MathNode[] {
  if (!input) return [];
  const hit = parseCache.get(input);
  if (hit) {
    parseCache.delete(input);
    parseCache.set(input, hit);
    return hit;
  }
  const nodes = parseMathTextUncached(input);
  // Byte-bounded LRU: 256 long base texts retained as keys+nodes
  // is exactly the memory pressure this cache must not add.
  if (input.length <= PARSE_CACHE_MAX_CHARS) {
    parseCache.set(input, nodes);
    parseCacheChars += input.length;
    while (parseCache.size > PARSE_CACHE_LIMIT || parseCacheChars > PARSE_CACHE_MAX_CHARS) {
      const oldest = parseCache.keys().next().value;
      if (oldest === undefined) break;
      parseCacheChars -= oldest.length;
      parseCache.delete(oldest);
    }
  }
  return nodes;
}

/** Node-derived hasMath: no second parse when nodes already exist. */
export function nodesHaveMath(nodes: readonly MathNode[]): boolean {
  return nodes.some((node) => node.kind !== "text" || Boolean(node.math));
}

/** True when the text contains renderable math beyond plain prose. */
export function hasMath(input: string): boolean {
  return nodesHaveMath(parseMathText(input));
}

/* Spoken form ------------------------------------------------------- */

const SPOKEN_SYMBOLS: Record<string, { pt: string; en: string }> = {
  π: { pt: "pi", en: "pi" },
  θ: { pt: "teta", en: "theta" },
  α: { pt: "alfa", en: "alpha" },
  β: { pt: "beta", en: "beta" },
  γ: { pt: "gama", en: "gamma" },
  Δ: { pt: "delta", en: "delta" },
  λ: { pt: "lambda", en: "lambda" },
  μ: { pt: "mi", en: "mu" },
  σ: { pt: "sigma", en: "sigma" },
  φ: { pt: "fi", en: "phi" },
  Ω: { pt: "ômega", en: "omega" },
  "≤": { pt: "menor ou igual a", en: "less than or equal to" },
  "≥": { pt: "maior ou igual a", en: "greater than or equal to" },
  "≠": { pt: "diferente de", en: "not equal to" },
  "±": { pt: "mais ou menos", en: "plus or minus" },
  "×": { pt: "vezes", en: "times" },
  "÷": { pt: "dividido por", en: "divided by" },
  "·": { pt: "vezes", en: "times" },
  "∞": { pt: "infinito", en: "infinity" },
  "°": { pt: "graus", en: "degrees" },
  "≈": { pt: "aproximadamente", en: "approximately" },
  "→": { pt: "tende a", en: "approaches" },
  "∈": { pt: "pertence a", en: "belongs to" },
  "∪": { pt: "união", en: "union" },
  "∩": { pt: "interseção", en: "intersection" },
  "∅": { pt: "conjunto vazio", en: "empty set" },
  "−": { pt: "menos", en: "minus" },
  "=": { pt: "igual a", en: "equals" },
  "+": { pt: "mais", en: "plus" },
  "<": { pt: "menor que", en: "less than" },
  ">": { pt: "maior que", en: "greater than" },
};

function spokenNodes(nodes: MathNode[], lang: "pt" | "en"): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case "text": {
          if (!node.math) return node.text;
          return [...node.text]
            .map((ch) => {
              const spoken = SPOKEN_SYMBOLS[ch];
              return spoken ? ` ${spoken[lang]} ` : ch;
            })
            .join("");
        }
        case "frac": {
          const num = spokenNodes(node.numerator, lang).trim();
          const den = spokenNodes(node.denominator, lang).trim();
          if (lang === "pt") {
            if (num === "1" && den === "2") return " um meio ";
            if (num === "1" && den === "3") return " um terço ";
            if (num === "1" && den === "4") return " um quarto ";
            return ` ${num} sobre ${den} `;
          }
          if (num === "1" && den === "2") return " one half ";
          return ` ${num} over ${den} `;
        }
        case "sup": {
          const base = spokenNodes(node.base, lang).trim();
          const exp = spokenNodes(node.exponent, lang).trim();
          if (lang === "pt") {
            if (exp === "2") return ` ${base} ao quadrado `;
            if (exp === "3") return ` ${base} ao cubo `;
            return ` ${base} elevado a ${exp} `;
          }
          if (exp === "2") return ` ${base} squared `;
          if (exp === "3") return ` ${base} cubed `;
          return ` ${base} to the power of ${exp} `;
        }
        case "sub":
          return ` ${spokenNodes(node.base, lang).trim()} ${lang === "pt" ? "índice" : "subscript"} ${spokenNodes(node.subscript, lang).trim()} `;
        case "sqrt": {
          const content = spokenNodes(node.content, lang).trim();
          if (node.index) {
            const idx = spokenNodes(node.index, lang).trim();
            return lang === "pt"
              ? ` raiz de índice ${idx} de ${content} `
              : ` ${idx}-th root of ${content} `;
          }
          return lang === "pt" ? ` raiz quadrada de ${content} ` : ` square root of ${content} `;
        }
        case "group":
          return ` ${spokenNodes(node.children, lang)} `;
      }
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Spoken label from already-parsed nodes (no re-parse). */
export function spokenMathNodes(nodes: readonly MathNode[], locale: string): string {
  const lang = locale.startsWith("en") ? "en" : "pt";
  return spokenNodes([...nodes], lang);
}

/** Spoken-form accessibility label for a math-bearing string. */
export function spokenMathText(input: string, locale: string): string {
  return spokenMathNodes(parseMathText(input), locale);
}
