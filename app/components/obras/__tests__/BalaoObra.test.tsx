import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";
import { BalaoObra } from "../BalaoMapa";

const obra = (p: Partial<ObraEscolha>) => ({
  id: "o1", nome: "TH10 · Trevo completo · km 10,00", codigo: null, role: "gestor", situacao: "ativo",
  projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: "Interseção", tipo_chave: "intersecao", ...p,
}) as ObraEscolha;
const montar = (p: Partial<ObraEscolha>) =>
  render(<BalaoObra obra={obra(p)} fixada={false} entrando={null} onEntrar={vi.fn()} onFechar={vi.fn()} />);

describe("BalaoObra: tipo da obra", () => {
  it("mostra o tipo e o tipo detalhado", () => {
    montar({ tipo_detalhe: "Trevo completo" });
    expect(screen.getByText("Interseção: Trevo completo")).toBeInTheDocument();
  });
  it("sem detalhe, só o tipo", () => {
    montar({ tipo_detalhe: null });
    expect(screen.getByText("Interseção")).toBeInTheDocument();
  });
  it("detalhe igual ao tipo não se repete; sem tipo, só o detalhe", () => {
    montar({ tipo_detalhe: "Interseção" }).unmount();
    montar({ tipo_rotulo: null, tipo_detalhe: "Trevo completo" });
    expect(screen.getByText("Trevo completo")).toBeInTheDocument();
    expect(screen.queryByText(/Interseção: Interseção/)).toBeNull();
  });
});
