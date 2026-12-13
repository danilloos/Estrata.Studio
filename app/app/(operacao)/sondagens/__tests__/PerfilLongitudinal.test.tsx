import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import type { Perfil } from "@/lib/domain/sondagem/perfil";
import { montarPerfil } from "@/lib/domain/sondagem/perfil";
import type { SondagemUnidadeRow } from "@/lib/sondagem/schema";

const h = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), ajustar: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, refresh: h.refresh, replace: vi.fn() }),
}));
vi.mock("../actions", () => ({ ajustarCamadaAction: (id: string, p: unknown) => h.ajustar(id, p) }));

import { PerfilLongitudinal } from "../perfil/PerfilLongitudinal";

const U_AT = "11111111-1111-4111-8111-111111111111";
const U_RM = "22222222-2222-4222-8222-222222222222";
const UNIDADES: SondagemUnidadeRow[] = [
  { id: U_AT, codigo: "aterro", nome: "Aterro", ordem: 4, grupo: "aterro", cor_hex: "#b45309", hachura: "cruzado" },
  { id: U_RM, codigo: "residual_maduro", nome: "Solo residual maduro", ordem: 7, grupo: "residual", cor_hex: "#c2410c", hachura: null },
];

// SP-01 fundo (aterro + residual); SP-02 raso (só aterro) → residual prolongado tracejado até SP-02.
// SP-03 a 2 km → vão > 500 m → faixa "sem dados".
function perfilBase(): Perfil {
  return montarPerfil([
    {
      id: "s1", codigo: "SP-01", km: 56, cotaBoca: 250, cotaEstimada: false, profFinal: 10, naProf: 3,
      camadas: [
        { id: "c1", unidadeId: U_AT, ordem: 4, profDe: 0, profAte: 2, lente: false },
        { id: "c2", unidadeId: U_RM, ordem: 7, profDe: 2, profAte: 10, lente: false },
      ],
    },
    {
      id: "s2", codigo: "SP-02", km: 56.2, cotaBoca: 249, cotaEstimada: true, profFinal: 1.5, naProf: 1,
      camadas: [{ id: "c3", unidadeId: U_AT, ordem: 4, profDe: 0, profAte: 1.5, lente: false }],
    },
    {
      id: "s3", codigo: "SP-03", km: 58.2, cotaBoca: 245, cotaEstimada: false, profFinal: 6, naProf: null,
      camadas: [{ id: "c4", unidadeId: U_AT, ordem: 4, profDe: 0, profAte: 6, lente: false }],
    },
  ]);
}

function renderizar(perfil = perfilBase()) {
  return render(<PerfilLongitudinal perfil={perfil} unidades={UNIDADES} exagero={10} rodovia="BR-116/BA" />);
}

beforeEach(() => {
  h.push.mockReset();
  h.refresh.mockReset();
  h.ajustar.mockReset();
});

describe("PerfilLongitudinal — desenho", () => {
  it("o perfil de entrada tem 1 polígono tracejado e 1 vazio (premissa do teste)", () => {
    const p = perfilBase();
    expect(p.poligonos.filter((x) => x.tracejado)).toHaveLength(1);
    expect(p.vazios).toHaveLength(1);
  });

  it("polígono tracejado sai com stroke-dasharray e o vão sem dados sai hachurado e rotulado", () => {
    const { container } = renderizar();
    const tracejados = container.querySelectorAll("path[data-poligono][stroke-dasharray]");
    expect(tracejados).toHaveLength(1);
    const vazio = container.querySelector("[data-vazio]");
    expect(vazio).not.toBeNull();
    expect(within(vazio as HTMLElement).getByText(/sem dados/i)).toBeTruthy();
  });

  it("eixo de km em estaca e exagero vertical escrito no desenho", () => {
    const { container } = renderizar();
    const textos = Array.from(container.querySelectorAll("text")).map((t) => t.textContent);
    expect(textos.some((t) => /^\d+\+\d{3}$/.test(t ?? ""))).toBe(true);
    expect(textos.some((t) => /EV 10×/.test(t ?? ""))).toBe(true);
  });

  it("NA sempre tracejado; boca estimada marcada", () => {
    const { container } = renderizar();
    const na = container.querySelectorAll("[data-na-linha]");
    expect(na.length).toBeGreaterThan(0);
    na.forEach((l) => expect(l.getAttribute("stroke-dasharray")).toBeTruthy());
    expect(container.querySelector('[data-boca="estimada"]')).not.toBeNull();
  });

  it("legenda só com as unidades presentes, em ordem estratigráfica", () => {
    const { container } = renderizar();
    const legenda = Array.from(container.querySelectorAll("[data-legenda-unidade]")).map((g) => g.getAttribute("data-legenda-unidade"));
    expect(legenda).toEqual([U_AT, U_RM]);
  });

  it("polígono acessível por nome e teclado", () => {
    renderizar();
    expect(screen.getByRole("button", { name: "Solo residual maduro entre SP-01 e SP-02 (prolongado, inferido)" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Aterro entre SP-01 e SP-02/ }).length).toBe(1);
  });
});

