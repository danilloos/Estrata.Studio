import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Resumo semanal da NC: quem recebe, quando e a trava de repetição estão no banco (C1519 a C1522); aqui, o que o aplicativo faz. */
const m = vi.hoisted(() => ({
  chamadas: [] as { sql: string; valores: unknown[] }[],
  resumos: [] as unknown[],
  erro: null as Error | null,
  enviar: vi.fn(),
  error: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: m.error } }));
vi.mock("@/lib/notifications/templates", () => ({ notificarResumoSemanalNc: m.enviar }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const sql = partes.join("?");
    m.chamadas.push({ sql, valores });
    if (m.erro) throw m.erro;
    return sql.includes("nc_resumos_semanais_reservar") ? m.resumos : [];
  },
}));

import { enviarResumosSemanaisNc, iniciarResumoSemanal, reiniciarResumoSemanalParaTeste } from "../resumo_semanal";

const ITENS = [{ grupo: "cancelada", id: "t-1", numero: "NC-2026-0001", titulo: "Ficha reprovada", obra: "Obra Norte", detalhe: "Digitada duas vezes" }];
const resumo = (n: number) => ({ user_id: `u-${n}`, semana: "2026-12-28", nome: "Ana Souza", email: `ana${n}@exemplo.test`, itens: ITENS });
const chamou = (nome: string) => m.chamadas.filter((c) => c.sql.includes(nome));

beforeEach(() => {
  m.chamadas.length = 0;
  m.resumos = [];
  m.erro = null;
  m.enviar.mockReset().mockResolvedValue(true);
  m.error.mockReset();
  reiniciarResumoSemanalParaTeste();
});
afterEach(() => {
  reiniciarResumoSemanalParaTeste();
  vi.useRealTimers();
});

describe("enviarResumosSemanaisNc", () => {
  it("envia, confirma cada pessoa e grava a volta completa", async () => {
    m.resumos = [resumo(1), resumo(2)];
    expect(await enviarResumosSemanaisNc()).toEqual({ enviados: 2, falhas: 0 });
    expect(m.enviar.mock.calls[0][0]).toEqual({ email: "ana1@exemplo.test", nome: "Ana Souza", semana: "2026-12-28", itens: ITENS });
    expect(chamou("nc_resumo_semanal_confirmar").map((c) => c.valores)).toEqual([
      ["u-1", "2026-12-28"],
      ["u-2", "2026-12-28"],
    ]);
    expect(chamou("nc_resumo_semanal_concluir")[0].valores).toEqual([2, 0]);
  });

  it("e-mail recusado ou com erro não é confirmado, não impede os outros e vira erro no registro sem endereço", async () => {
    m.resumos = [resumo(1), resumo(2), resumo(3)];
    m.enviar.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("rede"));
    expect(await enviarResumosSemanaisNc()).toEqual({ enviados: 1, falhas: 2 });
    expect(chamou("nc_resumo_semanal_confirmar").map((c) => c.valores[0])).toEqual(["u-3"]);
    expect(m.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m.error.mock.calls)).not.toContain("exemplo.test");
  });

  it("sem resumo a enviar, grava a volta do mesmo jeito (é o que o alarme lê)", async () => {
    await enviarResumosSemanaisNc();
    expect(m.enviar).not.toHaveBeenCalled();
    expect(chamou("nc_resumo_semanal_concluir")).toHaveLength(1);
  });

  it("falha do banco não lança e não grava a volta", async () => {
    m.erro = new Error("banco fora");
    await expect(enviarResumosSemanaisNc()).resolves.toBeNull();
    expect(chamou("nc_resumo_semanal_concluir")).toHaveLength(0);
    expect(m.error).toHaveBeenCalledTimes(1);
  });

  it("não começa outra volta enquanto a anterior está em andamento", async () => {
    m.resumos = [resumo(1)];
    const [a, b] = await Promise.all([enviarResumosSemanaisNc(), enviarResumosSemanaisNc()]);
    expect([a, b]).toEqual([{ enviados: 1, falhas: 0 }, null]);
    expect(m.enviar).toHaveBeenCalledTimes(1);
  });
});

it("iniciarResumoSemanal dispara ao subir e a cada hora, com um temporizador só", async () => {
  vi.useFakeTimers();
  iniciarResumoSemanal();
  iniciarResumoSemanal();
  await vi.advanceTimersByTimeAsync(0);
  expect(chamou("nc_resumos_semanais_reservar")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
  expect(chamou("nc_resumos_semanais_reservar")).toHaveLength(3);
});
