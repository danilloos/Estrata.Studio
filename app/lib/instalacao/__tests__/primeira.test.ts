import { describe, expect, it, vi } from "vitest";

// Passos de Auth reaproveitados do produto: aqui só se registra a chamada.
const inserirIdentidade = vi.fn(async () => undefined);
const inserirTokenSenha = vi.fn(async () => "TOKEN-DE-TESTE");
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  inserirIdentidade: (...a: unknown[]) => inserirIdentidade(...(a as [])),
  inserirTokenSenha: (...a: unknown[]) => inserirTokenSenha(...(a as [])),
}));

import {
  criarPrimeiraInstalacao,
  planejar,
  validarArgumentos,
  verificarPrecondicoes,
  type DadosInstalacao,
  type Estado,
  type Opcoes,
} from "../primeira";

const DADOS: DadosInstalacao = {
  empresa: "Concessionária Exemplo",
  slug: "concessionaria-exemplo",
  concessao: "Concessão Exemplo",
  adminNome: "Ana Exemplo",
  adminEmail: "ana@exemplo.com.br",
};
const OPCOES: Opcoes = { dryRun: false, forcar: false, novoLink: false };
const VAZIO: Estado = {
  tenant: null,
  projeto: null,
  authUser: null,
  appUser: null,
  membership: null,
  plataformaAdmins: 0,
  ehPlataformaAdmin: false,
};
const T = "11111111-1111-1111-1111-111111111111";
const U = "22222222-2222-2222-2222-222222222222";
const P = "33333333-3333-3333-3333-333333333333";
const COMPLETO: Estado = {
  tenant: { id: T, nome: DADOS.empresa },
  projeto: { id: P },
  authUser: { id: U, senhaDefinida: false },
  appUser: { tenantId: T, isTenantAdmin: true },
  membership: { role: "admin" },
  plataformaAdmins: 1,
  ehPlataformaAdmin: true,
};

const ARGS_OK = {
  empresa: DADOS.empresa,
  slug: DADOS.slug,
  concessao: DADOS.concessao,
  "admin-nome": DADOS.adminNome,
  "admin-email": DADOS.adminEmail,
};

