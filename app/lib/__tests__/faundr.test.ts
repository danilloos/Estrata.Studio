import { describe, it, expect } from "vitest";
import { faundrDsn, faundrLigado } from "../faundr";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const DSN = "https://chave-falsa@erros.exemplo.test/1";

// T-253 (revisão): o envio de erros ao Faundr fica desligado até a auditoria
// LGPD registrar o Faundr como operador; liga só em produção com FAUNDR_ERRORS=1
// e com o DSN em FAUNDR_DSN (nenhum DSN no código; sem a variável, desligado).
describe("faundrDsn", () => {
  it("lê FAUNDR_DSN do ambiente, sem espaços", () => {
    expect(faundrDsn(env({ FAUNDR_DSN: `  ${DSN} ` }))).toBe(DSN);
  });
  it("sem a variável (ou vazia): null", () => {
    expect(faundrDsn(env({}))).toBeNull();
    expect(faundrDsn(env({ FAUNDR_DSN: "   " }))).toBeNull();
  });
});

describe("faundrLigado", () => {
  it("sem FAUNDR_ERRORS: desligado", () => {
    expect(faundrLigado(env({ FAUNDR_DSN: DSN }), true)).toBe(false);
  });
  it("produção com FAUNDR_ERRORS=1 e FAUNDR_DSN: ligado", () => {
    expect(faundrLigado(env({ FAUNDR_ERRORS: "1", FAUNDR_DSN: DSN }), true)).toBe(true);
  });
  it("produção com FAUNDR_ERRORS=1 mas sem FAUNDR_DSN: desligado", () => {
    expect(faundrLigado(env({ FAUNDR_ERRORS: "1" }), true)).toBe(false);
  });
  it("fora de produção: desligado mesmo com a variável", () => {
    expect(faundrLigado(env({ FAUNDR_ERRORS: "1", FAUNDR_DSN: DSN }), false)).toBe(false);
  });
});
