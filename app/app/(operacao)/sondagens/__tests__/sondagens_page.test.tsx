import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/** Página do acervo: leitura que falhou é estado de erro, nunca "nenhuma sondagem" (R24). */

const h = vi.hoisted(() => ({
  lista: { ok: true, sondagens: [] } as unknown,
  acervo: { ok: true, sondagens: [] } as unknown,
  livres: { ok: true, codigos: [] } as unknown,
  painelProps: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/auth", () => ({ getActiveObraContext: async () => ({ projetoId: "p1" }) }));
vi.mock("@/lib/sondagem/queries", () => ({
  listSondagens: async (_p: string, filtro?: Record<string, unknown>) => (filtro ? h.lista : h.acervo),
  listUnidades: async () => [],
}));
vi.mock("@/lib/jazida/queries", () => ({ listPontosColetaParaMapa: async () => [] }));
vi.mock("@/lib/malha/queries", () => ({ lerMarcosParaParticao: async () => [] }));
vi.mock("@/lib/testemunho/queries", () => ({ listarCodigosLivres: async () => h.livres }));
vi.mock("../SondagemFormPanel", () => ({
  SondagemFormPanel: (p: Record<string, unknown>) => {
    h.painelProps.push(p);
    return null;
  },
}));
vi.mock("../SondagensPainel", () => ({
  SondagensPainel: (p: { sondagens: { codigo: string }[] }) => <ul>{p.sondagens.map((s) => <li key={s.codigo}>{s.codigo}</li>)}</ul>,
}));

import SondagensPage from "../page";

const ERRO = { ok: false, error: "Não foi possível carregar o acervo de sondagens. Atualize a página." };

async function renderizar(sp: Record<string, string> = {}) {
  return render(await SondagensPage({ searchParams: Promise.resolve(sp) }));
}

beforeEach(() => {
  h.lista = { ok: true, sondagens: [] };
  h.acervo = { ok: true, sondagens: [] };
  h.livres = { ok: true, codigos: [] };
  h.painelProps = [];
});

describe("página do acervo de sondagens", () => {
  it("falha na leitura: estado de erro, não o vazio 'nenhuma sondagem'", async () => {
    h.lista = ERRO;
    const { container } = await renderizar();
    expect(container.querySelector("[data-error-state]")).not.toBeNull();
    expect(screen.getByText(/Não foi possível carregar o acervo de sondagens/)).toBeTruthy();
    expect(screen.queryByText(/Nenhuma sondagem no acervo ainda/)).toBeNull();
  });

  it("acervo vazio de verdade: estado vazio", async () => {
    const { container } = await renderizar();
    expect(container.querySelector("[data-error-state]")).toBeNull();
    expect(screen.getByText(/Nenhuma sondagem no acervo ainda/)).toBeTruthy();
  });

  it("o cadastro recebe os códigos de testemunho reservados e livres da concessão", async () => {
    h.livres = { ok: true, codigos: ["CP-0003", "CP-0004"] };
    await renderizar();
    expect(h.painelProps[0].codigosReservados).toEqual(["CP-0003", "CP-0004"]);
  });

  it("leitura dos códigos reservados falhando não derruba a página: o cadastro segue, sem a lista", async () => {
    h.livres = { ok: false, error: "x" };
    await renderizar();
    expect(h.painelProps[0].codigosReservados).toEqual([]);
  });

  it("filtrando com a lista ok mas o acervo (origens) falhando: lista aparece e aviso visível", async () => {
    h.lista = { ok: true, sondagens: [{ id: "s1", codigo: "SP-01" }] };
    h.acervo = ERRO;
    await renderizar({ tipo: "spt" });
    expect(screen.getByText("SP-01")).toBeTruthy();
    expect(screen.getByText(/lista de furo de origem do cadastro está vazia/)).toBeTruthy();
  });
});
