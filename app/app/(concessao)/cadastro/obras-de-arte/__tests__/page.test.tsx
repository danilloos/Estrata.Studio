import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Página /cadastro/obras-de-arte: lista só de leitura das obras da concessão. Todo usuário com vínculo vê; não há
 * botão de escrita (a carga é privada, pela função do banco).
 */
const h = vi.hoisted(() => ({
  concessoes: [{ id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" }] as { id: string; nome: string }[],
  lista: { ok: true, obras: [] } as unknown,
  virada: null as string | null,
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false }),
}));
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: async () => h.concessoes }));
vi.mock("@/lib/cadastro/eixo/queries", () => ({ viradaVigenteEm: async () => h.virada }));
vi.mock("@/lib/cadastro/obras/queries", () => ({ listarObrasDeArte: async () => h.lista }));

import ObrasDeArtePagina from "../page";

const C = "11111111-1111-1111-1111-111111111111";

async function abrir(concessao?: string) {
  return render(await ObrasDeArtePagina({ searchParams: Promise.resolve({ concessao }) }));
}

beforeEach(() => {
  h.concessoes = [{ id: C, nome: "Concessão Exemplo" }];
  h.lista = { ok: true, obras: [] };
  h.virada = null;
});

describe("página /cadastro/obras-de-arte", () => {
  it("título, grupo do menu e as abas do Cadastro com esta aba marcada", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Obras de arte" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Obras de arte" })).toHaveAttribute("aria-current", "page");
  });

  it("lista vazia: diz por que está vazia e o que fazer", async () => {
    await abrir();
    expect(screen.getByText("Nenhuma obra de arte cadastrada")).toBeInTheDocument();
    expect(screen.getByText(/carga do inventário/i)).toBeInTheDocument();
    expect(screen.getByText(/administrador/i)).toBeInTheDocument();
  });

  it("com obras: mostra a tabela e nenhum controle de escrita", async () => {
    h.lista = {
      ok: true,
      obras: [{ id: "a", rodovia: "RD-001", uf: "BA", tipo: "ponte", nome: "Ponte do Rio Claro", kmInicial: 10, kmFinal: 10.12, extensaoM: 120 }],
    };
    await abrir();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Ponte do Rio Claro")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("falha na leitura: mensagem de erro com o que fazer", async () => {
    h.lista = { ok: false };
    await abrir();
    expect(screen.getByText(/recarregue a página/i)).toBeInTheDocument();
  });

  it("sem concessão disponível: diz que o acesso não inclui nenhuma", async () => {
    h.concessoes = [];
    await abrir();
    expect(screen.getByText("Nenhuma concessão disponível")).toBeInTheDocument();
  });

  it("várias concessões e nenhuma escolhida: pede para escolher, com links para esta rota", async () => {
    h.concessoes = [
      { id: C, nome: "Concessão Exemplo" },
      { id: "22222222-2222-2222-2222-222222222222", nome: "Outra Concessão" },
    ];
    await abrir();
    expect(screen.getByRole("link", { name: "Outra Concessão" })).toHaveAttribute(
      "href",
      "/cadastro/obras-de-arte?concessao=22222222-2222-2222-2222-222222222222"
    );
  });
});
