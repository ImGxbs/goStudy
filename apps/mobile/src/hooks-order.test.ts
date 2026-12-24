/**
 * Regression guard (Gabriel, 2026-12-22): ExpandedFlashcard crashed
 * with "Rendered more hooks than during the previous render"
 * because useRef hooks sat after `if (!visible || !card) return
 * null`. The same pattern hid in four other components. No
 * eslint-plugin-react-hooks in this repo, so this scan fails the
 * suite if a top-level hook ever lands after a conditional early
 * return inside the same component again.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !entry.includes(".test.") ? [path] : [];
  });
}

const FUNCTION_START = /^(export )?(default )?(async )?function \w+|^export const \w+ =/;
const EARLY_RETURN = /^ {2}if \(.*\) return/;
const TOP_LEVEL_HOOK = /^ {2}(const|let) [^=]*= use[A-Z]|^ {2}use[A-Z]\w*\(/;

describe("rules of hooks", () => {
  it("no top-level hook after a conditional early return", () => {
    const violations: string[] = [];
    for (const root of ["app", "src"]) {
      for (const file of sourceFiles(join(process.cwd(), root))) {
        let earlyReturnLine: number | null = null;
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, index) => {
            if (FUNCTION_START.test(line)) earlyReturnLine = null;
            else if (EARLY_RETURN.test(line)) earlyReturnLine = index + 1;
            else if (earlyReturnLine !== null && TOP_LEVEL_HOOK.test(line)) {
              violations.push(`${file}:${index + 1} after early return at ${earlyReturnLine}`);
            }
          });
      }
    }
    expect(violations).toEqual([]);
  });
});
