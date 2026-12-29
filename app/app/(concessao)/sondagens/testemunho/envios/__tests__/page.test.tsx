import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ ler: vi.fn(), pode: vi.fn(), soLab: vi.fn(), recebe: vi.fn(), ciencia: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NAO_ENCONTRADA");
  },
  redirect: (para: string) => {
    throw new Error(`REDIRECIONA ${para}`);
  },
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }), podeCancelarRemessa: h.pode, podeReceberRemessa: h.recebe, ehSoLaboratorio: h.soLab }));
vi.mock("@/lib/testemunho/envio", () => ({ lerEnvio: h.ler }));
vi.mock("@/app/(operacao)/sondagens/testemunho/envios/actions", () => ({ retirarDoEnvioAction: vi.fn(), cancelarEnvioAction: vi.fn() }));
vi.mock("@/app/(operacao)/recebimento/actions", () => ({ darCienciaAction: h.ciencia, decidirPecaAction: vi.fn() }));

import EnvioTestemunhoPage from "../[id]/page";

const ID = "00000000-0000-4000-8000-0000000000f1";
const abrir = async (id: string = ID) => render(await EnvioTestemunhoPage({ params: Promise.resolve({ id }) }));
const t = (n: number, situacao?: string, visto: object | null = null, decisao: object | null = null) => ({
  sondagemId: `s${n}`, codigo: `CPA-000${n}`, local: "BR-999/BA, km 410+050", letras: ["A"], caixa: "Caixa 1",
  registros: situacao ? [{ id: `r${n}`, situacao, porQr: situacao === "nao_chegou" ? null : true, observacao: null, fotoUrl: null, motivoCorrecao: null, por: "Lia", em: "2026-01-21T12:00:00Z", visto, decisao }] : [],
});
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
  h.recebe.mockResolvedValue(false);
  h.ciencia.mockResolvedValue({ ok: true });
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

  it("id inválido, envio que a sessão não vê: não encontrado; quem só é laboratório vai para a conferência", async () => {
    await expect(abrir("x")).rejects.toThrow("NAO_ENCONTRADA");
    h.ler.mockResolvedValue({ ok: true, envio: null });
    await expect(abrir()).rejects.toThrow("NAO_ENCONTRADA");
    h.ler.mockClear();
    h.soLab.mockResolvedValue(true);
    await expect(abrir()).rejects.toThrow(`REDIRECIONA /recebimento/${ID}`);
    expect(h.ler).not.toHaveBeenCalled();
  });

  it("envio que o laboratório começou a receber não se cancela; só a peça que não chegou se retira", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1, "integra"), t(2, "nao_chegou"), t(3)] }));
    await abrir();
    expect(screen.queryByRole("button", { name: "Cancelar envio" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Retirar CPA-0001 do envio" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Retirar CPA-0003 do envio" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retirar CPA-0002 do envio" })).toBeInTheDocument();
    expect(screen.getByText(/1 de 3/)).toBeInTheDocument();
  });

  it("nada chegou ainda: cancelar e retirar continuam", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1, "nao_chegou"), t(2)] }));
    await abrir();
    expect(screen.getByRole("button", { name: "Cancelar envio" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Retirar/ })).toHaveLength(2);
  });

  it("peça danificada pede a decisão do gestor, mesmo com ciência dada; decidida, mostra a decisão e deixa mudar", async () => {
    const visto = { por: "Ana", em: "2026-01-22T12:00:00Z" };
    const decisao = { tipo: "nova_extracao", motivo: "Base perdida", por: "Ana", em: "2026-01-22T12:00:00Z" };
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1, "quebrada"), t(2, "trincada", visto), t(3, "desagregada", visto, decisao)] }));
    const { unmount } = await abrir();
    expect(screen.getByRole("button", { name: "Decidir sobre CPA-0001" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decidir sobre CPA-0002" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mudar decisão sobre CPA-0003" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Dar ciência/ })).toBeNull();
    expect(screen.getAllByText(/^Ciência de/)).toHaveLength(1);
    expect(screen.getByText(/Decisão do gestor: Pedir nova extração/)).toBeInTheDocument();
    expect(screen.getByText(/Base perdida/)).toBeInTheDocument();
    unmount();
    h.pode.mockResolvedValue(false);
    await abrir();
    expect(screen.queryByRole("button", { name: /decis|Decidir/i })).toBeNull();
    expect(screen.getByText(/Decisão do gestor: Pedir nova extração/)).toBeInTheDocument();
  });

  it("gestor dá ciência da peça que não chegou; a íntegra e a já vista não pedem", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1, "integra"), t(2, "nao_chegou"), t(3, "nao_chegou", { por: "Ana", em: "2026-01-22T12:00:00Z" })] }));
    await abrir();
    expect(screen.getAllByRole("button", { name: /^Dar ciência/ })).toHaveLength(1);
    expect(screen.getByText(/Ciência de Ana/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dar ciência de CPA-0002" }));
    await waitFor(() => expect(h.ciencia).toHaveBeenCalledWith(ID, "r2"));
  });

  it("recusa da ciência aparece; quem não é gestor não vê o botão", async () => {
    h.ler.mockResolvedValue(envio({ testemunhos: [t(1, "nao_chegou"), t(2)] }));
    h.ciencia.mockResolvedValue({ ok: false, error: "Tente de novo." });
    const { unmount } = await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Dar ciência de CPA-0001" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tente de novo.");
    unmount();
    h.pode.mockResolvedValue(false);
    await abrir();
    expect(screen.queryByRole("button", { name: /^Dar ciência/ })).toBeNull();
  });

  it("quem pode receber tem o caminho para a conferência", async () => {
    h.recebe.mockResolvedValue(true);
    await abrir();
    expect(screen.getByRole("link", { name: "Conferir recebimento" })).toHaveAttribute("href", `/recebimento/${ID}`);
  });

  it("leitura que falha diz que falhou", async () => {
    h.ler.mockResolvedValue({ ok: false, error: "Atualize a página." });
    await abrir();
    expect(screen.getByText("Não foi possível carregar o envio")).toBeInTheDocument();
  });
});
