import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import {
  CSS_ETIQUETA,
  EtiquetaTestemunho,
  FolhaEtiquetas,
  MARGEM_ETIQUETA_MM,
  MARGEM_EXTRA_QR_MM,
  QR_MARGEM_MM,
  QR_MM,
} from "../EtiquetaTestemunho";
import { etiquetaCadastrada, etiquetaReservada } from "@/lib/testemunho/etiqueta";

const ORIGEM = { concessionaria: "Concessionária Exemplo", rodovias: ["BR-101/ES", "BR-262/ES"] };

describe("EtiquetaTestemunho", () => {
  it("identifica a concessionária e traz as rodovias para marcar", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CP-0012", ORIGEM)} />);
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    const r = screen.getByTestId("etiqueta-rodovia");
    expect(within(r).getAllByTestId("etiqueta-rodovia-opcao").map((o) => o.textContent)).toEqual(["BR-101/ES", "BR-262/ES"]);
  });

  it("rodovia única sai impressa; sem malha, linha em branco com o rótulo", () => {
    const { rerender } = render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CP-0012", { ...ORIGEM, rodovias: ["BR-101/ES"] })} />);
    expect(screen.getByTestId("etiqueta-rodovia")).toHaveTextContent("BR-101/ES");
    expect(screen.queryByTestId("etiqueta-rodovia-opcao")).toBeNull();
    rerender(<EtiquetaTestemunho etiqueta={etiquetaReservada("CP-0012", { concessionaria: null, rodovias: [] })} />);
    expect(screen.getByText("Rodovia")).toBeInTheDocument();
    expect(screen.getByTestId("etiqueta-rodovia")).toHaveAttribute("data-vazio", "true");
    expect(screen.queryByTestId("etiqueta-concessionaria")).toBeNull();
  });

  it("reservada: QR só com o código, código em letras, campos de campo em branco e espaço do código do aparelho", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CP-0012", ORIGEM)} />);
    const e = screen.getByTestId("etiqueta-testemunho");
    expect(within(e).getByTestId("qr-code")).toHaveAttribute("data-qr-value", "CP-0012");
    expect(within(e).getByText("CP-0012")).toBeInTheDocument();
    for (const campo of ["km", "sentido", "faixa", "data"]) {
      expect(within(e).getByTestId(`etiqueta-${campo}`)).toHaveAttribute("data-vazio", "true");
      expect(within(e).getByTestId(`etiqueta-${campo}`)).toHaveTextContent("");
    }
    expect(within(e).getByText(/cód\. do aparelho/i)).toBeInTheDocument();
  });

  it("cadastrada: sai preenchida", () => {
    render(
      <EtiquetaTestemunho
        etiqueta={etiquetaCadastrada({
          codigo: "CP-0012",
          concessionaria: "Concessionária Exemplo",
          rodovia: "BR-262/ES",
          km: 10.25,
          pav_sentido: "crescente",
          pav_faixa: "faixa_3",
          data: "2026-12-20",
        })}
      />,
    );
    const e = screen.getByTestId("etiqueta-testemunho");
    expect(within(e).getByTestId("etiqueta-rodovia")).toHaveTextContent("BR-262/ES");
    expect(within(e).getByTestId("etiqueta-km")).toHaveTextContent("10+250");
    expect(within(e).getByTestId("etiqueta-sentido")).toHaveTextContent("Crescente");
    expect(within(e).getByTestId("etiqueta-faixa")).toHaveTextContent("Faixa 3");
    expect(within(e).getByTestId("etiqueta-data")).toHaveTextContent("20/12/2026");
    expect(within(e).getByTestId("etiqueta-km")).not.toHaveAttribute("data-vazio");
  });
});

describe("FolhaEtiquetas", () => {
  it("uma etiqueta por código", () => {
    render(<FolhaEtiquetas etiquetas={["CP-0001", "CP-0002", "CP-0003"].map((c) => etiquetaReservada(c, ORIGEM))} />);
    expect(screen.getAllByTestId("etiqueta-testemunho")).toHaveLength(3);
  });

  it("QR de 17,5 mm com margem branca de 4 módulos nos quatro lados, contando a margem da etiqueta (a peça é escura)", () => {
    expect(QR_MM).toBe(17.5);
    // Versão 1 (21 módulos) é a maior que um código curto usa: o módulo mais largo exige a margem mais larga.
    const quatroModulos = (4 * QR_MM) / 21;
    expect(QR_MARGEM_MM).toBeGreaterThanOrEqual(quatroModulos);
    expect(CSS_ETIQUETA).toContain(`width: ${QR_MM}mm`);
    // Margem da etiqueta (padding) + margem extra do QR nos lados de fora; entre QR e texto, a margem inteira.
    expect(MARGEM_ETIQUETA_MM + MARGEM_EXTRA_QR_MM).toBeGreaterThanOrEqual(quatroModulos);
  });

  it("o CSS de impressão fixa a página em 60 × 40 mm sem margem, uma etiqueta por página", () => {
    expect(CSS_ETIQUETA).toMatch(/@page\s*\{\s*size:\s*60mm 40mm;\s*margin:\s*0;?\s*\}/);
    expect(CSS_ETIQUETA).toMatch(/width:\s*60mm/);
    expect(CSS_ETIQUETA).toMatch(/height:\s*40mm/);
    expect(CSS_ETIQUETA).toMatch(/break-after:\s*page/);
  });

  it("impressão: enquanto o globals.css esconde `body *`, a folha reexibe .etq-pagina e esconde só a barra", () => {
    const globais = readFileSync(resolve(__dirname, "../../../app/globals.css"), "utf8");
    const escondeTudo = /@media print\s*\{[^}]*body \*\s*\{[^}]*visibility:\s*hidden/.test(globais);
    if (!escondeTudo) return; // regra global sumiu: nada a reexibir
    expect(CSS_ETIQUETA).toMatch(/\.etq-pagina,\s*\.etq-pagina \*\s*\{\s*visibility:\s*visible/);
    expect(CSS_ETIQUETA).toMatch(/\.nao-imprime[^{]*\{[^}]*visibility:\s*hidden/);
  });
});
