import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ alterar: vi.fn(), refresh: vi.fn() }));
vi.mock("../actions", () => ({ alterarHomologacaoLiganteAction: h.alterar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

import { FornecedorListagem } from "../FornecedorListagem";
import type { FornecedorListRow } from "@/lib/fornecedor/schema";

const linha = (id: string, homologado: boolean): FornecedorListRow => ({
  id,
  nome: `Fornecedor ${id}`,
  cnpj: "11222333000181",
  razao_social: null,
  situacao_cadastral: null,
  municipio: null,
  uf: null,
  ativo: true,
  homologado_ligante: homologado,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.alterar.mockResolvedValue({ ok: true });
});

describe("FornecedorListagem: homologação", () => {
  it("mostra Sim e Não na coluna", () => {
    render(<FornecedorListagem rows={[linha("a", true), linha("b", false)]} podeAdministrar={false} />);
    const celulas = screen.getAllByTestId("fornecedor-homologado").map((c) => c.textContent);
    expect(celulas).toEqual(["Sim", "Não"]);
  });

  it("o botão de homologar só aparece para o administrador", () => {
    const { unmount } = render(<FornecedorListagem rows={[linha("a", false)]} podeAdministrar={false} />);
    expect(screen.queryByTestId("fornecedor-homologar")).toBeNull();
    unmount();
    render(<FornecedorListagem rows={[linha("a", false)]} podeAdministrar />);
    expect(screen.getByTestId("fornecedor-homologar")).toHaveTextContent("Homologar");
  });

  it("homologar chama a action sem confirmação", async () => {
    render(<FornecedorListagem rows={[linha("a", false)]} podeAdministrar />);
    fireEvent.click(screen.getByTestId("fornecedor-homologar"));
    await waitFor(() => expect(h.alterar).toHaveBeenCalledWith("a", true));
  });

  it("retirar homologação pede confirmação e só então chama a action", async () => {
    render(<FornecedorListagem rows={[linha("a", true)]} podeAdministrar />);
    const botao = screen.getByTestId("fornecedor-homologar");
    expect(botao).toHaveTextContent("Retirar homologação");
    fireEvent.click(botao);
    expect(h.alterar).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Sem homologação, o fornecedor não recebe pedido de ligante e a nota dele não é gravada, nem nos pedidos já abertos."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar retirada" }));
    await waitFor(() => expect(h.alterar).toHaveBeenCalledWith("a", false));
  });
});
