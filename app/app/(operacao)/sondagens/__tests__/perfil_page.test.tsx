import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FuroPerfil } from "@/lib/domain/sondagem/perfil";

/**
 * Página do perfil longitudinal: erro de leitura é banner de erro acima do
 * desenho e nota do arquivo exportado; falha nos furos é estado de erro (não
 * "nenhum furo"); aviso de parâmetro da URL fica na tela, fora das notas.
 */

const h = vi.hoisted(() => ({ carga: null as unknown }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ getActiveObraContext: async () => ({ projetoId: "p1" }) }));
vi.mock("@/lib/sondagem/perfil_queries", () => ({ carregarFurosPerfil: async () => h.carga }));
vi.mock("../actions", () => ({ ajustarCamadaAction: vi.fn() }));

import PerfilLongitudinalPage from "../perfil/page";

const furo = (n: number, km: number): FuroPerfil => ({
  id: `s${n}`, codigo: `SP-0${n}`, km, cotaBoca: 250, cotaEstimada: false, profFinal: 4, naProf: null, camadas: [],
});

const ERRO_CAMADAS = "Não foi possível carregar as camadas de 2 furos: o perfil está incompleto.";
const URL_TRECHO = { rodovia: "BR-116/BA", km_de: "56", km_ate: "57", corredor: "9999" };

function carga(over: Record<string, unknown> = {}) {
  return { furos: [furo(1, 56), furo(2, 56.2)], detalhes: {}, unidades: [], rodovia: "BR-116/BA", avisos: [], erros: [], falhaFuros: false, ...over };
}

async function renderizar(sp: Record<string, string> = URL_TRECHO) {
  return render(await PerfilLongitudinalPage({ searchParams: Promise.resolve(sp) }));
}

const textosDoDesenho = (c: HTMLElement) =>
  Array.from(c.querySelectorAll("svg[data-perfil-longitudinal] text")).map((t) => t.textContent ?? "").join("\n");

beforeEach(() => {
  h.carga = carga();
});

describe("página do perfil longitudinal", () => {
  it("erro de leitura: banner de erro acima do desenho e nota no desenho exportado", async () => {
    h.carga = carga({ erros: [ERRO_CAMADAS] });
    const { container } = await renderizar();
    const banner = screen.getAllByRole("alert").find((el) => el.textContent?.includes(ERRO_CAMADAS));
    expect(banner).toBeTruthy();
    expect(banner!.hasAttribute("data-perfil-erro")).toBe(true);
    const svg = container.querySelector("svg[data-perfil-longitudinal]")!;
    expect(banner!.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(textosDoDesenho(container)).toContain("o perfil está incompleto");
  });

  it("falha ao ler os furos: estado de erro, não 'nenhum furo'", async () => {
    h.carga = carga({ furos: [], falhaFuros: true, erros: ["Não foi possível carregar os furos do perfil. Recarregue a página."] });
    const { container } = await renderizar();
    expect(container.querySelector("[data-error-state]")).not.toBeNull();
    expect(screen.getByText(/Não foi possível carregar os furos do perfil/)).toBeTruthy();
    expect(screen.queryByText(/Nenhum furo entra neste perfil/)).toBeNull();
  });

  it("aviso de parâmetro da URL fica na tela, mas não nas notas do desenho; aviso da carga vai às notas", async () => {
    h.carga = carga({ avisos: ["Sem distância ao eixo, não entram no corredor: SP-09."] });
    const { container } = await renderizar();
    expect(screen.getByText(/Corredor “9999” fora da faixa/)).toBeTruthy();
    const notas = textosDoDesenho(container);
    expect(notas).not.toMatch(/Corredor/);
    expect(notas).toMatch(/SP-09/);
  });
});
