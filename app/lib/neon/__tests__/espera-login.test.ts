import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import {
  esperaLoginRestanteS,
  fraseDeEspera,
  lugarDoIp,
  registrarFalhaDeSenha,
  registrarSucessoDeLogin,
  zerarEsperaDaConta,
} from "../espera-login";

const HEX64 = /^[0-9a-f]{64}$/;
const EMAIL = "ana@exemplo.com.br";
const IP = "200.1.2.3";

beforeEach(() => {
  m.chamadas.length = 0;
  m.linhas = [];
  m.erro = null;
  m.warn.mockClear();
  process.env.CONTA_EMAIL_PEPPER = "pimenta-de-teste";
});
afterEach(() => {
  delete process.env.CONTA_EMAIL_PEPPER;
});

describe("lugarDoIp — o lugar de origem", () => {
  it("IPv4 vale por inteiro", () => {
    expect(lugarDoIp("200.1.2.3")).toBe("200.1.2.3");
  });
  it("IPv4 dentro de IPv6 (::ffff:a.b.c.d) vira o IPv4", () => {
    expect(lugarDoIp("::ffff:200.1.2.3")).toBe("200.1.2.3");
  });
  it("IPv6: agrupa por /64 (os 4 primeiros blocos); outro aparelho do mesmo /64 é o mesmo lugar", () => {
    expect(lugarDoIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(lugarDoIp("2001:db8:1:2:1:2:3:4"));
    expect(lugarDoIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).not.toBe(lugarDoIp("2001:db8:1:3:aaaa:bbbb:cccc:dddd"));
  });
  it("IPv6 abreviado (::) e com zeros à esquerda cai no mesmo /64", () => {
    expect(lugarDoIp("2001:db8::1")).toBe(lugarDoIp("2001:0db8:0:0:0:0:0:99"));
    expect(lugarDoIp("2001:DB8::1")).toBe(lugarDoIp("2001:db8::1"));
  });
  it("zona de interface é ignorada", () => {
    expect(lugarDoIp("fe80::1%eth0")).toBe(lugarDoIp("fe80::2"));
  });
  it("desconhecido, vazio ou lixo: um lugar só ('desconhecido')", () => {
    expect(lugarDoIp("desconhecido")).toBe("desconhecido");
    expect(lugarDoIp("")).toBe("desconhecido");
    expect(lugarDoIp("isto-nao-e-ip")).toBe("desconhecido");
    expect(lugarDoIp("999.1.1.1")).toBe("desconhecido");
  });
});

describe("espera por conta e lugar — chamadas ao banco", () => {
  it("restante: manda só hashes (conta, lugar), nunca e-mail nem IP, e devolve os segundos", async () => {
    m.linhas = [{ s: 42 }];
    expect(await esperaLoginRestanteS("  Ana@Exemplo.com.br ", IP)).toBe(42);
    expect(m.chamadas).toHaveLength(1);
    expect(m.chamadas[0].texto).toContain("espera_login_restante");
    const [conta, lugar] = m.chamadas[0].values as string[];
    expect(conta).toMatch(HEX64);
    expect(lugar).toMatch(HEX64);
    expect(JSON.stringify(m.chamadas)).not.toContain("exemplo");
    expect(JSON.stringify(m.chamadas)).not.toContain(IP);
  });

  it("e-mail em maiúscula e com espaço = mesma conta; IPv6 do mesmo /64 = mesmo lugar; outro /64 = outro lugar", async () => {
    await esperaLoginRestanteS("ANA@exemplo.com.br", "2001:db8:1:2::1");
    await esperaLoginRestanteS(" ana@exemplo.com.br ", "2001:db8:1:2:9:9:9:9");
    await esperaLoginRestanteS("ana@exemplo.com.br", "2001:db8:1:3::1");
    const [a, b, c] = m.chamadas.map((x) => x.values as string[]);
    expect(a).toEqual(b);
    expect(c[0]).toBe(a[0]);
    expect(c[1]).not.toBe(a[1]);
  });

  it("a chave da conta e a do lugar não se confundem (mesmo texto, hashes diferentes) e dependem do segredo", async () => {
    await esperaLoginRestanteS("200.1.1.1", "200.1.1.1");
    const [conta, lugar] = m.chamadas[0].values as string[];
    expect(conta).not.toBe(lugar);
    m.chamadas.length = 0;
    process.env.CONTA_EMAIL_PEPPER = "outra-pimenta";
    await esperaLoginRestanteS("200.1.1.1", "200.1.1.1");
    expect((m.chamadas[0].values as string[])[0]).not.toBe(conta);
  });

  it("sem o segredo configurado ainda funciona (SHA-256 simples) e avisa no log, sem e-mail nem IP", async () => {
    delete process.env.CONTA_EMAIL_PEPPER;
    await esperaLoginRestanteS(EMAIL, IP);
    expect((m.chamadas[0].values as string[])[0]).toMatch(HEX64);
    expect(m.warn).toHaveBeenCalled();
    expect(JSON.stringify(m.warn.mock.calls)).not.toContain("exemplo");
    expect(JSON.stringify(m.warn.mock.calls)).not.toContain(IP);
  });

  it("falha de senha: chama espera_login_falha e devolve a nova espera", async () => {
    m.linhas = [{ s: 15 }];
    expect(await registrarFalhaDeSenha(EMAIL, IP)).toBe(15);
    expect(m.chamadas[0].texto).toContain("espera_login_falha");
    expect(m.chamadas[0].values).toHaveLength(2);
  });

  it("sucesso: chama espera_login_sucesso com conta e lugar", async () => {
    await registrarSucessoDeLogin(EMAIL, IP);
    expect(m.chamadas[0].texto).toContain("espera_login_sucesso");
    expect(m.chamadas[0].values).toHaveLength(2);
  });

  it("zerar a conta (troca/redefinição de senha): chama espera_login_zerar_conta só com a conta", async () => {
    await zerarEsperaDaConta(EMAIL);
    expect(m.chamadas[0].texto).toContain("espera_login_zerar_conta");
    expect(m.chamadas[0].values).toHaveLength(1);
    expect(m.chamadas[0].values[0]).toMatch(HEX64);
  });

  it("banco fora do ar: restante e falha devolvem 0, sucesso e zerar não lançam, e o log não leva e-mail nem IP", async () => {
    m.erro = new Error("banco fora");
    expect(await esperaLoginRestanteS(EMAIL, IP)).toBe(0);
    expect(await registrarFalhaDeSenha(EMAIL, IP)).toBe(0);
    await expect(registrarSucessoDeLogin(EMAIL, IP)).resolves.toBeUndefined();
    await expect(zerarEsperaDaConta(EMAIL)).resolves.toBeUndefined();
    expect(m.warn).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(m.warn.mock.calls)).not.toContain("exemplo");
  });

  it("resposta sem linha ou com valor estranho vira 0", async () => {
    m.linhas = [];
    expect(await esperaLoginRestanteS(EMAIL, IP)).toBe(0);
    m.linhas = [{ s: "abc" }];
    expect(await esperaLoginRestanteS(EMAIL, IP)).toBe(0);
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
