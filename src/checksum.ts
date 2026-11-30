import { createHash } from "node:crypto";

/** Base64 SHA-256 with trailing "=" padding removed (product.json format). */
export function computeChecksum(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("base64").replace(/=+$/, "");
}

/**
 * Replaces the checksum for `key` inside product.json text without
 * re-serializing the file. Requires exactly one entry for the key.
 */
export function setProductChecksum(productJson: string, key: string, hash: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const re = new RegExp(`("${escaped}"\\s*:\\s*")([^"]*)(")`, "g");
  const matches = productJson.match(re)?.length ?? 0;
  if (matches !== 1) {
    throw new Error(`product.json: expected 1 checksum entry for ${key}, found ${matches}`);
  }
  return productJson.replace(re, (_m, a: string, _old: string, c: string) => `${a}${hash}${c}`);
}
