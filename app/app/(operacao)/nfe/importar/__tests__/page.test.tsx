/** Página /nfe/importar: quem não grava recebe o aviso de consulta, como nas outras páginas de importação. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ pode: vi.fn() }));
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
vi.mock("@/lib/nfe/queries", () => ({ listLigantes: async () => [{ id: "l1", nome: "CAP 50/70" }] }));
vi.mock("@/lib/usina/queries", () => ({ listUsinas: async () => [{ id: "u1", nome: "Usina Alfa" }] }));
vi.mock("@/lib/tanque_ligante/queries", () => ({ listTanquesForSelect: async () => [] }));
vi.mock("../../actions", () => ({ analisarArquivoNfeAction: vi.fn(), gravarArquivoNfeAction: vi.fn() }));

import Pagina from "../page";

beforeEach(() => h.pode.mockReset());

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
  });
});
