import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  chamadas: [] as { texto: string; values: unknown[] }[],
  linhas: [] as unknown[],
  erro: null as Error | null,
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: m.warn, error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    m.chamadas.push({ texto: strings.join("?"), values });
    if (m.erro) throw m.erro;
    return m.linhas;
  },
}));

import { esperaLoginRestanteS, fraseDeEspera, registrarFalhaDeSenha, zerarEsperaLogin } from "../espera-login";

beforeEach(() => {
  m.chamadas.length = 0;
  m.linhas = [];
  m.erro = null;
  m.warn.mockClear();
});

describe("espera por e-mail — chamadas ao banco", () => {
  it("restante: chama espera_login_restante com o e-mail em minúsculas e sem espaços e devolve os segundos", async () => {
    m.linhas = [{ s: 42 }];
    expect(await esperaLoginRestanteS("  Ana@Exemplo.com.br ")).toBe(42);
    expect(m.chamadas).toHaveLength(1);
    expect(m.chamadas[0].texto).toContain("espera_login_restante");
    expect(m.chamadas[0].values).toEqual(["ana@exemplo.com.br"]);
  });

  it("falha de senha: chama espera_login_falha e devolve a nova espera", async () => {
    m.linhas = [{ s: 15 }];
    expect(await registrarFalhaDeSenha("ana@exemplo.com.br")).toBe(15);
    expect(m.chamadas[0].texto).toContain("espera_login_falha");
  });

  it("zerar: chama espera_login_zerar", async () => {
    await zerarEsperaLogin("Ana@exemplo.com.br");
    expect(m.chamadas[0].texto).toContain("espera_login_zerar");
    expect(m.chamadas[0].values).toEqual(["ana@exemplo.com.br"]);
  });

  it("banco fora do ar: restante e falha devolvem 0, zerar não lança, e o aviso vai ao log sem o e-mail", async () => {
    m.erro = new Error("banco fora");
    expect(await esperaLoginRestanteS("ana@exemplo.com.br")).toBe(0);
    expect(await registrarFalhaDeSenha("ana@exemplo.com.br")).toBe(0);
    await expect(zerarEsperaLogin("ana@exemplo.com.br")).resolves.toBeUndefined();
    expect(m.warn).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(m.warn.mock.calls)).not.toContain("ana@exemplo.com.br");
  });

  it("resposta sem linha ou com valor estranho vira 0", async () => {
    m.linhas = [];
    expect(await esperaLoginRestanteS("ana@exemplo.com.br")).toBe(0);
    m.linhas = [{ s: "abc" }];
    expect(await esperaLoginRestanteS("ana@exemplo.com.br")).toBe(0);
  });
});

describe("fraseDeEspera — português, segundos até 59 e minutos (para cima) depois", () => {
  it.each([
    [1, "Tente de novo em 1 segundo."],
    [5, "Tente de novo em 5 segundos."],
    [59, "Tente de novo em 59 segundos."],
    [60, "Tente de novo em 1 minuto."],
    [61, "Tente de novo em 2 minutos."],
    [300, "Tente de novo em 5 minutos."],
    [900, "Tente de novo em 15 minutos."],
  ])("%i s", (s, frase) => {
    expect(fraseDeEspera(s)).toBe(frase);
  });
});
