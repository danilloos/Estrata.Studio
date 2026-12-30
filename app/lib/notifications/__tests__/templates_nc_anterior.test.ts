import { describe, it, expect, vi, beforeEach } from "vitest";

const { sendSystemEmailMock } = vi.hoisted(() => ({
  sendSystemEmailMock: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../enviar", () => ({ sendSystemEmail: sendSystemEmailMock }));

import { notificarNcAberta } from "../templates";

const base = { email: "a@exemplo.com.br", nome: "Ana", numero: "NC-2026-0010", titulo: "GC baixo", descricao: "", tarefaId: "t1" };

beforeEach(() => sendSystemEmailMock.mockClear());

describe("notificarNcAberta — NC que vem depois de outra", () => {
  it("sem anterior: nenhuma menção a NC anterior", async () => {
    await notificarNcAberta(base);
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).not.toContain("NC-2026-0003");
    expect(html).not.toMatch(/veio depois|anterior/i);
  });

  it("anterior encerrada: diz o número e que foi encerrada", async () => {
    await notificarNcAberta({ ...base, anterior: { numero: "NC-2026-0003", situacao: "encerrada" } });
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).toContain("NC-2026-0003");
    expect(html).toMatch(/encerrada/);
  });

  it("anterior cancelada: diz o número e que foi cancelada", async () => {
    await notificarNcAberta({ ...base, anterior: { numero: "NC-2026-0003", situacao: "cancelada" } });
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).toContain("NC-2026-0003");
    expect(html).toMatch(/cancelada/);
  });
});
