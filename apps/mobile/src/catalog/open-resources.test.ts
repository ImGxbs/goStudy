import { describe, expect, it } from "vitest";

import { CATALOG_SUBJECTS } from "./catalog-data";
import {
  OPEN_RESOURCES,
  openResourcesForModule,
  openResourcesForProfileModule,
  isPhetSimHtml,
  phetSimFileUrl,
  profileModuleCatalogId,
} from "./open-resources";

describe("open resources", () => {
  it("only references real catalog modules, with license and attribution", () => {
    const moduleIds = new Set(
      CATALOG_SUBJECTS.flatMap((subject) => subject.modules.map((mod) => mod.id)),
    );
    expect(OPEN_RESOURCES.length).toBeGreaterThanOrEqual(30);
    for (const resource of OPEN_RESOURCES) {
      expect(resource.moduleIds.length).toBeGreaterThan(0);
      for (const moduleId of resource.moduleIds) expect(moduleIds.has(moduleId)).toBe(true);
      expect(resource.license.length).toBeGreaterThan(0);
      expect(resource.attribution.length).toBeGreaterThan(0);
      expect(resource.sourceUrl.startsWith("https://")).toBe(true);
      if (resource.kind === "simulation") {
        expect(resource.source).toBe("phet");
        expect(resource.phetSimId).toBeTruthy();
        expect(resource.license).toBe("CC BY-NC 4.0");
      }
    }
    const ids = OPEN_RESOURCES.map((resource) => resource.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("resolves profile modules to resources in both locales", () => {
    expect(profileModuleCatalogId("Matemática", "Funções")).toBe("mat-funcoes");
    expect(profileModuleCatalogId("Physics", "Kinematics")).toBe("fis-cinematica");
    const funcoes = openResourcesForProfileModule("Matemática", "Funções");
    expect(funcoes.some((resource) => resource.phetSimId === "graphing-lines")).toBe(true);
    expect(funcoes.some((resource) => resource.source === "openstax")).toBe(true);
    expect(openResourcesForModule("fis-eletricidade").length).toBeGreaterThanOrEqual(2);
    expect(openResourcesForProfileModule("Matemática", "Módulo inventado")).toEqual([]);
  });

  it("builds localized single-file PhET URLs and validates downloads", () => {
    expect(phetSimFileUrl("graphing-lines", "pt-BR")).toBe(
      "https://phet.colorado.edu/sims/html/graphing-lines/latest/graphing-lines_pt_BR.html",
    );
    expect(phetSimFileUrl("graphing-lines", "en-US")).toContain("_en.html");
    expect(isPhetSimHtml("<!DOCTYPE html><title>PhET</title>")).toBe(true);
    expect(isPhetSimHtml("<html>404 Not Found</html>")).toBe(false);
  });
});
