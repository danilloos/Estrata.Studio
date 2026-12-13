import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import type { FuroPerfil, Perfil } from "@/lib/domain/sondagem/perfil";
import { montarPerfil } from "@/lib/domain/sondagem/perfil";
import type { SondagemUnidadeRow } from "@/lib/sondagem/schema";

/**
 * Fix round 1 da Task 8: o resultado do ajuste manual sobrevive ao
 * `router.refresh()`; editor preso às camadas (não ao índice do polígono);
 * hachuras do catálogo no perfil longitudinal; rótulos e keys por furo.
 */

const h = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), ajustar: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, refresh: h.refresh, replace: vi.fn() }),
}));
vi.mock("../actions", () => ({ ajustarCamadaAction: (id: string, p: unknown) => h.ajustar(id, p) }));

import { PerfilLongitudinal } from "../perfil/PerfilLongitudinal";
import { PerfilTela } from "../perfil/PerfilTela";

const U_AT = "11111111-1111-4111-8111-111111111111";
const U_RM = "22222222-2222-4222-8222-222222222222";
const UNIDADES: SondagemUnidadeRow[] = [
  { id: U_AT, codigo: "aterro", nome: "Aterro", ordem: 4, grupo: "aterro", cor_hex: "#b45309", hachura: "cruzado" },
  { id: U_RM, codigo: "residual_maduro", nome: "Solo residual maduro", ordem: 7, grupo: "residual", cor_hex: "#c2410c", hachura: null },
];
const AVISO = "Sondagem voltou a rascunho: confira novamente.";
const ERRO = "Unidade geotécnica não pertence a esta concessão.";

/** SP-01 (aterro c1 + residual c2) e SP-02 (aterro c3); `c1`/`c3` podem trocar de unidade (simula o refresh). */
function furos(u1 = U_AT, u3 = U_AT): FuroPerfil[] {
  return [
    {
      id: "s1", codigo: "SP-01", km: 56, cotaBoca: 250, cotaEstimada: false, profFinal: 10, naProf: 3,
      camadas: [
        { id: "c1", unidadeId: u1, ordem: u1 === U_AT ? 4 : 7, profDe: 0, profAte: 2, lente: false },
        { id: "c2", unidadeId: U_RM, ordem: 7, profDe: 2, profAte: 10, lente: false },
      ],
    },
    {
      id: "s2", codigo: "SP-02", km: 56.2, cotaBoca: 249, cotaEstimada: false, profFinal: 1.5, naProf: 1,
      camadas: [{ id: "c3", unidadeId: u3, ordem: u3 === U_AT ? 4 : 7, profDe: 0, profAte: 1.5, lente: false }],
    },
  ];
}

const props = (perfil: Perfil) => ({ perfil, unidades: UNIDADES, exagero: 10, rodovia: "BR-116/BA" });

beforeEach(() => {
  h.push.mockReset();
  h.refresh.mockReset();
  h.ajustar.mockReset();
});

async function abrirEditorAterro() {
  fireEvent.click(screen.getByRole("button", { name: /^Aterro entre SP-01 e SP-02/ }));
  return screen.findByRole("dialog", { name: /Ajustar correlação/ });
}