describe("validarArgumentos", () => {
  it("aceita os argumentos completos e normaliza e-mail e opções", () => {
    const r = validarArgumentos({ ...ARGS_OK, "admin-email": "  Ana@Exemplo.com.br ", "dry-run": true });
    expect(r).toEqual({
      ok: true,
      dados: { ...DADOS, adminEmail: "ana@exemplo.com.br" },
      opcoes: { dryRun: true, forcar: false, novoLink: false },
    });
  });

  it("lista todos os campos obrigatórios que faltam", () => {
    const r = validarArgumentos({});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    for (const nome of ["--empresa", "--slug", "--concessao", "--admin-nome", "--admin-email"]) {
      expect(r.erros.some((e) => e.includes(nome))).toBe(true);
    }
  });

  it("valida o slug como o produto valida (minúsculas, números e hífen)", () => {
    for (const ruim of ["Maiúscula", "com espaço", "a", "sub_traço", "ç-acento"]) {
      const r = validarArgumentos({ ...ARGS_OK, slug: ruim });
      expect(r.ok, ruim).toBe(false);
      if (!r.ok) expect(r.erros.join(" ")).toContain("--slug");
    }
    expect(validarArgumentos({ ...ARGS_OK, slug: "ab-12" }).ok).toBe(true);
  });

  it("recusa e-mail inválido e nome curto", () => {
    const r = validarArgumentos({ ...ARGS_OK, "admin-email": "sem-arroba", "admin-nome": "A" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros.join(" ")).toContain("--admin-email");
    expect(r.erros.join(" ")).toContain("--admin-nome");
  });
});

describe("planejar", () => {
  it("instalação vazia: cria tudo e emite o link", () => {
    const p = planejar(DADOS, VAZIO, OPCOES);
    expect(p.recusas).toEqual([]);
    expect(p).toMatchObject({
      tenant: "criar",
      projeto: "criar",
      login: "criar",
      appUser: "criar",
      membership: "criar",
      plataforma: "criar",
      link: "emitir",
      semMudanca: false,
    });
  });

  it("mesmos argumentos de novo: nada a fazer e sem link novo", () => {
    const p = planejar(DADOS, COMPLETO, OPCOES);
    expect(p.recusas).toEqual([]);
    expect(p.semMudanca).toBe(true);
    expect(p.link).toBe("pendente-sem-link");
  });

  it("--novo-link reemite para conta ainda pendente; conta ativa nunca ganha link", () => {
    expect(planejar(DADOS, COMPLETO, { ...OPCOES, novoLink: true }).link).toBe("emitir");
    const ativa = { ...COMPLETO, authUser: { id: U, senhaDefinida: true } };
    expect(planejar(DADOS, ativa, { ...OPCOES, novoLink: true }).link).toBe("ja-ativo");
    expect(planejar(DADOS, ativa, OPCOES).link).toBe("ja-ativo");
  });

  it("empresa diferente com administrador da plataforma existente: recusa sem --forcar", () => {
    const estado: Estado = { ...VAZIO, plataformaAdmins: 1 };
    const sem = planejar(DADOS, estado, OPCOES);
    expect(sem.recusas.join(" ")).toContain("--forcar");
    const com = planejar(DADOS, estado, { ...OPCOES, forcar: true });
    expect(com.recusas).toEqual([]);
    expect(com.tenant).toBe("criar");
  });

  it("P-12: com administrador da plataforma ativo, --forcar cria a empresa mas NÃO concede poder de plataforma", () => {
    const estado: Estado = { ...VAZIO, plataformaAdmins: 1 };
    const p = planejar(DADOS, estado, { ...OPCOES, forcar: true });
    expect(p.recusas).toEqual([]);
    expect(p.tenant).toBe("criar");
    expect(p.appUser).toBe("criar");
    expect(p.plataforma).toBe("nenhuma");
  });

  it("P-12: sem nenhum administrador da plataforma ativo, o primeiro administrador recebe o poder", () => {
    expect(planejar(DADOS, VAZIO, OPCOES).plataforma).toBe("criar");
  });

  it("P-12: repetir a empresa criada sem poder de plataforma não muda nada nem concede depois", () => {
    const estado: Estado = { ...COMPLETO, plataformaAdmins: 1, ehPlataformaAdmin: false };
    const p = planejar(DADOS, estado, { ...OPCOES, forcar: true });
    expect(p.plataforma).toBe("nenhuma");
    expect(p.semMudanca).toBe(true);
  });

  it("P-12: quem já é administrador da plataforma continua como está (o comando nunca revoga)", () => {
    const estado: Estado = { ...COMPLETO, plataformaAdmins: 2, ehPlataformaAdmin: true };
    const p = planejar(DADOS, estado, OPCOES);
    expect(p.plataforma).toBe("existe");
    expect(p.semMudanca).toBe(true);
  });

  it("slug existente com outro nome de empresa: recusa mesmo com --forcar", () => {
    const estado: Estado = { ...VAZIO, tenant: { id: T, nome: "Outra Empresa" } };
    const p = planejar(DADOS, estado, { ...OPCOES, forcar: true });
    expect(p.recusas.join(" ")).toContain("Outra Empresa");
  });

  it("e-mail que já pertence a outra empresa: recusa", () => {
    const estado: Estado = {
      ...VAZIO,
      tenant: { id: T, nome: DADOS.empresa },
      authUser: { id: U, senhaDefinida: false },
      appUser: { tenantId: "99999999-9999-9999-9999-999999999999", isTenantAdmin: true },
    };
    expect(planejar(DADOS, estado, OPCOES).recusas.join(" ")).toContain("outra empresa");
  });

  it("login sem usuário do app: recusa (estado inconsistente)", () => {
    const estado: Estado = { ...VAZIO, authUser: { id: U, senhaDefinida: false } };
    expect(planejar(DADOS, estado, OPCOES).recusas.join(" ")).toContain("usuário do aplicativo");
  });

  it("repara o que faltou numa rodada anterior parcial", () => {
    const estado: Estado = {
      ...COMPLETO,
      appUser: { tenantId: T, isTenantAdmin: false },
      membership: { role: "leitor" },
      plataformaAdmins: 0,
      ehPlataformaAdmin: false,
    };
    const p = planejar(DADOS, estado, OPCOES);
    expect(p).toMatchObject({ appUser: "promover", membership: "corrigir", plataforma: "criar", semMudanca: false });
  });
});

type Regra = [RegExp, unknown[]];
/** Banco falso: responde por regex ao texto da consulta e guarda tudo que recebeu. */
function bancoFalso(regras: Regra[]) {
  const log: string[] = [];
  const consulta = (texto: string) => {
    log.push(texto.replace(/\s+/g, " ").trim());
    for (const [re, linhas] of regras) if (re.test(texto)) return Promise.resolve(linhas);
    return Promise.resolve([]);
  };
  // `tx(objeto)` (ajudante de insert do `postgres`) devolve só um marcador.
  const tag: any = (strings: TemplateStringsArray | object) =>
    Array.isArray(strings) ? consulta((strings as unknown as string[]).join("?")) : { marcador: true };
  tag.begin = async (...a: unknown[]) => {
    const fn = a[a.length - 1] as (tx: unknown) => Promise<unknown>;
    log.push(a.length > 1 ? `BEGIN ${a[0]}` : "BEGIN");
    return fn(tag);
  };
  return { sql: tag, log };
}

const BASE_OK = { tenant: "tenant", platform_admin: "platform_admin", registro: "schema_migrations" };
const AUTH_OK = { usuario: "user", conta: "account", sessao: "session", verificacao: "verification" };
const PRECONDICOES_OK: Regra[] = [
  [/to_regclass\('public\.tenant'\)/, [BASE_OK]],
  [/to_regclass\('neon_auth/, [AUTH_OK]],
  [/count\(\*\)/, [{ n: 0 }]],
];

describe("verificarPrecondicoes", () => {
  it("devolve mensagem clara quando falta o esquema do banco", async () => {
    const { sql } = bancoFalso([
      [/to_regclass\('public\.tenant'\)/, [{ ...BASE_OK, tenant: null }]],
      [/to_regclass\('neon_auth/, [AUTH_OK]],
    ]);
    const erros = await verificarPrecondicoes(sql);
    expect(erros.join(" ")).toContain("db/tools/migrate.sh");
  });

  it("devolve 'suba o serviço de login' quando faltam as tabelas do login", async () => {
    const { sql } = bancoFalso([
      [/to_regclass\('public\.tenant'\)/, [BASE_OK]],
      [/to_regclass\('neon_auth/, [{ ...AUTH_OK, usuario: null }]],
    ]);
    const erros = await verificarPrecondicoes(sql);
    expect(erros.join(" ")).toContain("suba o serviço de login");
  });

  it("sem erro quando tudo existe", async () => {
    const { sql } = bancoFalso(PRECONDICOES_OK);
    expect(await verificarPrecondicoes(sql)).toEqual([]);
  });
});

describe("criarPrimeiraInstalacao", () => {
  it("--dry-run não escreve: transação somente leitura e nenhuma chamada de escrita", async () => {
    inserirIdentidade.mockClear();
    inserirTokenSenha.mockClear();
    const { sql, log } = bancoFalso(PRECONDICOES_OK);
    const r = await criarPrimeiraInstalacao(sql, DADOS, { ...OPCOES, dryRun: true });
    expect(r.ok).toBe(true);
    expect(log.some((l) => /^BEGIN read only/.test(l))).toBe(true);
    expect(log.some((l) => /^(insert|update|delete)/i.test(l))).toBe(false);
    expect(inserirIdentidade).not.toHaveBeenCalled();
    expect(inserirTokenSenha).not.toHaveBeenCalled();
    if (r.ok) expect(r.plano.tenant).toBe("criar");
  });

  it("recusa do plano não escreve nada", async () => {
    const { sql, log } = bancoFalso([
      [/to_regclass\('public\.tenant'\)/, [BASE_OK]],
      [/to_regclass\('neon_auth/, [AUTH_OK]],
      [/count\(\*\)/, [{ n: 1 }]],
    ]);
    const r = await criarPrimeiraInstalacao(sql, DADOS, OPCOES);
    expect(r.ok).toBe(false);
    expect(log.some((l) => /^(insert|update|delete)/i.test(l))).toBe(false);
  });

  it("criação: reaproveita as funções do produto e devolve o token só dentro do link", async () => {
    inserirIdentidade.mockClear();
    inserirTokenSenha.mockClear();
    const { sql, log } = bancoFalso([
      ...PRECONDICOES_OK,
      [/insert into public\.tenant/i, [{ id: T }]],
      [/insert into public\.projeto /i, [{ id: P }]],
    ]);
    const r = await criarPrimeiraInstalacao(sql, DADOS, OPCOES);
    expect(r.ok).toBe(true);
    expect(inserirIdentidade).toHaveBeenCalledTimes(1);
    expect(inserirTokenSenha).toHaveBeenCalledTimes(1);
    expect(log.some((l) => /pg_advisory_xact_lock/.test(l))).toBe(true);
    expect(log.some((l) => /insert into public\.platform_admin/i.test(l))).toBe(true);
    expect(log.some((l) => /insert into public\.projeto_membership/i.test(l))).toBe(true);
    if (r.ok) {
      expect(r.link).toBe("http://localhost:3000/convite?token=TOKEN-DE-TESTE");
      expect(r.ids.tenant).toBe(T);
    }
  });

  it("P-12: com administrador da plataforma ativo, cria empresa e administrador sem gravar em platform_admin", async () => {
    const { sql, log } = bancoFalso([
      [/to_regclass\('public\.tenant'\)/, [BASE_OK]],
      [/to_regclass\('neon_auth/, [AUTH_OK]],
      [/count\(\*\)/, [{ n: 1 }]],
      [/insert into public\.tenant/i, [{ id: T }]],
      [/insert into public\.projeto /i, [{ id: P }]],
    ]);
    const r = await criarPrimeiraInstalacao(sql, DADOS, { ...OPCOES, forcar: true });
    expect(r.ok).toBe(true);
    expect(log.some((l) => /insert into public\.tenant/i.test(l))).toBe(true);
    expect(log.some((l) => /insert into public\.projeto_membership/i.test(l))).toBe(true);
    expect(log.some((l) => /insert into public\.platform_admin/i.test(l))).toBe(false);
    if (r.ok) expect(r.plano.plataforma).toBe("nenhuma");
  });
});
