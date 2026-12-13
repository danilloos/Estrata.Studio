import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TrilhaAssuncoes } from "../TrilhaAssuncoes";
import type { AssuncaoLinha } from "@/lib/platform/schema";

const AGORA = Date.parse("2026-12-02T12:00:00Z");
const base: AssuncaoLinha = {
  id: "a1", masterNome: "Ana Master", tenantId: "t1", tenantNome: "Concessionária Exemplo", motivoTipo: "investigacao_erro",
  motivoTexto: "lote 12", inicio: "2026-12-02T11:00:00Z", ultimoAcesso: "2026-12-02T11:30:00Z", fim: null, fimTipo: null,
};

describe("TrilhaAssuncoes (T-262)", () => {
  it("mostra quem, motivo e o fim gravado", () => {
    render(<TrilhaAssuncoes titulo="T" descricao="D" agoraMs={AGORA}
      linhas={[{ ...base, fim: "2026-12-02T11:40:00Z", fimTipo: "voltou" }]} />);
    expect(screen.getByText("Ana Master")).toBeInTheDocument();
    expect(screen.getByText("Investigação de erro: lote 12")).toBeInTheDocument();
    expect(screen.getByText("Voltou ao cliente de origem")).toBeInTheDocument();
  });
  it("sem fim e acesso antigo: fim por expiração da sessão; coluna do cliente só para Master", () => {
    render(<TrilhaAssuncoes titulo="T" descricao="D" agoraMs={AGORA + 3 * 3600_000} mostrarCliente linhas={[base]} />);
    expect(screen.getByText("Fim por expiração da sessão")).toBeInTheDocument();
    expect(screen.getByText("Concessionária Exemplo")).toBeInTheDocument();
  });
  it("sem linhas", () => {
    render(<TrilhaAssuncoes titulo="T" descricao="D" agoraMs={AGORA} linhas={[]} />);
    expect(screen.getByText("Nenhum acesso registrado.")).toBeInTheDocument();
  });
});
