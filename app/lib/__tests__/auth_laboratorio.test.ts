import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0226: papel Laboratório. Recebe remessa de testemunho e preenche ficha de ensaio; NÃO valida ficha (nem reprova,
 * nem manda repetir). Botão e action usam as funções de `lib/auth.ts`, que espelham as do banco. A regra por papel
 * é provada em banco (C1330 a C1341 da suíte de acesso); aqui, o contrato das funções e a paridade das listas.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { podePreencherFicha, podeReceberRemessa, podeValidarFicha, podeVerFichas } from "../auth";
import {
  PAPEL_LABORATORIO,
  PAPEIS_PREENCHER_FICHA,
  PAPEIS_RECEBER_REMESSA,
  PAPEIS_VALIDAR_FICHA,
  PAPEIS_VER_FICHAS,
  PAPEIS_VER_RELATORIOS,
  USER_ROLES,
  papelVeFichas,
} from "@/lib/admin/schema";
import { MIGRATIONS_DIR, corpoDaFuncao, papeisEmUso } from "./base_sql";

const sql0226 = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0226_"))!), "utf8");

describe("laboratório: funções de permissão chamam o banco", () => {
  beforeEach(() => vi.clearAllMocks());

  it("podePreencherFicha e podeVerFichas passam a obra", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podePreencherFicha("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_preencher_ficha", { p_obra: "o-1" });
    expect(await podeVerFichas("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_ver_fichas", { p_obra: "o-1" });
  });

  it("podeReceberRemessa passa a concessão; sem concessão nega sem chamar o banco", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeReceberRemessa("p-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_receber_remessa", { p_projeto: "p-1" });
    rpcMock.mockClear();
    expect(await podeReceberRemessa("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("nega quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podePreencherFicha("o-1")).toBe(false);
    expect(await podeVerFichas("o-1")).toBe(false);
    expect(await podeReceberRemessa("p-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podePreencherFicha("o-1")).toBe(false);
    expect(await podeVerFichas("o-1")).toBe(false);
    expect(await podeReceberRemessa("p-1")).toBe(false);
  });
});

describe("laboratório não valida ficha (podeValidarFicha)", () => {
  // Banco simulado: validador = administrador do cliente ou gestor da obra. Laboratório não é nenhum dos dois.
  const banco = (admin: boolean, gestor: boolean) =>
    rpcMock.mockImplementation(async (nome: string) => ({
      data: nome === "is_tenant_admin" ? admin : nome === "user_is_gestor_for_obra" ? gestor : false,
      error: null,
    }));

  beforeEach(() => vi.clearAllMocks());

  it("laboratório (nem administrador nem gestor da obra): não", async () => {
    banco(false, false);
    expect(await podeValidarFicha("o-1")).toBe(false);
  });

  it("administrador do cliente ou gestor da obra: sim", async () => {
    banco(true, false);
    expect(await podeValidarFicha("o-1")).toBe(true);
    banco(false, true);
    expect(await podeValidarFicha("o-1")).toBe(true);
  });

  it("sem obra nega", async () => {
    banco(true, true);
    expect(await podeValidarFicha("")).toBe(false);
  });

  it("laboratório fora de PAPEIS_VALIDAR_FICHA (a lista do gestor da obra no banco)", () => {
    expect(PAPEIS_VALIDAR_FICHA).not.toContain(PAPEL_LABORATORIO);
    const gestorNoBanco = papeisEmUso(/pm\.role in \(([^)]*)\)/.exec(corpoDaFuncao("user_is_gestor_for_obra"))![1]);
    expect([...PAPEIS_VALIDAR_FICHA].sort()).toEqual([...gestorNoBanco].sort());
  });
});

describe("laboratório: listas do TypeScript × banco", () => {
  it("o papel existe, e o rótulo é Laboratório", () => {
    expect(USER_ROLES).toContain(PAPEL_LABORATORIO);
    expect(sql0226).toMatch(/alter type public\.user_role add value if not exists 'laboratorio'/i);
  });

  it("o banco reconhece o laboratório pelo mesmo texto da constante, e só ele", () => {
    const usos = [...sql0226.matchAll(/m\.role::text = '([^']+)'/g)].map((m) => m[1]);
    expect(usos.length).toBeGreaterThan(0);
    expect(new Set(usos)).toEqual(new Set([PAPEL_LABORATORIO]));
  });

  it("PAPEIS_PREENCHER_FICHA e PAPEIS_RECEBER_REMESSA = quem escreve na obra (pode_escrever_obra) + laboratório", () => {
    const escrevem = papeisEmUso(/pm\.role in \(([^)]*)\)/.exec(corpoDaFuncao("pode_escrever_obra"))![1]);
    const esperado = [...escrevem, PAPEL_LABORATORIO].sort();
    expect([...PAPEIS_PREENCHER_FICHA].sort()).toEqual(esperado);
    expect([...PAPEIS_RECEBER_REMESSA].sort()).toEqual(esperado);
  });

  it("PAPEIS_VER_FICHAS = quem vê relatórios + laboratório; a função do banco usa a de relatórios e o laboratório", () => {
    expect([...PAPEIS_VER_FICHAS].sort()).toEqual([...PAPEIS_VER_RELATORIOS, PAPEL_LABORATORIO].sort());
    const corpo = /create or replace function public\.pode_ver_fichas[\s\S]*?\$\$;/i.exec(sql0226)![0];
    expect(corpo).toMatch(/pode_ver_relatorios\(p_obra\)/);
    expect(corpo).toMatch(/laboratorio_obra_ids\(\)/);
  });

  it("papelVeFichas: relatório ou laboratório; fiscal e apontador não", () => {
    expect(papelVeFichas(PAPEL_LABORATORIO)).toBe(true);
    expect(papelVeFichas("leitor")).toBe(true);
    expect(papelVeFichas("fiscal_usina")).toBe(false);
    expect(papelVeFichas("apontador")).toBe(false);
    expect(papelVeFichas(null)).toBe(false);
  });

  it("as funções novas do banco têm execute só para authenticated", () => {
    for (const f of [
      "laboratorio_projeto_ids()",
      "laboratorio_obra_ids()",
      "eh_so_laboratorio()",
      "laboratorio_leitura_excecoes()",
      "pode_receber_remessa(uuid)",
      "pode_preencher_ficha(uuid)",
      "pode_ver_fichas(uuid)",
    ]) {
      expect(sql0226, f).toContain(`grant execute on function public.${f} to authenticated`);
      expect(sql0226, f).toMatch(new RegExp(`revoke all on function public\\.${f.replace(/[()]/g, "\\$&")} from public, anon`));
    }
  });
});

describe("laboratório: aplicação da 0226 sem fila de bloqueio", () => {
  it("começa com lock_timeout de 5s, antes de qualquer alteração", () => {
    const i = sql0226.indexOf("set local lock_timeout = '5s';");
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThan(sql0226.indexOf("alter type"));
  });

  it("nenhum `drop policy if exists` em laço: só solta a política que existe (pg_policies)", () => {
    expect(sql0226).toContain("pg_temp.solta_politica");
    for (const bloco of sql0226.split(/\ndo \$\$/).slice(1)) {
      const laco = bloco.split("end $$;")[0];
      expect(laco, "drop policy if exists dentro de DO").not.toMatch(/drop policy if exists/);
    }
  });

  it("o laço da trava de leitura cobre tabela particionada e leitura só por coluna", () => {
    expect(sql0226).toContain("c.relkind in ('r', 'p')");
    expect(sql0226).toContain("has_any_column_privilege('authenticated', c.oid, 'select')");
  });
});
