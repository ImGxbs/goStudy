import { describe, expect, it } from "vitest";

import { bancasForTrack } from "@study-platform/discovery";

import { CATALOG_TRACKS } from "./catalog-data";
import {
  bancaPriority,
  goalPresetForTrack,
  institutionForTrack,
  isVestibulinhoTrack,
  VESTIBULINHO_INSTITUTIONS,
  VESTIBULINHO_POOL_BANCAS,
} from "./vestibulinho-logic";

/**
 * Slice 8 — vestibulinhos as first-class goals: every institution
 * track has a registry entry with a real format (distribution sums
 * to the question count, subjects belong to the track), honest
 * bank coverage, and a goal preset that never invents a cutoff.
 */
describe("vestibulinho institutions", () => {
  it("registers exactly the grouped vestibulinho tracks", () => {
    const grouped = CATALOG_TRACKS.filter((track) => track.group === "vestibulinhos").map(
      (track) => track.id,
    );
    expect(grouped.sort()).toEqual(
      VESTIBULINHO_INSTITUTIONS.map((institution) => institution.trackId).sort(),
    );
    expect(grouped).toContain("vestibulinho-etec");
    expect(grouped).toContain("vestibulinho-cotuca");
    expect(grouped).toContain("vestibulinho-cotil");
    expect(grouped).toContain("vestibulinho-ifs");
    expect(grouped).toContain("vestibulinho-pedro-ii");
    expect(grouped).toContain("vestibulinho-militar");
    expect(grouped).toContain("vestibulinho-faetec");
    expect(grouped).toContain("vestibulinho-epcar");
    // EsPCEx is post-ensino-médio: never a vestibulinho.
    expect(grouped.join(" ")).not.toContain("espcex");
    for (const trackId of grouped) expect(isVestibulinhoTrack(trackId)).toBe(true);
    expect(isVestibulinhoTrack("enem")).toBe(false);
    expect(isVestibulinhoTrack(null)).toBe(false);
  });

  it("format distributions sum to the question count and stay inside the track", () => {
    for (const institution of VESTIBULINHO_INSTITUTIONS) {
      const track = CATALOG_TRACKS.find((entry) => entry.id === institution.trackId)!;
      const total = Object.values(institution.format.distribution).reduce(
        (sum, count) => sum + count,
        0,
      );
      expect(total, institution.trackId).toBe(institution.format.questions);
      for (const subjectId of Object.keys(institution.format.distribution)) {
        expect(track.subjectIds, `${institution.trackId}/${subjectId}`).toContain(subjectId);
      }
      // Essay subjects never enter the objective distribution.
      expect(Object.keys(institution.format.distribution)).not.toContain("redacao-ef");
      expect(institution.format.minutes).toBeGreaterThan(0);
      expect(institution.sourceUrl).toMatch(/^https:\/\//);
      expect(institution.evidenceEdition.length).toBeGreaterThan(0);
    }
  });

  it("ETEC is the 50-question 4h format with an estimated split and no essay", () => {
    const etec = institutionForTrack("vestibulinho-etec")!;
    expect(etec.format.questions).toBe(50);
    expect(etec.format.minutes).toBe(240);
    expect(etec.format.essay).toBe("none");
    expect(etec.format.distributionEstimated).toBe(true);
    expect(etec.ownBanca).toBe("etec");
  });

  it("coverage is honest: own bank first, similar pool labeled, no ENEM/vestibular bancas", () => {
    for (const institution of VESTIBULINHO_INSTITUTIONS) {
      expect(institution.poolBancas).toEqual(bancasForTrack(institution.trackId));
      for (const banca of institution.poolBancas) {
        expect(banca).not.toMatch(/enem|fuvest|unicamp|unesp|uerj|espcex|ita|ime/);
      }
      if (institution.ownBanca) {
        expect(institution.poolBancas[0]).toBe(institution.ownBanca);
        expect(institution.ownApproxGated).toBeGreaterThan(0);
      } else {
        // FAETEC / Colégio Militar / IFSP: similar pool only.
        expect(institution.poolBancas).toEqual([...VESTIBULINHO_POOL_BANCAS]);
        expect(institution.ownApproxGated).toBeNull();
      }
    }
    expect(institutionForTrack("vestibulinho-faetec")!.ownBanca).toBeNull();
    expect(institutionForTrack("vestibulinho-militar")!.ownBanca).toBeNull();
    expect(institutionForTrack("vestibulinho-ifs")!.ownBanca).toBeNull();
    expect(institutionForTrack("vestibulinho-epcar")!.ownBanca).toBe("epcar");
    expect(institutionForTrack("vestibulinho-pedro-ii")!.ownBanca).toBe("cp2");
  });

  it("bancaPriority ranks own, similar and other by saved display name", () => {
    const etec = institutionForTrack("vestibulinho-etec")!;
    expect(bancaPriority(etec, "ETEC")).toBe(0);
    expect(bancaPriority(etec, "COTUCA")).toBe(1);
    expect(bancaPriority(etec, "Colégio Pedro II")).toBe(1);
    expect(bancaPriority(etec, "ENEM")).toBe(2);
    expect(bancaPriority(etec, null)).toBe(2);
    const faetec = institutionForTrack("vestibulinho-faetec")!;
    expect(bancaPriority(faetec, "ETEC")).toBe(1);
    // Slice 3: extracted own cadernos rank first for FAETEC/IFs,
    // and as similar pool for other institutions.
    expect(bancaPriority(faetec, "FAETEC")).toBe(0);
    expect(bancaPriority(etec, "FAETEC")).toBe(1);
    expect(bancaPriority(etec, "IFSP")).toBe(1);
    const ifs = institutionForTrack("vestibulinho-ifs")!;
    expect(bancaPriority(ifs, "IFSP")).toBe(0);
    expect(bancaPriority(ifs, "IFSC")).toBe(0);
    // Verified alternative counts: COTUCA 4, IFSP 2027/1 5.
    expect(institutionForTrack("vestibulinho-cotuca")!.format.alternatives).toBe(4);
    expect(ifs.format.alternatives).toBe(5);
    const epcar = institutionForTrack("vestibulinho-epcar")!;
    expect(bancaPriority(epcar, "EPCAR")).toBe(0);
    expect(bancaPriority(epcar, "ETEC")).toBe(1);
    // 2026-12-23: CEFET-MG/IFs are similar pool; long dataset names
    // saved before the short-name fix still classify correctly.
    expect(bancaPriority(etec, "CEFET-MG")).toBe(1);
    expect(bancaPriority(etec, "IFFar")).toBe(1);
    expect(bancaPriority(etec, "Vestibulinho ETEC (Centro Paula Souza)")).toBe(0);
    expect(bancaPriority(faetec, "CEFET-MG — Ensino Técnico Integrado")).toBe(1);
    expect(VESTIBULINHO_POOL_BANCAS).toContain("cefetmg");
  });

  it("goal preset fills format max score and never invents a cutoff", () => {
    const preset = goalPresetForTrack("vestibulinho-etec")!;
    expect(preset.maxScore).toBe(50);
    expect(preset.targetName).toContain("ETEC");
    expect(preset).not.toHaveProperty("cutoff");
    expect(goalPresetForTrack("enem")).toBeNull();
    expect(goalPresetForTrack(null)).toBeNull();
  });
});
