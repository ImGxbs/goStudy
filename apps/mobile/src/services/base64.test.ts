import { describe, expect, it } from "vitest";

import { decodeBase64 } from "./base64";

describe("decodeBase64 (legacy file-read fallback)", () => {
  it("decodes binary data including padding and newlines", () => {
    const original = new Uint8Array([0, 1, 2, 250, 251, 252, 80, 75, 3, 4]);
    const encoded = Buffer.from(original).toString("base64");
    const withNewlines = `${encoded.slice(0, 4)}\n${encoded.slice(4)}`;
    expect(decodeBase64(withNewlines)).toEqual(original);
  });

  it("decodes empty input to empty bytes", () => {
    expect(decodeBase64("")).toEqual(new Uint8Array(0));
  });
});
