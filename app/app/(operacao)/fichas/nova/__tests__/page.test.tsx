/**
 * T-275 M9: quem só consulta (leitor) abre /fichas/nova pelo endereço e não pode ver o
 * assistente. Mesmo padrão das telas irmãs (usina-ensaios, campo/aplicar): `podeEscrever`
 * da lib/auth e o aviso SO_CONSULTA no lugar do assistente.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const auth = vi.hoisted(() => ({
  podeEscrever: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  soLab: { valor: false },
  porObra: vi.fn(async (_ids: string[]) => ({}) as Record<string, string[]>),
}));
const labProps = vi.hoisted(() => ({ ultimo: null as null | Record<string, unknown> }));
vi.mock("@/lib/auth", () => ({
  autorizar: vi.fn(async () => ({})),
  podeAdministrar: vi.fn(() => false),
  listAccessibleObras: vi.fn(async () => []),
  ehSoLaboratorio: vi.fn(async () => auth.soLab.valor),
  podeEscrever: auth.podeEscrever,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/fe_habilitada/queries", () => ({
  listFeCodesHabilitadas: vi.fn(async () => null),
  listFeCodesHabilitadasPorObra: auth.porObra,
}));
vi.mock("@/lib/ficha/laboratorio", () => ({
  listObrasLaboratorio: vi.fn(async () => [{ id: "o1", nome: "Obra Um" }, { id: "o2", nome: "Obra Dois" }]),
  listEquipamentosLaboratorio: vi.fn(async () => []),
}));
vi.mock("@/lib/ficha/traco", () => ({ listTracosParaFicha: async (obra: string) => [{ id: `t-${obra}`, rotulo: "PD" }] }));
vi.mock("../NovaFichaLaboratorio", () => ({
  NovaFichaLaboratorio: (p: Record<string, unknown>) => {
    labProps.ultimo = p;
    return <div data-testid="nova-lab" />;
  },
}));
vi.mock("@/lib/equipamento/queries", () => ({
  getEquipamentoById: vi.fn(),
  getEquipamentoByIdentifier: vi.fn(),
}));
vi.mock("../NovaFichaWizard", () => ({ NovaFichaWizard: () => <div data-testid="wizard" /> }));

import NovaFichaPage from "../page";

async function abrir(searchParams: Record<string, string> = {}) {
  render(await NovaFichaPage({ searchParams: Promise.resolve(searchParams) }));
}

describe("/fichas/nova: acesso", () => {
  beforeEach(() => {
    auth.podeEscrever.mockReset();
    auth.soLab.valor = false;
  });

  // DECISÃO-374: o laboratório só vê os ensaios habilitados para a obra escolhida (mesma regra da ação).
  it("laboratório: entrega os ensaios habilitados de cada obra da lista dele", async () => {
    auth.soLab.valor = true;
    auth.porObra.mockResolvedValue({ o1: ["FE07"], o2: ["FE17"] });
    await abrir();
    expect(screen.getByTestId("nova-lab")).toBeInTheDocument();
    expect(auth.porObra).toHaveBeenCalledWith(["o1", "o2"]);
    expect(labProps.ultimo?.feHabilitadasPorObra).toEqual({ o1: ["FE07"], o2: ["FE17"] });
    expect(labProps.ultimo?.tracosPorObra).toEqual({ o1: [{ id: "t-o1", rotulo: "PD" }], o2: [{ id: "t-o2", rotulo: "PD" }] });
  });

  it("leitor: mostra o aviso de só consulta e não monta o assistente", async () => {
    auth.podeEscrever.mockResolvedValue(false);
    await abrir();
    expect(screen.getByTestId("so-consulta")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard")).toBeNull();
  });

  it("quem escreve: monta o assistente com o título que diz o que a tela faz", async () => {
    auth.podeEscrever.mockResolvedValue(true);
    await abrir();
    expect(screen.queryByTestId("so-consulta")).toBeNull();
    expect(screen.getByTestId("wizard")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Nova ficha de ensaio" })).toBeInTheDocument();
    expect(screen.queryByText("Controle Tecnológico")).toBeNull();
  });

  it("com ?obra=, confere a permissão nessa obra", async () => {
    auth.podeEscrever.mockResolvedValue(false);
    await abrir({ obra: "obra-1" });
    expect(auth.podeEscrever).toHaveBeenCalledWith("obra-1");
  });
});
