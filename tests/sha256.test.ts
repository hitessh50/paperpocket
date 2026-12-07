import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Bytes } from "@/lib/sha256";

describe("sha256 fallback", () => {
  it("matches node's SHA-256", () => {
    for (const n of [0, 1, 55, 56, 64, 1000, 100_003]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255);
      expect(sha256Bytes(data)).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
});
