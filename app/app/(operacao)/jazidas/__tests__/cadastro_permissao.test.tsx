/** Cadastro, liberação de etapa e análise de jazida: só o administrador do cliente (políticas jazida_write e jazida_analise_write). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ pode: vi.fn(), gravar: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  podeEscrever: async () => true,
  podeGerirJazida: h.pode,
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/jazida/queries", () => ({ listJazidas: async () => [], createJazida: h.gravar, updateJazida: h.gravar }));
vi.mock("@/lib/jazida_ciclo/queries", () => ({ listJazidasDashboard: async () => [], liberarEtapa: h.gravar, createAnalise: h.gravar }));
vi.mock("@/lib/fornecedor/queries", () => ({ listFornecedores: async () => [] }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../JazidaListagem", () => ({ JazidaListagem: () => null }));
vi.mock("../JazidasPageTabs", () => ({ JazidasPageTabs: () => null }));
vi.mock("../JazidaFormPanel", () => ({ JazidaFormPanel: () => <p>nova jazida</p> }));

import JazidasPage from "../page";
import { criarJazidaAction, salvarJazidaAction } from "../actions";
import { criarAnaliseAction, liberarEtapaAction } from "../ciclo_actions";

beforeEach(() => vi.clearAllMocks());

describe("cadastro de jazida", () => {
  it.each([true, false])("administrador do cliente = %s: o botão segue a permissão", async (pode) => {
    h.pode.mockResolvedValue(pode);
    render(await JazidasPage());
    expect(screen.queryAllByText("nova jazida")).toHaveLength(pode ? 1 : 0);
  });

  it("os demais recebem a frase clara e nada é gravado", async () => {
    h.pode.mockResolvedValue(false);
    const cadastro = { ok: false, error: "Só o administrador do cliente cadastra e edita jazida." };
    expect(await criarJazidaAction({}, null)).toEqual(cadastro);
    expect(await salvarJazidaAction("j1", {}, null)).toEqual(cadastro);
    expect(await liberarEtapaAction("e1", "j1")).toEqual({ ok: false, error: "Só o administrador do cliente libera etapa." });
    expect(await criarAnaliseAction({}, null, null)).toEqual({ ok: false, error: "Só o administrador do cliente registra análise." });
    expect(h.gravar).not.toHaveBeenCalled();
  });
});
