import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ soLab: vi.fn(), contexto: vi.fn(), listar: vi.fn(), ligado: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }), ehSoLaboratorio: h.soLab, getActiveObraContext: h.contexto }));
vi.mock("@/lib/testemunho/envio", () => ({ listarEnvios: h.listar }));
vi.mock("@/lib/testemunho/recebimento", () => ({ laboratorioLigado: h.ligado }));

vi.mock("@/lib/cadastro/pendentes", () => ({
  cadastrosPendentes: async () => [{ tipo: "pessoa_sem_laboratorio", itens: [], posso_resolver: false, resolvem: ["Ana"] }],
}));

import RecebimentoPage from "../page";

const envio = (extra = {}) => ({
  id: "e1", codigo: "G-0001", dataEnvio: "2026-01-20", laboratorio: null, transportadoPor: "João",
  testemunhos: 3, caixas: 1, cancelado: false, situacao: "em_recebimento", conferidos: 1, avisos: 0, ...extra,
});
const abrir = async () => render(await RecebimentoPage());

beforeEach(() => {
  vi.clearAllMocks();
  h.soLab.mockResolvedValue(true);
  h.contexto.mockResolvedValue({ projetoId: "p1" });
  h.listar.mockResolvedValue({ ok: true, envios: [envio()] });
  h.ligado.mockResolvedValue(true);
});

describe("/recebimento", () => {
  it("laboratório vê todos os envios destinados a ele, sem obra, com o andamento e o caminho para conferir", async () => {
    await abrir();
    expect(h.listar).toHaveBeenCalledWith(null);
    expect(screen.getByRole("link", { name: /G-0001/ })).toHaveAttribute("href", "/recebimento/e1");
    expect(screen.getByText(/1 de 3/)).toBeInTheDocument();
  });

  it("escritório vê os da concessão da obra ativa", async () => {
    h.soLab.mockResolvedValue(false);
    await abrir();
    expect(h.listar).toHaveBeenCalledWith("p1");
  });

  it("usuário do laboratório sem laboratório ligado lê o que fazer", async () => {
    h.listar.mockResolvedValue({ ok: true, envios: [] });
    h.ligado.mockResolvedValue(false);
    await abrir();
    expect(screen.getByText(/administrador/i)).toBeInTheDocument();
    expect(screen.getByText("Quem resolve: Ana.")).toBeInTheDocument();
  });

  it("ligado e sem envio: vazio normal; leitura que falha é erro", async () => {
    h.listar.mockResolvedValue({ ok: true, envios: [] });
    await abrir();
    expect(screen.getByText("Nenhum envio para receber")).toBeInTheDocument();
    h.listar.mockResolvedValue({ ok: false, error: "Falhou" });
    await abrir();
    expect(screen.getByText("Falhou")).toBeInTheDocument();
  });

  it("separa o que falta conferir do que já foi recebido; o cancelado não aparece para receber", async () => {
    h.listar.mockResolvedValue({ ok: true, envios: [envio(), envio({ id: "e2", codigo: "G-0002", situacao: "recebido", conferidos: 3 }), envio({ id: "e3", codigo: "G-0003", situacao: "cancelado", cancelado: true })] });
    await abrir();
    expect(screen.getByRole("region", { name: "A conferir" })).toHaveTextContent("G-0001");
    expect(screen.getByRole("region", { name: "Encerrados" })).toHaveTextContent("G-0002");
    expect(screen.getByRole("region", { name: "Encerrados" })).toHaveTextContent("G-0003");
  });

  it("envio com peça que não chegou fica à parte, não nos encerrados: ela ainda pode ser recebida", async () => {
    h.listar.mockResolvedValue({ ok: true, envios: [envio({ situacao: "recebido_com_falta", conferidos: 2 }), envio({ id: "e2", codigo: "G-0002", situacao: "nao_chegou", conferidos: 0 })] });
    await abrir();
    const falta = screen.getByRole("region", { name: "Falta chegar testemunho" });
    expect(falta).toHaveTextContent("G-0001");
    expect(falta).toHaveTextContent("G-0002");
    expect(screen.queryByRole("region", { name: "Encerrados" })).toBeNull();
  });
});
