import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { etiquetaAmostraJazida } from "@/lib/jazida_amostragem/etiqueta";
import { EtiquetaAmostraJazida } from "../EtiquetaAmostraJazida";

const ID = "11111111-1111-4111-8111-111111111111";
const AMOSTRA = { id: ID, codigo: "AM-000001", massa_kg: 65, numero_lacre: "L-01", finalidade: "contraprova", data_coleta: "2026-09-08", jazidaId: "j", jazida: "Jazida Exemplo", ponto: "PC-01" } as const;
const dados = (extra: object = {}) => etiquetaAmostraJazida({ amostra: { ...AMOSTRA, ...extra }, concessionaria: "Concessionária Exemplo", urlBase: "https://exemplo.test" });

describe("EtiquetaAmostraJazida", () => {
  it("contraprova: diz até quando guardar, com concessionária, jazida, ponto, lacre e quantidade", () => {
    render(<EtiquetaAmostraJazida etiqueta={dados()} />);
    expect(screen.getByTestId("etiqueta-tipo")).toHaveTextContent("Amostra de jazida");
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    expect(screen.getByText("Contraprova, guardar até")).toBeInTheDocument();
    expect(screen.getByTestId("etiqueta-finalidade")).toHaveTextContent("08/09/2027");
    expect(screen.getByTestId("etiqueta-lacre")).toHaveTextContent("L-01");
    expect(screen.getByTestId("etiqueta-quantidade")).toHaveTextContent("65 kg");
    expect(screen.getByTestId("etiqueta-jazida")).toHaveTextContent("Jazida Exemplo");
    expect(screen.getByTestId("etiqueta-ponto")).toHaveTextContent("PC-01");
    expect(screen.getByTestId("etiqueta-data")).toHaveTextContent("08/09/2026");
    expect(screen.getByTestId("qr-code")).toHaveAttribute("data-qr-value", `https://exemplo.test/amostras/${ID}`);
  });

  it("amostra para ensaio não tem data de guarda; o que falta vira linha para escrever", () => {
    render(<EtiquetaAmostraJazida etiqueta={dados({ finalidade: "ensaio", massa_kg: null, numero_lacre: null })} />);
    expect(screen.getByTestId("etiqueta-finalidade")).toHaveTextContent("Ensaio");
    expect(screen.queryByText(/guardar até/)).toBeNull();
    expect(screen.getByTestId("etiqueta-lacre")).toHaveAttribute("data-vazio", "true");
    expect(screen.getByTestId("etiqueta-quantidade")).toHaveAttribute("data-vazio", "true");
  });
});
