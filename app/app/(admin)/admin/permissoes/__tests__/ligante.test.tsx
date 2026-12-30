import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ROLE_LABEL, USER_ROLES } from "@/lib/admin/schema";
import AdminPermissoesPage from "../page";

/** Conta de ligante (0249 a 0251): as linhas da matriz espelham `pode_receber_ligante`, `pode_gerir_ligante` e o despacho. */
function marcadosDa(nome: RegExp): string[] {
  render(<AdminPermissoesPage />);
  const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
  const m = within(screen.getByRole("row", { name: nome }))
    .getAllByRole("cell")
    .slice(1)
    .map((c) => (within(c).queryByRole("img", { name: "permitido" }) ? "✓" : "—"));
  return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
}

describe("/admin/permissoes: conta de ligante", () => {
  it("ver a conta: gestão, operador, fiscal da usina e visualizador", () => {
    expect(marcadosDa(/ver a conta de ligante/i)).toEqual(["admin", "fiscal_usina", "gestor", "leitor", "operador", "owner"]);
  });

  it("pedir, encerrar, cancelar entrega, corrigir ou anular chegada e definir o mínimo: só a gestão", () => {
    expect(marcadosDa(/pedir ligante, encerrar pedido/i)).toEqual(["admin", "gestor", "owner"]);
  });

  it("marcar a caminho: gestão e operador, não o fiscal da usina", () => {
    expect(marcadosDa(/marcar caminhão de ligante a caminho/i)).toEqual(["admin", "gestor", "operador", "owner"]);
  });

  it("a primeira medição e a anulação da saída direta: só a gestão", () => {
    expect(marcadosDa(/abrir a conta de ligante/i)).toEqual(["admin", "gestor", "owner"]);
  });

  it("decidir a diferença da medição e anular medição: só a gestão", () => {
    expect(marcadosDa(/decidir a diferença da medição/i)).toEqual(["admin", "gestor", "owner"]);
  });

  it("medir o tanque e registrar saída direta: gestão, operador e fiscal da usina", () => {
    expect(marcadosDa(/registrar medição do tanque/i)).toEqual(["admin", "fiscal_usina", "gestor", "operador", "owner"]);
  });

  it("confirmar a chegada: gestão, operador e fiscal da usina", () => {
    expect(marcadosDa(/confirmar a chegada do ligante/i)).toEqual(["admin", "fiscal_usina", "gestor", "operador", "owner"]);
  });
});
