import { describe, expect, it } from "vitest";
import { computeChecksum, setProductChecksum } from "../src/checksum";

describe("checksum", () => {
  it("computes unpadded base64 sha256", () => {
    expect(computeChecksum(Buffer.from("hello"))).toBe("LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ");
  });

  const product = `{\n\t"checksums": {\n\t\t"vs/a.js": "OLD",\n\t\t"vs/b.js": "KEEP"\n\t}\n}\n`;

  it("replaces one entry and preserves formatting", () => {
    expect(setProductChecksum(product, "vs/a.js", "NEW")).toBe(product.replace("OLD", "NEW"));
  });

  it("throws when the key is missing", () => {
    expect(() => setProductChecksum(product, "vs/c.js", "NEW")).toThrow(/found 0/);
  });
});
