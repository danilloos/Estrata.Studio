import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/home",
}));
vi.mock("@/lib/logout", () => ({ logoutAction: vi.fn(), registrarDescarteAction: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));
vi.mock("@/lib/usina/actions", () => ({
  definirCodigoUsinaAction: vi.fn(),
  sugerirCodigoUsinaAction: vi.fn(),
}));
vi.mock("@/lib/descarga/actions", () => ({ reabrirAplicacaoAction: vi.fn() }));

import { Topbar, type TopbarContext } from "@/components/shell/Topbar";
import { Dropzone } from "../Dropzone";
import { AvisoConviteSemEmail } from "@/app/(admin)/admin/usuarios/AvisoConviteSemEmail";
import { ReabrirAplicacao } from "@/app/(operacao)/aplicacoes/[id]/ReabrirAplicacao";
import { DefinirCodigoUsina } from "@/app/(operacao)/usinas/DefinirCodigoUsina";
import { EtiquetaEquipamento } from "@/app/(operacao)/equipamentos/[id]/EtiquetaEquipamento";
import { FormPanel } from "../FormPanel";
import { NovaFichaLink } from "@/app/(operacao)/fichas/NovaFichaLink";

/** Ícone da biblioteca de ação: um `svg` escondido do leitor de tela dentro do botão. */
function temIcone(el: HTMLElement) {
  const svg = el.querySelector("svg");
  expect(svg).not.toBeNull();
  expect(svg?.getAttribute("aria-hidden")).toBe("true");
}

const CTX: TopbarContext = {
  concessoes: [],
  logoUrl: null,
  tenantNome: "Cliente Exemplo",
  trechoNome: "",
  userInitials: "AM",
  userNome: "Ana Martins",
  userRole: "gestor",
};

describe("ícones de ação nas telas", () => {
  it("Topbar: botão de busca mostra o ícone e não o caractere, e mantém o nome", () => {
    render(<Topbar context={CTX} onAbrirMenu={() => {}} />);
    const busca = screen.getByRole("button", { name: "Buscar (⌘K)" });
    temIcone(busca);
    expect(busca).not.toHaveTextContent("⌕");
  });

  it("Dropzone: remover arquivo é o ícone de excluir, com nome 'Remover <arquivo>'", () => {
    const f = new File(["x"], "x.pdf", { type: "application/pdf" });
    render(<Dropzone onFiles={() => {}} />);
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [f] } });
    const remover = screen.getByRole("button", { name: "Remover x.pdf" });
    temIcone(remover);
    expect(remover).not.toHaveTextContent("×");
  });

  it("AvisoConviteSemEmail: 'Copiar link' leva o ícone de copiar", () => {
    render(<AvisoConviteSemEmail link="https://exemplo.test/convite" />);
    temIcone(screen.getByRole("button", { name: "Copiar link" }));
  });

  it("ReabrirAplicacao: 'Reabrir aplicação' leva o ícone de reabrir", () => {
    render(<ReabrirAplicacao aplicacaoId="a1" />);
    temIcone(screen.getByRole("button", { name: "Reabrir aplicação" }));
  });

  it("DefinirCodigoUsina: 'Salvar' leva o ícone de salvar", () => {
    render(<DefinirCodigoUsina usinaId="u1" nome="Usina Exemplo" />);
    temIcone(screen.getByRole("button", { name: "Salvar" }));
  });

  it("EtiquetaEquipamento: 'Imprimir etiqueta QR' troca o emoji pelo ícone de imprimir", () => {
    render(<EtiquetaEquipamento qrValue="q" codigo="EQ-1" descricao="d" marca={null} />);
    const botao = screen.getByTestId("equipamento-btn-etiqueta");
    temIcone(botao);
    expect(botao).not.toHaveTextContent("🖨");
    expect(botao).toHaveTextContent("Imprimir etiqueta QR");
  });

  it("NovaFichaLink: '+ Nova ficha' troca o '+' pelo ícone de novo", () => {
    render(<NovaFichaLink />);
    const link = screen.getByRole("link", { name: /Nova ficha/ });
    temIcone(link);
    expect(link).not.toHaveTextContent("+");
  });

  it("FormPanel segue com o ícone de novo (regressão da fatia anterior)", () => {
    render(
      <FormPanel title="Cadastrar" ctaLabel="+ Novo">
        corpo
      </FormPanel>,
    );
    temIcone(screen.getByRole("button", { name: "+ Novo" }));
  });
});
