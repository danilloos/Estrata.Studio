import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";
import type { PainelGeralProps } from "../PainelGeral";

const h = vi.hoisted(() => ({ mapa: [] as string[][], search: "" }));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MapaStub(p: { obras: { id: string }[]; onMudarVista?: unknown; onAlternarTipo?: unknown }) {
      h.mapa.push(p.obras.map((o) => o.id));
      return <div data-testid="mapa" data-materiais={p.onMudarVista ? "sim" : "nao"} data-tipos={p.onAlternarTipo ? "sim" : "nao"} />;
    },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/painel",
  useSearchParams: () => new URLSearchParams(h.search),
}));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(), carregarPontosAction: vi.fn() }));

import { PainelGeral } from "../PainelGeral";

const obra = (p: Partial<ObraEscolha> & { id: string }): ObraEscolha => ({
  nome: p.id, codigo: null, role: "admin", situacao: "ativo", projeto_id: "p1", projeto_nome: "Concessão Exemplo",
  ponto: null, faixas: [], tipo_rotulo: "Retorno", tipo_chave: null, ...p,
});
const OBRAS = [
  obra({ id: "a" }), obra({ id: "b", situacao: "encerrado" }),
  obra({ id: "c", projeto_id: "p2", projeto_nome: "Anel", tipo_rotulo: "OAE", tipo_chave: "oae" }),
];
const MARCA = { tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] };
const FICHAS = [{ projeto_id: "p1", total: 12, reprovadas: 1, abertas: 4 }, { projeto_id: "p2", total: 5, reprovadas: 0, abertas: 1 }];
const CAMADAS = { furos: 40, jazidas: 3, pedreiras: 2, usinas: 1 };

function setup(p: Partial<PainelGeralProps> = {}) {
  return render(
    <PainelGeral marca={MARCA} obras={OBRAS} fichas={FICHAS} fichasIndisponiveis={false} contagemCamadas={CAMADAS} {...p} />,
  );
}
const kpi = (label: string) => document.querySelector(`[data-label="${label}"]`)!;

beforeEach(() => {
  h.mapa.length = 0;
  h.search = "";
  vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
});

describe("T-210 PainelGeral", () => {
  it("totais nos cartões, tabela por concessão com total, mapa com todas as obras", () => {
    setup();
    expect(kpi("Obras ativas")).toHaveTextContent("2");
    expect(kpi("Fichas")).toHaveTextContent("17");
    const tabela = screen.getByRole("table", { name: "Indicadores por concessão" });
    expect(within(tabela).getAllByRole("row")).toHaveLength(4);
    expect(within(tabela).getByRole("rowheader", { name: "Total" })).toBeInTheDocument();
    expect(h.mapa.at(-1)).toEqual(["a", "b", "c"]);
    expect(screen.getByRole("link", { name: "Escolher obra" })).toHaveAttribute("href", "/obras");
  });

  it("cada indicador tem ícone ou amostra; não conformidade só fica vermelha quando existe", () => {
    const { unmount } = setup();
    for (const r of ["Obras ativas", "Pausadas", "Encerradas"]) expect(kpi(r).querySelector(".amostra")).not.toBeNull();
    for (const r of ["Fichas", "Não conformidades", "Pendências", "Jazidas"]) expect(kpi(r).querySelector("svg")).not.toBeNull();
    expect(kpi("Não conformidades").querySelector("svg")).toHaveClass("text-status-block-dot");
    unmount();
    setup({ fichas: [] });
    expect(kpi("Não conformidades").querySelector("svg")).not.toHaveClass("text-status-block-dot");
  });

  it("contagem de fichas indisponível: aviso e travessão no lugar de zero", () => {
    setup({ fichasIndisponiveis: true });
    expect(screen.getByText(/Indicadores de qualidade indisponíveis/)).toBeInTheDocument();
    expect(kpi("Fichas")).toHaveTextContent("—");
  });

  it("sem obras: estado vazio com o caminho para configurar", () => {
    setup({ obras: [], fichas: [] });
    expect(screen.getByText("Nenhuma obra cadastrada")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurar concessão" })).toHaveAttribute("href", "/admin/implantacao");
  });
});

describe("T-212 filtros e camadas no painel", () => {
  it("concessão filtra cartões, tabela, tipos e mapa", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Concessão"), { target: { value: "p2" } });
    expect(kpi("Obras ativas")).toHaveTextContent("1");
    const tabela = screen.getByRole("table", { name: "Indicadores por concessão" });
    expect(within(tabela).getAllByRole("row")).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: "Obras por tipo" })).queryByText("Retorno")).toBeNull();
    expect(h.mapa.at(-1)).toEqual(["c"]);
  });

  it("padrão do painel mostra as três situações; filtro de tipo mostra o aviso das fichas", () => {
    setup();
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Retorno (2)" }));
    expect(screen.getByRole("note")).toHaveTextContent("Fichas, não conformidades e pendências seguem só o filtro de concessão.");
    expect(kpi("Fichas")).toHaveTextContent("12");
  });

  it("quatro cartões de investigação e materiais; nulo vira travessão com aviso", () => {
    const { unmount } = setup();
    expect(kpi("Furos de sondagem")).toHaveTextContent("40");
    expect(kpi("Usinas de asfalto")).toHaveTextContent("1");
    unmount();
    setup({ contagemCamadas: null });
    expect(kpi("Jazidas")).toHaveTextContent("—");
    expect(screen.getByText("Contagens de investigação e materiais indisponíveis agora.")).toBeInTheDocument();
  });

  it("mapa do painel recebe legenda de tipos e o controle de vista", () => {
    setup();
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-materiais", "sim");
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-tipos", "sim");
  });
});
