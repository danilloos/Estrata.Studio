import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { Sha256, sha256Hex } from "../sha256";

const referencia = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** Bytes de teste determinísticos (gerador congruencial), sem depender de Math.random. */
function bytes(n: number, semente = 12345): Uint8Array {
  const r = new Uint8Array(n);
  let x = semente;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    r[i] = x >>> 24;
  }
  return r;
}

describe("sha256 puro: paridade com node:crypto", () => {
  it.each([0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000])("%i bytes de uma vez", (n) => {
    const b = bytes(n, n + 1);
    expect(sha256Hex(b)).toBe(referencia(b));
  });

  it("vetores conhecidos (vazio e 'abc')", () => {
    expect(sha256Hex(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("vários MB em pedaços de tamanhos irregulares", () => {
    const b = bytes(5 * 1024 * 1024 + 37);
    const h = new Sha256();
    const tamanhos = [1, 7, 63, 64, 65, 1000, 4096, 100_003, 262_144, 999_983];
    let pos = 0;
    for (let i = 0; pos < b.length; i++) {
      const t = tamanhos[i % tamanhos.length];
      h.update(b.subarray(pos, pos + t));
      pos += t;
    }
    expect(h.digestHex()).toBe(referencia(b));
  });

  it("pedaços vazios no meio não mudam o resultado", () => {
    const b = bytes(200);
    const h = new Sha256();
    h.update(b.subarray(0, 50)).update(new Uint8Array()).update(b.subarray(50));
    expect(h.digestHex()).toBe(referencia(b));
  });

  it("digest e update depois do digest são recusados", () => {
    const h = new Sha256();
    h.digest();
    expect(() => h.digest()).toThrow();
    expect(() => h.update(new Uint8Array(1))).toThrow();
  });
});