describe("PerfilLongitudinal — interação", () => {
  it("clicar num polígono abre o editor com as camadas do polígono e as unidades da concessão", async () => {
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: /Aterro entre SP-01 e SP-02/ }));
    const editor = await screen.findByRole("dialog", { name: /Ajustar correlação/ });
    // uma linha por camada do polígono (c1 em SP-01 e c3 em SP-02)
    const selects = within(editor).getAllByRole("combobox");
    expect(selects).toHaveLength(2);
    const opcoes = within(selects[0]).getAllByRole("option").map((o) => o.textContent);
    expect(opcoes).toEqual(["Não classificada", "Aterro", "Solo residual maduro"]);
    expect(within(editor).getByRole("cell", { name: /^SP-01/ })).toBeTruthy();
    expect(within(editor).getAllByRole("checkbox", { name: /lente/i })).toHaveLength(2);
  });

  it("salvar envia só as camadas alteradas e atualiza a página", async () => {
    h.ajustar.mockResolvedValue({ ok: true, id: "c1" });
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: /Aterro entre SP-01 e SP-02/ }));
    const editor = await screen.findByRole("dialog", { name: /Ajustar correlação/ });
    fireEvent.change(within(editor).getAllByRole("combobox")[0], { target: { value: U_RM } });
    fireEvent.click(within(editor).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.ajustar).toHaveBeenCalledTimes(1);
    expect(h.ajustar).toHaveBeenCalledWith("c1", { unidade_id: U_RM, lente: false });
    // tudo gravado: o editor fecha
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // o Radix devolve o foco ao polígono num setTimeout depois de fechar
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  });

  it("erro da action aparece no editor e não atualiza", async () => {
    h.ajustar.mockResolvedValue({ ok: false, error: "Unidade geotécnica não pertence a esta concessão." });
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: /Aterro entre SP-01 e SP-02/ }));
    const editor = await screen.findByRole("dialog", { name: /Ajustar correlação/ });
    fireEvent.click(within(editor).getAllByRole("checkbox", { name: /lente/i })[1]);
    fireEvent.click(within(editor).getByRole("button", { name: "Salvar" }));
    expect(await within(editor).findByText(/não pertence a esta concessão/)).toBeTruthy();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("Enter num polígono focado também abre o editor", async () => {
    renderizar();
    const alvo = screen.getByRole("button", { name: /Solo residual maduro entre/ });
    act(() => alvo.focus());
    fireEvent.keyDown(alvo, { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: /Ajustar correlação/ })).toBeTruthy();
  });

  it("clique no furo abre o detalhe", async () => {
    renderizar();
    fireEvent.click(screen.getByRole("link", { name: /Furo SP-02/ }));
    expect(h.push).toHaveBeenCalledWith("/sondagens/s2");
  });
});

describe("PerfilLongitudinal — estados", () => {
  it("furos sem nenhuma camada classificada: colunas em cinza e orientação para classificar", () => {
    const p = montarPerfil([
      { id: "s1", codigo: "SP-01", km: 56, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: null,
        camadas: [{ id: "c1", unidadeId: null, ordem: null, profDe: 0, profAte: 4, lente: false }] },
      { id: "s2", codigo: "SP-02", km: 56.1, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: null,
        camadas: [{ id: "c2", unidadeId: null, ordem: null, profDe: 0, profAte: 4, lente: false }] },
    ]);
    renderizar(p);
    expect(screen.getByText(/Nenhuma camada classificada/)).toBeTruthy();
  });

  it("um furo só: desenha a coluna e explica que são precisos dois para interpolar", () => {
    const p = montarPerfil([
      { id: "s1", codigo: "SP-01", km: 56, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: null,
        camadas: [{ id: "c1", unidadeId: U_AT, ordem: 4, profDe: 0, profAte: 4, lente: false }] },
    ]);
    renderizar(p);
    expect(screen.getByRole("link", { name: /Furo SP-01/ })).toBeTruthy();
    expect(screen.getByText(/ao menos dois furos/)).toBeTruthy();
  });

  it("modo profundidade: eixo em profundidade e aviso do motor visível", () => {
    const p = montarPerfil([
      { id: "s1", codigo: "SP-01", km: 56, cotaBoca: null, cotaEstimada: false, profFinal: 4, naProf: null, camadas: [] },
      { id: "s2", codigo: "SP-02", km: 56.1, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: null, camadas: [] },
    ]);
    const { container } = renderizar(p);
    expect(screen.getAllByText(/desenhado em profundidade/).length).toBeGreaterThan(0);
    const textos = Array.from(container.querySelectorAll("text")).map((t) => t.textContent);
    expect(textos).toContain("Profundidade (m)");
  });
});
