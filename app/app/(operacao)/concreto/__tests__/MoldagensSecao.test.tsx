import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ listar: vi.fn(), contar: vi.fn(), nomes: vi.fn(), pode: vi.fn() }));
vi.mock("@/lib/auth", () => ({ podeEscreverConcessao: h.pode }));
vi.mock("@/lib/concreto/queries", () => ({ listarMoldagens: h.listar, contarMoldagensCanceladas: h.contar, nomesDasObras: h.nomes }));
vi.mock("../MoldagemFormPanel", () => ({ MoldagemFormPanel: () => <div data-testid="form-panel" /> }));
vi.mock("../MoldagemListagem", () => ({ MoldagemListagem: ({ rows }: { rows: { codigo: string }[] }) => <div data-testid="listagem">{rows.map((r) => r.codigo).join(",")}</div> }));

import { MoldagensSecao } from "../MoldagensSecao";

const linha = (codigo: string) => ({
  id: codigo,
  codigo,
  obra_id: "o1",
  peca_concretada: "Laje",
  data_moldagem: "2026-12-01",
  fck_mpa: 30,
  concreto_cilindro: [{ id: "c", ficha_id: null }],
});
const abrir = async (canceladas = false) => render(await MoldagensSecao({ projetoId: "p1", soLab: false, canceladas }));

describe("MoldagensSecao: moldagens canceladas", () => {
  beforeEach(() => {
    h.listar.mockReset().mockResolvedValue({ ok: true, moldagens: [linha("CPC-0001")] });
    h.contar.mockReset().mockResolvedValue(0);
    h.nomes.mockReset().mockResolvedValue({ o1: "Obra" });
    h.pode.mockReset().mockResolvedValue(true);
  });

  it("a lista normal pede só as não canceladas e, sem canceladas, não mostra o link", async () => {
    await abrir();
    expect(h.listar).toHaveBeenCalledWith("p1", false);
    expect(screen.queryByTestId("ver-canceladas")).toBeNull();
  });

  it("com canceladas, mostra 'Ver canceladas (N)' apontando para a lista só delas", async () => {
    h.contar.mockResolvedValue(3);
    await abrir();
    const link = screen.getByTestId("ver-canceladas");
    expect(link.textContent).toBe("Ver canceladas (3)");
    expect(link.getAttribute("href")).toBe("/fichas?categoria=concreto&canceladas=1");
  });

  it("na visão das canceladas, lista só elas, sem cadastro, e oferece voltar às moldagens", async () => {
    await abrir(true);
    expect(h.listar).toHaveBeenCalledWith("p1", true);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Moldagens canceladas");
    expect(screen.queryByTestId("form-panel")).toBeNull();
    expect(screen.getByTestId("voltar-moldagens").getAttribute("href")).toBe("/fichas?categoria=concreto");
    expect(screen.getByTestId("listagem").textContent).toBe("CPC-0001");
  });
});
