import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Aviso de prazo da NC: quem avisar e a trava de repetição estão no banco (C1496 a C1501); aqui, o que o aplicativo faz. */
const m = vi.hoisted(() => ({
  chamadas: [] as { sql: string; valores: unknown[] }[],
  avisos: [] as unknown[],
  erro: null as Error | null,
  enviar: vi.fn(),
  error: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: m.error } }));
vi.mock("@/lib/notifications/templates", () => ({ notificarPrazoNc: m.enviar }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const sql = partes.join("?");
    m.chamadas.push({ sql, valores });
    if (m.erro) throw m.erro;
    return sql.includes("nc_avisos_prazo_reservar") ? m.avisos : [];
  },
}));

import { avisarPrazosNc, deveRodarAvisoPrazo, iniciarAvisoPrazo, reiniciarAvisoPrazoParaTeste } from "../aviso_prazo";

const aviso = (n: number) => ({
  tarefa_id: `t-${n}`,
  user_id: `u-${n}`,
  prazo: "2026-12-28",
  vence_hoje: true,
  numero: `NC-2026-000${n}`,
  titulo: "Ficha reprovada",
  nome: "Ana Souza",
  email: `ana${n}@exemplo.test`,
  responsavel: true,
});
const chamou = (nome: string) => m.chamadas.filter((c) => c.sql.includes(nome));

beforeEach(() => {
  m.chamadas.length = 0;
  m.avisos = [];
  m.erro = null;
  m.enviar.mockReset().mockResolvedValue(true);
  m.error.mockReset();
  reiniciarAvisoPrazoParaTeste();
});
afterEach(() => {
  reiniciarAvisoPrazoParaTeste();
  vi.useRealTimers();
});

describe("deveRodarAvisoPrazo", () => {
  const banco = { DATABASE_URL_ADMIN: "postgres://x" };
  it("só em produção, com banco e fora do build", () => {
    expect(deveRodarAvisoPrazo({ ...banco, NODE_ENV: "production" })).toBe(true);
    expect(deveRodarAvisoPrazo({ ...banco, NODE_ENV: "development" })).toBe(false);
    expect(deveRodarAvisoPrazo({ NODE_ENV: "production" })).toBe(false);
    expect(deveRodarAvisoPrazo({ ...banco, NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).toBe(false);
  });
});

describe("avisarPrazosNc", () => {
  it("envia, confirma cada aviso e grava a volta completa", async () => {
    m.avisos = [aviso(1), aviso(2)];
    expect(await avisarPrazosNc()).toEqual({ enviados: 2, falhas: 0 });
    expect(m.enviar.mock.calls[0][0]).toMatchObject({ email: "ana1@exemplo.test", numero: "NC-2026-0001", venceHoje: true, responsavel: true });
    expect(chamou("nc_aviso_prazo_confirmar").map((c) => c.valores)).toEqual([
      ["t-1", "u-1", "2026-12-28"],
      ["t-2", "u-2", "2026-12-28"],
    ]);
    expect(chamou("nc_aviso_prazo_concluir")[0].valores).toEqual([2, 0]);
  });

  it("e-mail recusado ou com erro não é confirmado, não impede os outros e vira erro no registro sem endereço", async () => {
    m.avisos = [aviso(1), aviso(2), aviso(3)];
    m.enviar.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("rede"));
    expect(await avisarPrazosNc()).toEqual({ enviados: 1, falhas: 2 });
    expect(chamou("nc_aviso_prazo_confirmar").map((c) => c.valores[0])).toEqual(["t-3"]);
    expect(m.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m.error.mock.calls)).not.toContain("exemplo.test");
  });

  it("sem aviso a enviar, grava a volta do mesmo jeito (é o que o alarme lê)", async () => {
    await avisarPrazosNc();
    expect(m.enviar).not.toHaveBeenCalled();
    expect(chamou("nc_aviso_prazo_concluir")).toHaveLength(1);
  });

  it("falha do banco não lança e não grava a volta", async () => {
    m.erro = new Error("banco fora");
    await expect(avisarPrazosNc()).resolves.toBeNull();
    expect(chamou("nc_aviso_prazo_concluir")).toHaveLength(0);
    expect(m.error).toHaveBeenCalledTimes(1);
  });

  it("não começa outra volta enquanto a anterior está em andamento", async () => {
    m.avisos = [aviso(1)];
    const [a, b] = await Promise.all([avisarPrazosNc(), avisarPrazosNc()]);
    expect([a, b]).toEqual([{ enviados: 1, falhas: 0 }, null]);
    expect(m.enviar).toHaveBeenCalledTimes(1);
  });
});

it("iniciarAvisoPrazo dispara ao subir e a cada hora, com um temporizador só", async () => {
  vi.useFakeTimers();
  iniciarAvisoPrazo();
  iniciarAvisoPrazo();
  await vi.advanceTimersByTimeAsync(0);
  expect(chamou("nc_avisos_prazo_reservar")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
  expect(chamou("nc_avisos_prazo_reservar")).toHaveLength(3);
});
