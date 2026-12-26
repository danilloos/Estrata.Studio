/**
 * T-275 M9: quem só consulta (leitor) abre /fichas/nova pelo endereço e não pode ver o
 * assistente. Mesmo padrão das telas irmãs (usina-ensaios, campo/aplicar): `podeEscrever`
 * da lib/auth e o aviso SO_CONSULTA no lugar do assistente.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const auth = vi.hoisted(() => ({
  podeEscrever: vi.fn<(obra?: string | null) => Promise<boolean>>(),
}));
vi.mock("@/lib/auth", () => ({
  autorizar: vi.fn(async () => ({})),
  podeAdministrar: vi.fn(() => false),
  listAccessibleObras: vi.fn(async () => []),
  ehSoLaboratorio: vi.fn(async () => false),
  podeEscrever: auth.podeEscrever,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/fe_habilitada/queries", () => ({ listFeCodesHabilitadas: vi.fn(async () => null) }));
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
  beforeEach(() => auth.podeEscrever.mockReset());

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
