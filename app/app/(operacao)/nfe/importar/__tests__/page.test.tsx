/** Página /nfe/importar: quem não grava recebe o aviso de consulta, como nas outras páginas de importação. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ pode: vi.fn(), pedidos: vi.fn(), fornecedores: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeEscrever: h.pode,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/nfe/queries", () => ({ listFornecedores: () => h.fornecedores() }));
vi.mock("@/lib/ligante_conta/queries", () => ({ lerPedidosEmAberto: (...a: unknown[]) => h.pedidos(...a) }));
vi.mock("@/lib/tanque_ligante/queries", () => ({ listTanquesForSelect: async () => [] }));
vi.mock("../../actions", () => ({ analisarArquivoNfeAction: vi.fn(), gravarArquivoNfeAction: vi.fn() }));

import Pagina from "../page";

beforeEach(() => {
  h.pode.mockReset();
  h.pedidos.mockReset();
  h.pedidos.mockResolvedValue({ ok: true, pedidos: [] });
  h.fornecedores.mockReset();
  h.fornecedores.mockResolvedValue([{ id: "f1", nome: "Distribuidora Exemplo", cnpj: null }]);
});

describe("/nfe/importar", () => {
  it("quem não grava vê o aviso de consulta e nenhuma área de envio", async () => {
    h.pode.mockResolvedValue(false);
    render(await Pagina());
    expect(screen.getByTestId("so-consulta")).toHaveTextContent("só de consulta");
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("quem grava vê a área de envio", async () => {
    h.pode.mockResolvedValue(true);
    render(await Pagina());
    expect(screen.queryByTestId("so-consulta")).toBeNull();
    expect(document.querySelector('input[type="file"]')).not.toBeNull();
    expect(h.pode).toHaveBeenCalledWith("obra-1");
    expect(h.pedidos).toHaveBeenCalledWith("obra-1");
  });

  it("falha ao ler os fornecedores homologados mostra a frase de leitura, não uma lista vazia", async () => {
    h.pode.mockResolvedValue(true);
    h.fornecedores.mockResolvedValue(null);
    render(await Pagina());
    expect(screen.getByTestId("nfe-fornecedores-erro")).toHaveTextContent("fornecedores");
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("falha ao ler os pedidos mostra a frase no lugar da área de envio", async () => {
    h.pode.mockResolvedValue(true);
    h.pedidos.mockResolvedValue({ ok: false, error: "Não foi possível ler os pedidos." });
    render(await Pagina());
    expect(screen.getByTestId("nfe-pedidos-erro")).toHaveTextContent("Não foi possível ler os pedidos.");
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});
