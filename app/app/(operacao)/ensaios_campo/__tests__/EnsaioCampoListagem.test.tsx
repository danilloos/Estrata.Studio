/**
 * T-49 — `EnsaioCampoListagem` depois que paginação e filtro viraram server
 * state (`?pageCampo=&tipoCampo=`).
 *
 * Este arquivo não existia: o componente não tinha teste nenhum, e foi por
 * isso que a troca do filtro de client para servidor não quebrou nada. O
 * risco que ele passa a cobrir é justamente esse — trocar o contrato de um
 * componente sem rede de proteção.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const patchSearchParams = vi.fn();
vi.mock("@/lib/hooks/usePatchSearchParams", () => ({
  usePatchSearchParams: () => patchSearchParams,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

import { EnsaioCampoListagem } from "../EnsaioCampoListagem";
import type { EnsaioCampoListRow } from "@/lib/ensaio_campo/schema";

function buildRow(over: Partial<EnsaioCampoListRow> = {}): EnsaioCampoListRow {
  return {
    id: "ec-1",
    data_ensaio: "2026-09-01",
    tipo_ensaio: "densidade_in_situ",
    trecho_rodovia: "BR-116",
    trecho_km_inicial: 100,
    trecho_km_final: 105,
    aplicacao_id: null,
    responsavel: "Fulano",
    laboratorio: null,
    observacao: null,
    cp_count: 3,
    conformidade: "conforme",
    ...over,
  };
}

beforeEach(() => {
  patchSearchParams.mockClear();
});

describe("EnsaioCampoListagem — paginação e filtro server-side (T-49)", () => {
  it("renderiza exatamente as linhas recebidas, sem filtrar no client", () => {
    // O servidor já devolveu a página certa sob o filtro certo. Um
    // `.filter()` aqui esconderia linha da própria página.
    render(
      <EnsaioCampoListagem
        rows={[
          buildRow({ id: "ec-1", tipo_ensaio: "densidade_in_situ" }),
          buildRow({ id: "ec-2", tipo_ensaio: "granulometria" }),
        ]}
        filtroTipo="densidade_in_situ"
        page={1}
        total={2}
      />
    );

    // 2 linhas na tabela, apesar de `filtroTipo` nomear só uma delas.
    const linhas = document
      .querySelector('[data-testid="ensaio-campo-data-table"]')
      ?.querySelectorAll("tbody tr");
    expect(linhas?.length).toBe(2);
  });

  it("trocar o tipo grava `tipoCampo` na URL e volta pra primeira página", () => {
    render(
      <EnsaioCampoListagem rows={[buildRow()]} filtroTipo="todos" page={3} total={120} />
    );

    fireEvent.click(screen.getByText("Granulometria"));

    // `pageCampo: null` é o ponto: sem isso, filtrar na página 3 deixaria o
    // usuário numa página que talvez não exista sob o novo filtro.
    expect(patchSearchParams).toHaveBeenCalledWith({
      tipoCampo: "granulometria",
      pageCampo: null,
    });
  });

  it('"Todos" remove o filtro da URL em vez de gravar a string "todos"', () => {
    render(
      <EnsaioCampoListagem
        rows={[buildRow()]}
        filtroTipo="granulometria"
        page={1}
        total={5}
      />
    );

    fireEvent.click(screen.getByText("Todos"));

    expect(patchSearchParams).toHaveBeenCalledWith({
      tipoCampo: null,
      pageCampo: null,
    });
  });

  it("pagina com `pageCampo`, não com `page` — a aba Laboratório usa `page`", () => {
    // As 2 abas são carregadas no MESMO Promise.all do Server Component;
    // compartilhar o param faria paginar uma paginar a query da outra.
    render(<EnsaioCampoListagem rows={[buildRow()]} filtroTipo="todos" page={1} total={120} />);

    const proxima = screen.getByText(/próxima/i);
    fireEvent.click(proxima);

    expect(patchSearchParams).toHaveBeenCalledWith({ pageCampo: "2" });
  });

  it("some com a paginação quando tudo cabe numa página", () => {
    render(<EnsaioCampoListagem rows={[buildRow()]} filtroTipo="todos" page={1} total={1} />);

    expect(document.querySelector("[data-pagination]")).toBeNull();
  });

  it("o contador usa o total sob o filtro, não o tamanho da página", () => {
    render(<EnsaioCampoListagem rows={[buildRow()]} filtroTipo="todos" page={2} total={120} />);

    // Escopado no cabeçalho — `120` também aparece na barra de paginação.
    const cabecalho = screen.getByRole("heading", { level: 2 });
    expect(cabecalho.textContent).toMatch(/120 registros/);
  });
});
