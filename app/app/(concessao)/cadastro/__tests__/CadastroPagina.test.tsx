import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Página /cadastro: lista de eixos da concessão e o botão "Gerar eixos principais",
 * que só aparece para quem administra (mesma função `podeAdministrar` da action).
 */
const h = vi.hoisted(() => ({
  admin: true,
  concessoes: [{ id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" }] as { id: string; nome: string }[],
  eixos: { ok: true, eixos: [] } as unknown,
  virada: null as string | null,
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: h.admin, isPlatformAdmin: false }),
  podeAdministrar: () => h.admin,
}));
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: async () => h.concessoes }));
vi.mock("@/lib/cadastro/eixo/queries", () => ({ listarEixos: async () => h.eixos, viradaVigenteEm: async () => h.virada }));
vi.mock("@/components/cadastro/GerarEixosBotao", () => ({
  GerarEixosBotao: () => <button type="button">Gerar eixos principais</button>,
}));

import CadastroPagina from "../page";

const EIXO = {
  id: "e1",
  codigo: "BR999BA-PS",
  rodovia: "BR-999",
  uf: "BA",
  tipo: "PS",
  sentido: null,
  cenario: "EXISTENTE",
  vig_ini: "2026-12-16",
  vig_fim: null,
  partes: 3,
};

async function abrir(concessao?: string) {
  const ui = await CadastroPagina({ searchParams: Promise.resolve({ concessao }) });
  return render(ui);
}

beforeEach(() => {
  h.admin = true;
  h.concessoes = [{ id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" }];
  h.eixos = { ok: true, eixos: [] };
  h.virada = null;
});

describe("página /cadastro", () => {
  it("virada nos últimos 30 dias: aviso curto com a data e sem km anterior", async () => {
    h.virada = "2026-12-10T15:00:00+00:00";
    await abrir();
    expect(screen.getByRole("status")).toHaveTextContent(
      "O eixo desta concessão foi atualizado em 10/12/2026. Os km mostrados já são os novos."
    );
  });

  it("sem virada vigente: nenhum aviso", async () => {
    await abrir();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("lista os eixos da concessão com código, rodovia, tipo e cenário", async () => {
    h.eixos = { ok: true, eixos: [EIXO] };
    await abrir();
    expect(screen.getByText("BR999BA-PS")).toBeInTheDocument();
    expect(screen.getByText("BR-999")).toBeInTheDocument();
    expect(screen.getByText("Pista simples")).toBeInTheDocument();
    expect(screen.getByText("Existente")).toBeInTheDocument();
  });

  it("eixo encerrado aparece marcado com a data; o eixo em uso não leva a marca", async () => {
    h.eixos = { ok: true, eixos: [EIXO, { ...EIXO, id: "e2", codigo: "BR999BA-ANTIGO", vig_ini: "2020-01-01", vig_fim: "2026-12-15" }] };
    await abrir();
    expect(screen.getAllByText(/encerrado em/)).toHaveLength(1);
    expect(screen.getByText(/encerrado em 15\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText("16/12/2026")).toBeInTheDocument();
  });

  it("sem eixo: estado vazio, com o botão para quem administra", async () => {
    await abrir();
    expect(screen.getByText("Nenhum eixo cadastrado")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Gerar eixos principais" }).length).toBeGreaterThan(0);
  });

  it("quem não administra vê a lista e não vê o botão", async () => {
    h.admin = false;
    h.eixos = { ok: true, eixos: [EIXO] };
    await abrir();
    expect(screen.getByText("BR999BA-PS")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gerar eixos principais" })).toBeNull();
  });

  it("quem não administra e sem eixo: vazio sem botão, orientando a falar com o administrador", async () => {
    h.admin = false;
    await abrir();
    expect(screen.getByText("Nenhum eixo cadastrado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gerar eixos principais" })).toBeNull();
    expect(screen.getByText(/administrador/i)).toBeInTheDocument();
  });

  it("falha ao ler os eixos: estado de erro com alerta", async () => {
    h.eixos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum eixo cadastrado")).toBeNull();
  });

  it("várias concessões e nenhuma escolhida: pede para escolher", async () => {
    h.concessoes = [
      { id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" },
      { id: "22222222-2222-2222-2222-222222222222", nome: "Concessão Modelo" },
    ];
    await abrir();
    expect(screen.getByText("Escolha a concessão.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Concessão Modelo" })).toBeInTheDocument();
  });

  it("sem nenhuma concessão visível: estado vazio próprio", async () => {
    h.concessoes = [];
    await abrir();
    expect(screen.getByText("Nenhuma concessão disponível")).toBeInTheDocument();
  });
});
