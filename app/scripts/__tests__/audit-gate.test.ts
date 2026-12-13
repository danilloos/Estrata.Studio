// T-224 F1 — gate do `npm audit` no CI: alto/crítico só passa com exceção datada.
import { describe, expect, it } from "vitest";
import { avaliarAudit, type AuditJson, type Excecao } from "../audit-gate";

const GHSA_A = "GHSA-aaaa-aaaa-aaaa";
const GHSA_B = "GHSA-bbbb-bbbb-bbbb";

function audit(...advisories: Array<[string, string, string]>): AuditJson {
  const vulnerabilities: AuditJson["vulnerabilities"] = {};
  for (const [pacote, severity, ghsa] of advisories) {
    vulnerabilities[pacote] = {
      name: pacote,
      severity,
      via: [{ source: 1, name: pacote, severity, url: `https://github.com/advisories/${ghsa}` }],
    };
  }
  return { vulnerabilities };
}

const HOJE = new Date("2026-11-23T00:00:00Z");
const exc = (ghsa: string, ate: string): Excecao => ({ pacote: "x", ghsa, ate, motivo: "teste" });

describe("avaliarAudit", () => {
  it("reprova alto sem exceção", () => {
    const r = avaliarAudit(audit(["zod", "high", GHSA_A]), [], HOJE);
    expect(r.ok).toBe(false);
    expect(r.bloqueios).toEqual([expect.stringContaining(GHSA_A)]);
  });

  it("reprova crítico sem exceção", () => {
    expect(avaliarAudit(audit(["x", "critical", GHSA_A]), [], HOJE).ok).toBe(false);
  });

  it("ignora moderado e baixo", () => {
    const r = avaliarAudit(audit(["a", "moderate", GHSA_A], ["b", "low", GHSA_B]), [], HOJE);
    expect(r.ok).toBe(true);
  });

  it("aceita alto com exceção dentro do prazo", () => {
    const r = avaliarAudit(audit(["zod", "high", GHSA_A]), [exc(GHSA_A, "2027-01-31")], HOJE);
    expect(r.ok).toBe(true);
    expect(r.excecoesUsadas).toEqual([GHSA_A]);
  });

  it("reprova alto com exceção vencida", () => {
    const r = avaliarAudit(audit(["zod", "high", GHSA_A]), [exc(GHSA_A, "2026-11-22")], HOJE);
    expect(r.ok).toBe(false);
    expect(r.bloqueios[0]).toContain("vencida");
  });

  it("exceção de outro advisory não cobre este", () => {
    const r = avaliarAudit(audit(["zod", "high", GHSA_A]), [exc(GHSA_B, "2027-01-31")], HOJE);
    expect(r.ok).toBe(false);
  });

  it("dependência transitiva (via string) não gera bloqueio própria", () => {
    const a: AuditJson = {
      vulnerabilities: {
        next: { name: "next", severity: "high", via: ["postcss"] },
        ...audit(["postcss", "high", GHSA_A]).vulnerabilities,
      },
    };
    const r = avaliarAudit(a, [exc(GHSA_A, "2027-01-31")], HOJE);
    expect(r.ok).toBe(true);
  });

  it("exceção sem uso vira aviso (limpeza)", () => {
    const r = avaliarAudit(audit(), [exc(GHSA_A, "2027-01-31")], HOJE);
    expect(r.ok).toBe(true);
    expect(r.excecoesSemUso).toEqual([GHSA_A]);
  });
});