/** O Radix devolve o foco num setTimeout depois de fechar/rerenderizar. */
async function esvaziarTimers() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("ajuste no popover — o resultado sobrevive ao refresh", () => {
  it("aviso da action ('voltou a rascunho') continua visível depois de salvar e do refresh; o popover não fecha", async () => {
    h.ajustar.mockResolvedValue({ ok: true, avisos: [AVISO] });
    const { rerender } = render(<PerfilTela {...props(montarPerfil(furos()))} />);
    const editor = await abrirEditorAterro();
    fireEvent.change(within(editor).getAllByRole("combobox")[0], { target: { value: U_RM } });
    fireEvent.click(within(editor).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    // o servidor devolve o perfil recalculado (c1 agora residual)
    rerender(<PerfilTela {...props(montarPerfil(furos(U_RM)))} />);
    const depois = screen.getByRole("dialog", { name: /Ajustar correlação/ });
    expect(within(depois).getByRole("status").textContent).toContain(`SP-01: ${AVISO}`);
    // as mesmas camadas (c1 e c3), com o valor novo vindo do servidor
    const selects = within(depois).getAllByRole("combobox") as HTMLSelectElement[];
    expect(selects.map((s) => s.getAttribute("aria-label"))).toEqual([
      "Unidade da camada SP-01 0,00–2,00 m",
      "Unidade da camada SP-02 0,00–1,50 m",
    ]);
    expect(selects[0].value).toBe(U_RM);
    await esvaziarTimers();
  });

  it("resultado misto: o erro da camada que falhou fica visível e o valor tentado é mantido", async () => {
    h.ajustar.mockImplementation(async (id: string) => (id === "c1" ? { ok: true } : { ok: false, error: ERRO }));
    const { rerender } = render(<PerfilTela {...props(montarPerfil(furos()))} />);
    const editor = await abrirEditorAterro();
    const [s1, s3] = within(editor).getAllByRole("combobox");
    fireEvent.change(s1, { target: { value: U_RM } });
    fireEvent.change(s3, { target: { value: U_RM } });
    fireEvent.click(within(editor).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    rerender(<PerfilTela {...props(montarPerfil(furos(U_RM)))} />);
    const depois = screen.getByRole("dialog", { name: /Ajustar correlação/ });
    expect(within(depois).getByRole("alert").textContent).toMatch(/SP-02 0,00–1,50 m: Unidade geotécnica não pertence/);
    const selects = within(depois).getAllByRole("combobox") as HTMLSelectElement[];
    expect(selects[1].value).toBe(U_RM); // tentativa mantida (o servidor ainda diz aterro)
    expect(selects[0].value).toBe(U_RM); // gravada
    await esvaziarTimers();
  });

  it("tudo gravado sem aviso: o editor fecha", async () => {
    h.ajustar.mockResolvedValue({ ok: true });
    render(<PerfilTela {...props(montarPerfil(furos()))} />);
    const editor = await abrirEditorAterro();
    fireEvent.change(within(editor).getAllByRole("combobox")[0], { target: { value: U_RM } });
    fireEvent.click(within(editor).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await esvaziarTimers();
  });
});

describe("ajuste na tabela 'Correlação por camada' — o resultado sobrevive ao refresh", () => {
  it("aviso da action continua visível depois do refresh", async () => {
    h.ajustar.mockResolvedValue({ ok: true, avisos: [AVISO] });
    const { rerender } = render(<PerfilTela {...props(montarPerfil(furos()))} />);
    const tabela = screen.getByRole("table", { name: /Camadas de todos os furos/ });
    fireEvent.change(within(tabela).getByRole("combobox", { name: "Unidade da camada SP-01 0,00–2,00 m" }), {
      target: { value: U_RM },
    });
    const secao = tabela.closest("section") as HTMLElement;
    fireEvent.click(within(secao).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    rerender(<PerfilTela {...props(montarPerfil(furos(U_RM)))} />);
    expect(within(secao).getByRole("status").textContent).toContain(`SP-01: ${AVISO}`);
  });

  it("resultado misto: erro visível e valor tentado mantido depois do refresh", async () => {
    h.ajustar.mockImplementation(async (id: string) => (id === "c1" ? { ok: true } : { ok: false, error: ERRO }));
    const { rerender } = render(<PerfilTela {...props(montarPerfil(furos()))} />);
    const tabela = screen.getByRole("table", { name: /Camadas de todos os furos/ });
    fireEvent.change(within(tabela).getByRole("combobox", { name: "Unidade da camada SP-01 0,00–2,00 m" }), { target: { value: U_RM } });
    fireEvent.change(within(tabela).getByRole("combobox", { name: "Unidade da camada SP-02 0,00–1,50 m" }), { target: { value: U_RM } });
    const secao = tabela.closest("section") as HTMLElement;
    fireEvent.click(within(secao).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    rerender(<PerfilTela {...props(montarPerfil(furos(U_RM)))} />);
    expect(within(secao).getByRole("alert").textContent).toMatch(/SP-02 0,00–1,50 m: Unidade geotécnica não pertence/);
    const s3 = within(secao).getByRole("combobox", { name: "Unidade da camada SP-02 0,00–1,50 m" }) as HTMLSelectElement;
    expect(s3.value).toBe(U_RM);
    expect(within(secao).getByText("1 camada alterada")).toBeTruthy();
  });
});

describe("editor preso às camadas, não ao índice do polígono", () => {
  it("refresh com polígonos em outra ordem: o editor mostra as mesmas camadas e o destaque segue o polígono", async () => {
    const perfil = montarPerfil(furos());
    const { rerender } = render(<PerfilLongitudinal {...props(perfil)} />);
    const editor = await abrirEditorAterro();
    const antes = within(editor).getAllByRole("combobox").map((s) => s.getAttribute("aria-label"));
    rerender(<PerfilLongitudinal {...props({ ...perfil, poligonos: [...perfil.poligonos].reverse() })} />);
    const depois = screen.getByRole("dialog", { name: /Ajustar correlação/ });
    expect(within(depois).getAllByRole("combobox").map((s) => s.getAttribute("aria-label"))).toEqual(antes);
    const destacados = Array.from(document.querySelectorAll("path[data-poligono]")).filter(
      (p) => p.getAttribute("stroke-width") === "2.5"
    );
    expect(destacados.map((p) => p.getAttribute("aria-label"))).toEqual([expect.stringMatching(/^Aterro entre SP-01 e SP-02/)]);
    await esvaziarTimers();
  });
});

describe("hachuras do catálogo no perfil longitudinal", () => {
  it("polígono, coluna do furo e legenda usam a hachura da unidade; unidade sem hachura fica na cor sólida", () => {
    const { container } = render(<PerfilLongitudinal {...props(montarPerfil(furos()))} />);
    expect(screen.getByRole("button", { name: /^Aterro entre SP-01 e SP-02/ }).getAttribute("fill")).toMatch(/^url\(#/);
    expect(screen.getByRole("button", { name: /^Solo residual maduro/ }).getAttribute("fill")).toBe("#c2410c");
    expect(container.querySelector(`[data-legenda-unidade="${U_AT}"] rect`)!.getAttribute("fill")).toMatch(/^url\(#/);
    expect(container.querySelector('rect[data-coluna-camada="c1"]')!.getAttribute("fill")).toMatch(/^url\(#/);
    expect(container.querySelector('rect[data-coluna-camada="c2"]')!.getAttribute("fill")).toBe("#c2410c");
  });

  it("ids de pattern únicos com duas instâncias na página", () => {
    const { container } = render(
      <>
        <PerfilLongitudinal {...props(montarPerfil(furos()))} />
        <PerfilLongitudinal {...props(montarPerfil(furos()))} />
      </>
    );
    const ids = Array.from(container.querySelectorAll("pattern")).map((p) => p.id);
    expect(ids.length).toBeGreaterThan(2);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("furos no mesmo km", () => {
  const furo = (n: number, km: number): FuroPerfil => ({
    id: `s${n}`, codigo: `SP-0${n}`, km, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: 2,
    camadas: [{ id: `c${n}`, unidadeId: U_AT, ordem: 4, profDe: 0, profAte: 4, lente: false }],
  });
  const mesmoKm = () => [furo(1, 56), furo(2, 56.2), furo(3, 56.2), furo(4, 56.4)];

  let erro: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    erro = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => erro.mockRestore());

  it("o rótulo do polígono nomeia só os dois furos das suas camadas", () => {
    render(<PerfilLongitudinal {...props(montarPerfil(mesmoKm()))} />);
    const nomes = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(nomes).toContain("Aterro entre SP-01 e SP-02");
    expect(nomes.some((n) => /SP-01 e SP-03/.test(n ?? ""))).toBe(false);
  });

  it("não repete key do React", () => {
    render(<PerfilLongitudinal {...props(montarPerfil(mesmoKm()))} />);
    const chaves = erro.mock.calls.filter((c: unknown[]) => String(c[0]).includes("same key"));
    expect(chaves).toEqual([]);
  });
});
