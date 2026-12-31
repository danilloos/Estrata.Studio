import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { etiquetaEquipamento } from "@/lib/equipamento/etiqueta";
import { parseEquipamentoIdentifier } from "@/lib/equipamento/identifier";
import { EtiquetaEquipamento } from "../EtiquetaEquipamento";

const ID = "11111111-1111-4111-8111-111111111111";
const EQUIPAMENTO = { id: ID, codigo: "EQ-000001", descricao: "Prensa Marshall", marca: "Solotest", numero_certificado: "RBC 123/26", data_calibracao: "2026-03-10", data_validade: "2027-03-10" };
const dados = (extra: Partial<typeof EQUIPAMENTO> | Record<string, null> = {}) =>
  etiquetaEquipamento({ equipamento: { ...EQUIPAMENTO, ...extra }, concessionaria: "Concessionária Exemplo", urlBase: "https://exemplo.test" });

describe("EtiquetaEquipamento", () => {
  it("60 × 40 mm: concessionária, validade da calibração em destaque, descrição, marca e certificado", () => {
    render(<EtiquetaEquipamento etiqueta={dados()} />);
    expect(screen.getByTestId("etiqueta-equipamento")).toHaveClass("etq", "etq-c");
    expect(screen.getByTestId("etiqueta-codigo")).toHaveTextContent("EQ-000001");
    expect(screen.getByTestId("etiqueta-tipo")).toHaveTextContent("Equipamento");
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    expect(screen.getByTestId("etiqueta-validade")).toHaveTextContent("10/03/2027");
    expect(screen.getByTestId("etiqueta-calibracao")).toHaveTextContent("10/03/2026");
    expect(screen.getByTestId("etiqueta-certificado")).toHaveTextContent("RBC 123/26");
    expect(screen.getByTestId("etiqueta-descricao")).toHaveTextContent("Prensa Marshall");
    expect(screen.getByTestId("etiqueta-marca-equipamento")).toHaveTextContent("Solotest");
  });

  it("sem calibração cadastrada: linhas para escrever à mão, nunca uma data inventada", () => {
    render(<EtiquetaEquipamento etiqueta={dados({ data_calibracao: null, data_validade: null, numero_certificado: null, marca: null })} />);
    for (const id of ["validade", "calibracao", "certificado"]) expect(screen.getByTestId(`etiqueta-${id}`)).toHaveAttribute("data-vazio", "true");
    expect(screen.queryByTestId("etiqueta-marca-equipamento")).toBeNull();
  });

  it("o QR continua o endereço que o leitor do campo já entende", () => {
    render(<EtiquetaEquipamento etiqueta={dados()} />);
    const qr = screen.getByTestId("qr-code").getAttribute("data-qr-value")!;
    expect(qr).toBe(`https://exemplo.test/equipamentos/${ID}`);
    expect(parseEquipamentoIdentifier(qr)?.id).toBe(ID);
  });
});
