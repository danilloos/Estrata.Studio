import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ServicosTabela, type ServicoLinha } from "../ServicosTabela";

const SERVICO: ServicoLinha = {
  id: "s1",
  codigo: "S-01",
  aditivo: null,
  descricao: "Serviço de teste",
  unidade: "m2",
  quantidade: 10,
  preco: 12.5,
  data_base: "2027-06-01",
  precos: [{ data_base: "2027-06-01", preco: 12.5 }],
};

describe("ServicosTabela: preço negado e preço ausente são coisas diferentes", () => {
  it('preço negado mostra "sem acesso ao valor"; serviço sem preço mostra "sem preço"', () => {
    const { unmount } = render(<ServicosTabela servicos={[SERVICO, { ...SERVICO, id: "s2", codigo: "S-02", preco: null, data_base: null, precos: [] }]} podeVer={false} />);
    const negado = screen.getAllByText("sem acesso ao valor");
    expect(negado.length).toBeGreaterThan(0);
    expect(screen.queryByText("sem preço")).toBeNull();
    expect(screen.queryByText(/12,50/)).toBeNull();
    unmount();

    render(<ServicosTabela servicos={[SERVICO, { ...SERVICO, id: "s2", codigo: "S-02", preco: null, data_base: null, precos: [] }]} podeVer />);
    expect(within(screen.getByRole("row", { name: /S-02/ })).getByText("sem preço")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /S-01/ })).getByText("R$ 12,50")).toBeInTheDocument();
    expect(screen.queryByText("sem acesso ao valor")).toBeNull();
  });

  it("sem acesso ao valor o histórico de preços também some", () => {
    render(<ServicosTabela servicos={[SERVICO]} podeVer={false} />);
    expect(screen.queryByRole("list", { name: /histórico de preços/i })).toBeNull();
  });
});
