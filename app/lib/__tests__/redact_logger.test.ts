import { describe, it, expect } from "vitest";
import pino from "pino";
import { REDACT_PATHS } from "@/lib/redact";

// T-224 F4 (C-21): o pino só censura o path exato — `"senha"` é só a raiz e
// `"*.email"` só um nível abaixo. Cada chave sensível precisa valer nos dois.
function logar(obj: Record<string, unknown>): string {
  let saida = "";
  const log = pino(
    { redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } },
    { write: (s: string) => (saida += s) }
  );
  log.warn(obj, "teste");
  return saida;
}

const SEGREDO = "valor-secreto-123";
const CHAVES = ["email", "token", "senha", "password", "cookie", "authorization", "cpf", "access_token"];

describe("T-224 F4 redação do logger", () => {
  it.each(CHAVES)("censura %s na raiz", (k) => {
    expect(logar({ [k]: SEGREDO })).not.toContain(SEGREDO);
  });

  it.each(CHAVES)("censura %s um nível abaixo", (k) => {
    expect(logar({ ctx: { [k]: SEGREDO } })).not.toContain(SEGREDO);
  });

  it("mantém o resto do log", () => {
    expect(logar({ obraId: "o1", email: SEGREDO })).toContain('"obraId":"o1"');
  });
});
