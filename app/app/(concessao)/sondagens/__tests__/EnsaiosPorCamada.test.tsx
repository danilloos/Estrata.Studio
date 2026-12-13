import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { EnsaiosPorCamada } from "../[id]/EnsaiosPorCamada";
import { NOMES_HACHURA } from "@/components/sondagem/hachuras";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

const ens = (id: string): EnsaioListRow => ({
  id,
  data: "2026-10-01T12:00:00Z",
  familia: "solos_agregados",
  etapa: "laboratorio",
  ref_tipo: "sondagem_camada",
  ref_id: "c1",
  ref_label: null,
  tipo: "compactacao_isc_cbr",
  norma: null,
  resultado_valor: 12.5,
  resultado_unidade: "%",
  parecer: "aprovado",
  responsavel: null,
  laboratorio: null,
  criado_em: "2026-10-01T12:00:00Z",
});

const CAMADAS = [
  { id: "c1", prof_de_m: 0, prof_ate_m: 1, descricao: "Areia" },
  { id: "c2", prof_de_m: 1, prof_ate_m: 2.45, descricao: "Argila" },
];

describe("EnsaiosPorCamada", () => {
  it("lista ensaios da camada (tipo, resultado, link) e link Registrar ensaio por camada", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{ c1: [ens("e1")] }} podeEscrever />);
    const c1 = screen.getByTestId("camada-ensaios-c1");
    expect(within(c1).getByRole("link", { name: "compactacao_isc_cbr" })).toHaveAttribute("href", "/ensaios/e1");
    expect(within(c1).getByText("12,5 %")).toBeInTheDocument();
    const href = screen.getByTestId("camada-registrar-ensaio-c2").getAttribute("href")!;
    expect(href).toContain("/ensaios?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=c2&ref_label=");
    expect(decodeURIComponent(href)).toContain("SP-001 · 1,00–2,45 m · Argila");
    expect(within(screen.getByTestId("camada-ensaios-c2")).getByText("Nenhum ensaio ligado.")).toBeInTheDocument();
  });

  it("leitor (podeEscrever=false) não vê nenhum link Registrar ensaio; escritor vê um por camada", () => {
    const { unmount } = render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever={false} />);
    expect(screen.queryByTestId("camada-registrar-ensaio-c1")).toBeNull();
    expect(screen.queryByTestId("camada-registrar-ensaio-c2")).toBeNull();
    expect(screen.queryByText(/Registrar ensaio/)).toBeNull();
    expect(screen.getByTestId("camada-ensaios-c1")).toBeInTheDocument();
    unmount();
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever />);
    expect(screen.getAllByText("Registrar ensaio")).toHaveLength(2);
  });

  it("escritor sem obra da concessão vê a variante (escolha a obra)", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever semObra />);
    expect(screen.getAllByText("Registrar ensaio (escolha a obra)")).toHaveLength(2);
  });

  it("avisa quando a leitura dos ensaios falhou", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} falhou podeEscrever />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Não foi possível carregar/);
  });

  it("sem camadas orienta a lançar as camadas", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={[]} ensaios={{}} podeEscrever />);
    expect(screen.getByText(/Lance as camadas/)).toBeInTheDocument();
  });
});

describe("NOMES_HACHURA", () => {
  it("exporta os nomes do catálogo de hachuras", () => {
    expect(NOMES_HACHURA).toEqual(expect.arrayContaining(["pontos", "cruzado", "tijolo"]));
  });
});
