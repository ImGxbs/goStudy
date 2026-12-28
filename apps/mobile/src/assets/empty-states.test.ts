import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { EMPTY_STATE_ART_META, emptyStateArtMeta } from "./empty-states-logic";

/**
 * Piloto C B frente 2 empty-state illustrations: registry shape,
 * bundled-asset budgets (weak phone: small WebP only), and the
 * assets.json provenance record validated against
 * tools/assets.schema.json's contract (required fields,
 * patterns, hash/bytes of the real files), mirroring
 * diagrams.test.ts. No ajv dependency.
 */

const mobileRoot = join(__dirname, "..", "..");
const repoRoot = join(mobileRoot, "..", "..");

interface AssetRecord {
  id: string;
  arquivo: string;
  tipo: string;
  alt_text: string;
  licenca: string;
  sha256: string;
  bytes: number;
  conferido_em: string;
  [key: string]: unknown;
}

describe("empty-state art registry", () => {
  it("has exactly the 5 pilot states, each 800x600 with alt in both locales", () => {
    expect(EMPTY_STATE_ART_META.map((meta) => meta.id)).toEqual([
      "flashcards-em-dia",
      "primeira-prova-anterior",
      "sem-evidencia-ponto-fraco",
      "semana-comecando",
      "offline-em-dia",
    ]);
    for (const meta of EMPTY_STATE_ART_META) {
      expect(meta.width).toBe(800);
      expect(meta.height).toBe(600);
      expect(meta.file).toBe(`${meta.id}.webp`);
      expect(meta.altText["pt-BR"].length).toBeGreaterThan(50);
      expect(meta.altText["en-US"].length).toBeGreaterThan(50);
      expect(meta.license).toContain("não é figura oficial");
      expect(emptyStateArtMeta(meta.id)).toBe(meta);
    }
  });
});

describe("bundled empty-state art + assets.json record", () => {
  const record = JSON.parse(
    readFileSync(join(mobileRoot, "assets/empty-states/assets.json"), "utf8"),
  ) as { versao: number; assets: AssetRecord[] };
  const schema = JSON.parse(readFileSync(join(repoRoot, "tools/assets.schema.json"), "utf8")) as {
    $defs: { asset: { required: string[]; properties: Record<string, unknown> } };
  };

  it("record has versao 1 and one entry per registry illustration", () => {
    expect(record.versao).toBe(1);
    expect(record.assets.map((a) => a.arquivo).sort()).toEqual(
      EMPTY_STATE_ART_META.map((m) => m.file).sort(),
    );
  });

  it("every entry satisfies the schema contract fields/patterns", () => {
    const required = schema.$defs.asset.required;
    const allowed = new Set(Object.keys(schema.$defs.asset.properties));
    for (const asset of record.assets) {
      for (const field of required) {
        expect(asset[field], `${asset.id}.${field}`).toBeDefined();
      }
      for (const key of Object.keys(asset)) {
        expect(allowed.has(key), `${asset.id}.${key} not in schema`).toBe(true);
      }
      expect(asset.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(asset.tipo).toBe("imagem");
      expect(asset.alt_text.length).toBeGreaterThanOrEqual(10);
      expect(asset.conferido_em).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(asset.licenca).toContain("não é figura oficial");
    }
  });

  it("hash/bytes match the real bundled files, within budget", () => {
    let total = 0;
    for (const asset of record.assets) {
      const bytes = readFileSync(join(mobileRoot, "assets/empty-states", asset.arquivo));
      expect(bytes.length, asset.arquivo).toBe(asset.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
      // docs/ASSET-PIPELINE.md budget: figure/diagram WebP ≤120 KB;
      // these decorative states stay far below it (5-12 KB).
      expect(bytes.length, asset.arquivo).toBeLessThanOrEqual(120_000);
      total += bytes.length;
      // WebP magic: RIFF....WEBP
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
    expect(total).toBeLessThanOrEqual(60_000);
  });

  it("alt text in the record matches the registry pt-BR alt", () => {
    for (const meta of EMPTY_STATE_ART_META) {
      const asset = record.assets.find((a) => a.arquivo === meta.file)!;
      expect(asset.alt_text).toBe(meta.altText["pt-BR"]);
    }
  });

  it("SVG sources exist in the repo (not bundled) with no text in the art", () => {
    for (const meta of EMPTY_STATE_ART_META) {
      const svg = readFileSync(
        join(repoRoot, "assets/empty-states-src", meta.file.replace(".webp", ".svg")),
        "utf8",
      );
      expect(svg).toContain("<svg");
      expect(svg).not.toContain("<text");
    }
  });
});
