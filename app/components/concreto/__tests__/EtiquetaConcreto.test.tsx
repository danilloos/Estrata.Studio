import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { CSS_ETIQUETA_CONCRETO, EtiquetaConcreto, FolhaEtiquetasConcreto } from "../EtiquetaConcreto";
import { etiquetaCilindro } from "@/lib/domain/concreto/moldagem";

const MOLDAGEM = {
  id: "11111111-1111-4111-8111-111111111111",
  codigo: "CPC-0001",
  peca_concretada: "Laje do bloco B",
  data_moldagem: "2026-03-10",
  fck_mpa: 30,
  nota_fiscal: "NF 4521",
};

const dados = (extra: Partial<Parameters<typeof etiquetaCilindro>[0]> = {}, numero = 1) =>
  etiquetaCilindro({
    moldagem: MOLDAGEM,
    cilindro: { numero, idade_prevista_dias: 28, data_prevista_rompimento: "2026-04-07" },
    concessionaria: "Concessionária Exemplo",
    obra: "Obra Exemplo",
    urlBase: "https://exemplo.test",
    ...extra,
  });

describe("EtiquetaConcreto", () => {
  it("diz 'Concreto moldado' junto ao código, e mostra os campos pedidos", () => {
    render(<EtiquetaConcreto etiqueta={dados()} />);
    const e = screen.getByTestId("etiqueta-concreto");
    expect(within(e).getByTestId("etiqueta-tipo")).toHaveTextContent("Concreto moldado");
    expect(within(e).getByTestId("etiqueta-codigo")).toHaveTextContent("CPC-0001-1");
    expect(within(e).getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    expect(within(e).getByTestId("etiqueta-moldagem")).toHaveTextContent("10/03/2026");
    expect(within(e).getByTestId("etiqueta-idade")).toHaveTextContent("28 dias");
    expect(within(e).getByTestId("etiqueta-rompe")).toHaveTextContent("07/04/2026");
    expect(within(e).getByTestId("etiqueta-fck")).toHaveTextContent("30 MPa");
    expect(within(e).getByTestId("etiqueta-obra")).toHaveTextContent("Obra Exemplo");
    expect(within(e).getByTestId("etiqueta-peca")).toHaveTextContent("Laje do bloco B");
    expect(within(e).getByTestId("etiqueta-nf")).toHaveTextContent("NF 4521");
  });

  it("o QR abre a moldagem no cilindro", () => {
    render(<EtiquetaConcreto etiqueta={dados({}, 2)} />);
    expect(screen.getByTestId("qr-code")).toHaveAttribute(
      "data-qr-value",
      "https://exemplo.test/concreto/11111111-1111-4111-8111-111111111111#cilindro-2"
    );
  });

  it("sem nota fiscal, sem concessionária ou sem obra, a linha não sai", () => {
    render(
      <EtiquetaConcreto
        etiqueta={dados({ concessionaria: null, obra: null, moldagem: { ...MOLDAGEM, nota_fiscal: null } })}
      />
    );
    expect(screen.queryByTestId("etiqueta-nf")).toBeNull();
    expect(screen.queryByTestId("etiqueta-concessionaria")).toBeNull();
    expect(screen.queryByTestId("etiqueta-obra")).toBeNull();
  });

  it("só obra e peça cortam com reticências; código, datas, idade e fck nunca", () => {
    expect(CSS_ETIQUETA_CONCRETO).toMatch(/\.etq-c-corta\s*\{[^}]*text-overflow:\s*ellipsis/);
    render(<EtiquetaConcreto etiqueta={dados()} />);
    const corta = (id: string) => screen.getByTestId(id).classList.contains("etq-c-corta");
    expect(corta("etiqueta-obra")).toBe(true);
    expect(corta("etiqueta-peca")).toBe(true);
    for (const id of ["etiqueta-codigo", "etiqueta-moldagem", "etiqueta-idade", "etiqueta-rompe", "etiqueta-fck"]) {
      expect(corta(id), id).toBe(false);
    }
  });
});

describe("FolhaEtiquetasConcreto", () => {
  it("sai uma etiqueta por cilindro, na ordem recebida", () => {
    render(<FolhaEtiquetasConcreto etiquetas={[dados({}, 1), dados({}, 2)]} />);
    expect(screen.getAllByTestId("etiqueta-concreto")).toHaveLength(2);
    expect(screen.getAllByTestId("etiqueta-codigo").map((n) => n.textContent)).toEqual(["CPC-0001-1", "CPC-0001-2"]);
  });
});
