import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import {
  CSS_ETIQUETA,
  EtiquetaTestemunho,
  FolhaEtiquetas,
  QR_MARGEM_MM,
  QR_MM,
} from "../EtiquetaTestemunho";
import { etiquetaCadastrada, etiquetaReservada } from "@/lib/testemunho/etiqueta";
import { NOME_PRODUTO } from "@/lib/brand";
import { SIMBOLO_DENTRO, SIMBOLO_FORA } from "@/lib/marca_desenho";

const ORIGEM = { concessionaria: "Concessionária Exemplo", rodovias: ["BR-101/ES", "BR-262/ES"] };

describe("EtiquetaTestemunho", () => {
  it("identifica a concessionária e traz as rodovias para marcar", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", ORIGEM)} />);
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    const r = screen.getByTestId("etiqueta-rodovia");
    expect(within(r).getAllByTestId("etiqueta-rodovia-opcao").map((o) => o.textContent)).toEqual(["BR-101/ES", "BR-262/ES"]);
  });

  it("rodovia única sai impressa; sem malha, linha em branco com o rótulo", () => {
    const { rerender } = render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", { ...ORIGEM, rodovias: ["BR-101/ES"] })} />);
    expect(screen.getByTestId("etiqueta-rodovia")).toHaveTextContent("BR-101/ES");
    expect(screen.queryByTestId("etiqueta-rodovia-opcao")).toBeNull();
    rerender(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", { concessionaria: null, rodovias: [] })} />);
    expect(screen.getByText("Rodovia")).toBeInTheDocument();
    expect(screen.getByTestId("etiqueta-rodovia")).toHaveAttribute("data-vazio", "true");
    expect(screen.queryByTestId("etiqueta-concessionaria")).toBeNull();
  });

  it("reservada: QR só com o código, código em letras, campos de campo em branco e espaço do código do aparelho", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", ORIGEM)} />);
    const e = screen.getByTestId("etiqueta-testemunho");
    expect(within(e).getByTestId("qr-code")).toHaveAttribute("data-qr-value", "CPA-0012");
    expect(within(e).getByText("CPA-0012")).toBeInTheDocument();
    for (const campo of ["km", "sentido", "faixa", "data"]) {
      expect(within(e).getByTestId(`etiqueta-${campo}`)).toHaveAttribute("data-vazio", "true");
      expect(within(e).getByTestId(`etiqueta-${campo}`)).toHaveTextContent("");
    }
    expect(within(e).getByText(/cód\. do aparelho/i)).toBeInTheDocument();
  });

  it("diz que é testemunho de pista, junto ao código, para não se confundir com corpo de prova de concreto", () => {
    const { rerender } = render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", ORIGEM)} />);
    const tipo = screen.getByTestId("etiqueta-tipo");
    expect(tipo).toHaveTextContent("Testemunho de pista");
    // Mesma tarja do código.
    const tarja = screen.getByTestId("etiqueta-tarja");
    expect(tarja).toContainElement(tipo);
    expect(tarja).toContainElement(screen.getByText("CPA-0012"));
    rerender(<EtiquetaTestemunho etiqueta={etiquetaCadastrada({ codigo: "CP-0012", concessionaria: null, rodovia: null, km: null, pav_sentido: null, pav_faixa: null, data: null })} />);
    expect(screen.getByTestId("etiqueta-tipo")).toHaveTextContent("Testemunho de pista");
  });

  it("tarja cheia, que a impressora não descarta, com o símbolo do sistema em uma cor só, sem o nome", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-0012", ORIGEM)} />);
    const tarja = screen.getByTestId("etiqueta-tarja");
    expect(tarja).toHaveClass("etq-tarja-cheia");
    expect(CSS_ETIQUETA).toMatch(/\.etq-tarja-cheia\s*\{[^}]*print-color-adjust:\s*exact/);
    const marca = within(tarja).getByTestId("etiqueta-marca");
    const simbolo = within(marca).getByRole("img", { name: NOME_PRODUTO });
    expect([...simbolo.querySelectorAll("path")].map((p) => p.getAttribute("d"))).toEqual([SIMBOLO_FORA, SIMBOLO_DENTRO]);
    expect(simbolo).toHaveAttribute("fill", "currentColor");
    expect(CSS_ETIQUETA).toMatch(/\.etq-marca svg \{[^}]*height: 5mm/);
  });

  it("o código sai sempre com 5 mm, mesmo o mais longo", () => {
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-12345-A", ORIGEM)} />);
    expect(screen.getByTestId("etiqueta-codigo").className).toBe("etq-cod");
    expect(CSS_ETIQUETA).toMatch(/\.etq-cod \{[^}]*font-size: 5mm/);
  });

  it("pior caso: 4 rodovias para marcar e código CPA-12345-A saem inteiros na etiqueta", () => {
    const rodovias = ["BR-101/ES", "BR-262/ES", "BR-116/MG", "BR-040/MG"];
    render(<EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-12345-A", { concessionaria: "Concessionária Exemplo de Rodovias do Sertão", rodovias })} />);
    const e = screen.getByTestId("etiqueta-testemunho");
    expect(within(e).getByText("CPA-12345-A")).toBeInTheDocument();
    expect(within(e).getAllByTestId("etiqueta-rodovia-opcao")).toHaveLength(4);
    expect(within(e).getByTestId("etiqueta-tipo")).toHaveTextContent("Testemunho de pista");
  });

  it("cadastrada: sai preenchida", () => {
    render(
      <EtiquetaTestemunho
        etiqueta={etiquetaCadastrada({
          codigo: "CPA-0012",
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
    render(<FolhaEtiquetas etiquetas={["CPA-0001", "CP-0002", "CPA-0003"].map((c) => etiquetaReservada(c, ORIGEM))} />);
    expect(screen.getAllByTestId("etiqueta-testemunho")).toHaveLength(3);
  });

  it("QR de 17,5 mm com margem branca de 4 módulos nos quatro lados (a peça é escura)", () => {
    expect(QR_MM).toBe(17.5);
    // Versão 1 (21 módulos) é a maior que um código curto usa: o módulo mais largo exige a margem mais larga.
    const quatroModulos = (4 * QR_MM) / 21;
    expect(QR_MARGEM_MM).toBeGreaterThanOrEqual(quatroModulos);
    expect(CSS_ETIQUETA).toContain(`width: ${QR_MM}mm`);
    // Sem isto o QR encolhe quando o texto ao lado pede mais altura.
    expect(CSS_ETIQUETA).toMatch(/figure svg \{ flex: none;/);
    expect(CSS_ETIQUETA).toContain(`margin: ${QR_MARGEM_MM}mm !important`);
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
