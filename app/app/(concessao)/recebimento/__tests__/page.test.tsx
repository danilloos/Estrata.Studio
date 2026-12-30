import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ ler: vi.fn(), pode: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => { throw new Error("NAO_ENCONTRADA"); },
  redirect: (para: string) => { throw new Error(`REDIRECIONA ${para}`); },
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }), podeReceberRemessa: h.pode }));
vi.mock("@/lib/testemunho/recebimento", () => ({ lerRecebimento: h.ler }));
vi.mock("@/app/(operacao)/recebimento/actions", () => ({ registrarRecebimentoAction: vi.fn() }));

import ReceberEnvioPage from "../[id]/page";

const ID = "00000000-0000-4000-8000-0000000000f1";
const abrir = async (id = ID) => render(await ReceberEnvioPage({ params: Promise.resolve({ id }) }));
const peca = (n: number, situacao?: string) => ({
  sondagemId: `s${n}`, codigo: `CPA-000${n}`, caixa: "Caixa 1", local: "km 410+050", letras: ["A"], naoEnsaiar: [],
  registros: situacao ? [{ id: `r${n}`, situacao, porQr: situacao === "nao_chegou" ? null : false, observacao: null, fotoUrl: null, motivoCorrecao: null, por: null, em: "2026-01-21T12:00:00Z", visto: null, decisao: null }] : [],
});
const envio = (extra = {}) => ({
  ok: true,
  envio: { id: ID, projetoId: "p1", codigo: "G-0001", dataEnvio: "2026-01-20", transportadoPor: "João", observacao: null, cancelado: false, pecas: [peca(1, "integra"), peca(2, "nao_chegou"), peca(3)], ...extra },
});

beforeEach(() => {
  vi.clearAllMocks();
  h.pode.mockResolvedValue(true);
  h.ler.mockResolvedValue(envio());
});

describe("/recebimento/[id]", () => {
  it("mostra o andamento, a peça conferida à mão e as que faltam", async () => {
    await abrir();
    expect(h.pode).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("G-0001");
    expect(screen.getByText(/1 de 3/)).toBeInTheDocument();
    expect(screen.getByText(/Conferida à mão/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Corrigir CPA-0001" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Receber CPA-0002" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferir CPA-0003" })).toBeInTheDocument();
  });

  it("envio cancelado avisa e não deixa conferir", async () => {
    h.ler.mockResolvedValue(envio({ cancelado: true, pecas: [] }));
    await abrir();
    expect(screen.getByRole("status")).toHaveTextContent(/cancelado/i);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("quem só consulta vai para a página do envio; endereço errado ou envio de outro laboratório não existe", async () => {
    h.pode.mockResolvedValue(false);
    await expect(abrir()).rejects.toThrow(`REDIRECIONA /sondagens/testemunho/envios/${ID}`);
    await expect(abrir("abc")).rejects.toThrow("NAO_ENCONTRADA");
    h.ler.mockResolvedValue({ ok: true, envio: null });
    await expect(abrir()).rejects.toThrow("NAO_ENCONTRADA");
  });
});
