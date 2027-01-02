import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/** Página /pavimento/[id]/importar: quem só consulta recebe o aviso e nenhum controle de importar. */
const h = vi.hoisted(() => ({ campanha: null as unknown, pode: true, falha: false, consultas: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  podeEscreverConcessao: async () => h.pode,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.",
}));
vi.mock("@/lib/pavimento/monitoracao/queries", () => ({
  getCampanha: async () => {
    h.consultas();
    if (h.falha) throw new Error("getCampanha");
    return h.campanha;
  },
}));
vi.mock("@/lib/pavimento/monitoracao/actions", () => ({ analisarCargaAction: vi.fn(), gravarCargaAction: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ImportarPagina from "../[id]/importar/page";

const ID = "00000000-0000-0000-0000-0000000000c1";
const CAMPANHA = { id: ID, projeto_id: "p1", nome: "Campanha de verão" };

const abrir = async () => render(await ImportarPagina({ params: Promise.resolve({ id: ID }) }));

beforeEach(() => {
  h.campanha = CAMPANHA;
  h.pode = true;
  h.falha = false;
});

describe("página /pavimento/[id]/importar", () => {
  it("quem escreve vê o envio do arquivo, a referência com SNV marcado e os dois downloads", async () => {
    const { container } = await abrir();
    expect(screen.getByRole("heading", { level: 1, name: /importar leituras/i })).toBeInTheDocument();
    expect(container.querySelector("input[type=file]")).not.toBeNull();
    expect(screen.getByRole("radio", { name: /^SNV/ })).toBeChecked();
    expect(screen.getByRole("link", { name: /baixar planilha-modelo/i })).toHaveAttribute("href", "/modelos/modelo-monitoracao-pavimento.xlsx");
    expect(screen.getByRole("link", { name: /baixar manual para terceiros/i })).toHaveAttribute("href", "/modelos/manual-monitoracao-pavimento.pdf");
    expect(screen.getByRole("link", { name: /campanha de verão/i })).toHaveAttribute("href", `/pavimento/${ID}`);
  });

  it("leitor: aviso de só consulta, sem campo de arquivo", async () => {
    h.pode = false;
    const { container } = await abrir();
    expect(screen.getByText(/só de consulta/i)).toBeInTheDocument();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("erro de leitura da campanha mostra o estado de erro", async () => {
    h.falha = true;
    await abrir();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler/i);
  });

  it("id que não é UUID vira página não encontrada, sem consultar o banco", async () => {
    h.consultas.mockReset();
    await expect(ImportarPagina({ params: Promise.resolve({ id: "abc" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.consultas).not.toHaveBeenCalled();
  });

  it("campanha que não existe vira página não encontrada", async () => {
    h.campanha = null;
    await expect(abrir()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
