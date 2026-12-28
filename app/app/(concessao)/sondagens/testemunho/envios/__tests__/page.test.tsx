import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ ler: vi.fn(), pode: vi.fn(), soLab: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NAO_ENCONTRADA");
  },
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }), podeCancelarRemessa: h.pode, ehSoLaboratorio: h.soLab }));
vi.mock("@/lib/testemunho/envio", () => ({ lerEnvio: h.ler }));
vi.mock("@/app/(operacao)/sondagens/testemunho/envios/actions", () => ({ retirarDoEnvioAction: vi.fn(), cancelarEnvioAction: vi.fn() }));

import EnvioTestemunhoPage from "../[id]/page";

const ID = "00000000-0000-4000-8000-0000000000f1";
const abrir = async (id: string = ID) => render(await EnvioTestemunhoPage({ params: Promise.resolve({ id }) }));
const t = (n: number) => ({ sondagemId: `s${n}`, codigo: `CPA-000${n}`, local: "BR-999/BA, km 410+050", letras: ["A"], caixa: "Caixa 1" });
const envio = (extra = {}) => ({
  ok: true,
  envio: {
    id: ID,
    projetoId: "p1",
    codigo: "G-0001",
    dataEnvio: "2026-01-20",
    transportadoPor: "João",
    observacao: null,
    laboratorio: { nome: "Lab Um", municipio: "Cidade", uf: "BA", endereco: null },
    despachadoPor: "Ana",
    despachadoEm: "2026-01-20T12:00:00Z",
    cancelamento: null,
    testemunhos: [t(1), t(2)],
    retiradas: [],
    ...extra,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  h.pode.mockResolvedValue(true);
  h.soLab.mockResolvedValue(false);
  h.ler.mockResolvedValue(envio());
});

describe("página de um envio", () => {
  it("gestor vê retirar e cancelar, com a permissão conferida na concessão do envio", async () => {
    await abrir();
    expect(h.pode).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("button", { name: "Retirar CPA-0001 do envio" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar envio" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Imprimir guia" })).toHaveAttribute("href", `/guias/testemunho?envio=${ID}`);
  });

  it("quem não pode cancelar só consulta e imprime", async () => {
    h.pode.mockResolvedValue(false);
    await abrir();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Imprimir guia" })).toBeInTheDocument();
  });

  it("o último testemunho não tem retirar: cancela-se o envio", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1)] }));
    await abrir();
    expect(screen.queryByRole("button", { name: /^Retirar/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancelar envio" })).toBeInTheDocument();
  });

  it("envio cancelado mostra o motivo, sem botão e sem guia", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [], cancelamento: { em: "2026-01-21T12:00:00Z", por: "Bia", motivo: "Laboratório errado" } }));
    await abrir();
    expect(screen.getByText("Laboratório errado")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link", { name: "Imprimir guia" })).toBeNull();
  });

  it("id inválido, envio que a sessão não vê e quem só é laboratório: não encontrado", async () => {
    await expect(abrir("x")).rejects.toThrow("NAO_ENCONTRADA");
    h.ler.mockResolvedValue({ ok: true, envio: null });
    await expect(abrir()).rejects.toThrow("NAO_ENCONTRADA");
    h.ler.mockClear();
    h.soLab.mockResolvedValue(true);
    await expect(abrir()).rejects.toThrow("NAO_ENCONTRADA");
    expect(h.ler).not.toHaveBeenCalled();
  });

  it("leitura que falha diz que falhou", async () => {
    h.ler.mockResolvedValue({ ok: false, error: "Atualize a página." });
    await abrir();
    expect(screen.getByText("Não foi possível carregar o envio")).toBeInTheDocument();
  });
});
