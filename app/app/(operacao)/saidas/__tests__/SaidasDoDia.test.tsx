import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SaidasDoDia } from "../SaidasDoDia";
import type { SaidaRow } from "@/lib/carga/schema";

const base: SaidaRow = {
  id: "s1", codigo: "2345-678X", status: "emitida", dataHora: "2026-12-01T13:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaC: 160, ticketBalanca: "TK", obraId: "o1", obraNome: "Obra", rodovia: "BR-116", km: 410, sentido: "norte",
  faixa: "faixa_a", termometroId: "t1", kmForaTrecho: false, pesoAcimaCapacidade: false, empreiteiraNaoHabilitada: false,
  temperaturaMinC: 155, temperaturaMaxC: 165, retencaoDestino: null, retencaoEncerrada: false,
  localizacao: "conforme", localizacaoImprecisa: false,
  origem: "online", conferenciaStatus: null, conferenciaMotivos: [], fotosPendentes: false,
};

describe("SaidasDoDia", () => {
  it("só as do dia de Brasília, com código, status e link para o ticket", () => {
    const saidas = [
      base,
      { ...base, id: "s2", codigo: "ABCD-EFGZ", status: "retida" as const, dataHora: "2026-12-01T02:30:00Z" }, // 30/11 em Brasília
    ];
    render(<SaidasDoDia saidas={saidas} usinaId="u1" loteId="l1" agora={new Date("2026-12-01T15:00:00Z")} />);
    expect(screen.getByText("2345-678X")).toBeInTheDocument();
    expect(screen.queryByText("ABCD-EFGZ")).toBeNull();
    expect(screen.getByText("Emitida")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/saidas?usina=u1&lote=l1&ticket=s1");
    expect(screen.queryByTestId("selos-localizacao")).toBeNull();
  });

  it("4b: a saída mostra o selo de localização", () => {
    render(<SaidasDoDia saidas={[{ ...base, localizacao: "sem_gps" }]} usinaId="u1" loteId="l1" agora={new Date("2026-12-01T15:00:00Z")} />);
    expect(screen.getByTestId("selos-localizacao")).toHaveTextContent("Sem localização");
  });
});
