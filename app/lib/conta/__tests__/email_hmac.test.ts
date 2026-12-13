import { describe, it, expect, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { emailHmac, hmacIgual } from "../email_hmac";

/** SPECS-Pavicycle.studio.md §Conta-Cancelamento §3 — HMAC-SHA256 do e-mail normalizado. */
describe("emailHmac", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("é HMAC-SHA256 hex do e-mail com trim + minúsculas", () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "pepper-teste");
    const esperado = createHmac("sha256", "pepper-teste").update("ana@x.com").digest("hex");

    expect(emailHmac("ana@x.com")).toBe(esperado);
    expect(emailHmac("  Ana@X.COM ")).toBe(esperado);
  });

  it("é determinístico e depende do pepper", () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "p1");
    const h1 = emailHmac("ana@x.com");
    expect(emailHmac("ana@x.com")).toBe(h1);
    vi.stubEnv("CONTA_EMAIL_PEPPER", "p2");
    expect(emailHmac("ana@x.com")).not.toBe(h1);
  });

  it("sem pepper devolve null (falha fechada)", () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "");
    expect(emailHmac("ana@x.com")).toBeNull();
  });
});

describe("hmacIgual", () => {
  it("aceita só HMACs idênticos", () => {
    const a = "ab".repeat(32);
    expect(hmacIgual(a, a)).toBe(true);
    expect(hmacIgual(a, "ab".repeat(31) + "ac")).toBe(false);
  });

  it("tamanhos diferentes não estouram: devolve false", () => {
    expect(hmacIgual("ab".repeat(32), "ab")).toBe(false);
    expect(hmacIgual("ab".repeat(32), "")).toBe(false);
  });
});
