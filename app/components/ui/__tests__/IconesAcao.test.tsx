import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { teorReal } from "@/lib/domain/usinagem";
import { CalcPopover } from "../CalcPopover";
import { GradeActionBar } from "@/components/fichas/GradeActionBar";
import { LoginForm } from "@/app/(auth)/login/LoginForm";

vi.mock("@/lib/neon/auth-actions", () => ({ entrarAction: vi.fn() }));
vi.mock("@/app/(operacao)/fichas/actions", () => ({
  updateFichaStatusAction: vi.fn(async () => ({ ok: true as const, fichaId: "f" })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/home",
}));
vi.mock("@/lib/logout", () => ({ logoutAction: vi.fn(), registrarDescarteAction: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { BackLink } from "../BackLink";
import { VoltarComHistorico } from "../VoltarComHistorico";
import { ErrorState } from "../ErrorState";
import { FormPanel } from "../FormPanel";
import { Modal } from "../Modal";
import { Topbar, type TopbarContext } from "@/components/shell/Topbar";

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

describe("ícones de ação nos componentes compartilhados", () => {
  it("BackLink: seta de voltar e o nome acessível é só o rótulo", () => {
    render(<BackLink href="/obras" label="Obras" />);
    const link = screen.getByRole("link", { name: "Obras" });
    temIcone(link);
    expect(link).not.toHaveTextContent("‹");
  });

  it("VoltarComHistorico: seta de voltar e o nome acessível é o rótulo", () => {
    render(<VoltarComHistorico fallbackHref="/sondagens" />);
    const botao = screen.getByRole("button", { name: "Voltar" });
    temIcone(botao);
    expect(botao).not.toHaveTextContent("‹");
  });

  it("ErrorState: 'Tentar de novo' leva ícone e mantém o nome", () => {
    render(<ErrorState descricao="falhou" onRetry={() => {}} />);
    temIcone(screen.getByRole("button", { name: "Tentar de novo" }));
  });

  it("FormPanel: botão Fechar tem ícone no lugar do '×' e mantém o nome", () => {
    render(
      <FormPanel title="Nova NF-e" defaultOpen>
        corpo
      </FormPanel>,
    );
    const fechar = screen.getByRole("button", { name: "Fechar" });
    temIcone(fechar);
    expect(fechar).not.toHaveTextContent("×");
  });

  it("FormPanel: pílula '+ Nova NF-e' troca o '+' pelo ícone e mantém o nome acessível", () => {
    render(
      <FormPanel title="Cadastrar nova NF-e" ctaLabel="+ Nova NF-e">
        corpo
      </FormPanel>,
    );
    const botao = screen.getByRole("button", { name: "+ Nova NF-e" });
    temIcone(botao);
    expect(botao).toHaveTextContent(/^Nova NF-e$/);
  });

  it("FormPanel: pílula 'Editar' leva ícone de editar", () => {
    render(
      <FormPanel title="Editar" ctaLabel="Editar" ctaVariant="outline">
        corpo
      </FormPanel>,
    );
    temIcone(screen.getByRole("button", { name: "Editar" }));
  });

  it("FormPanel: pílula sem '+' nem 'Editar' continua sem ícone", () => {
    render(
      <FormPanel title="Trocar senha" ctaLabel="Trocar">
        corpo
      </FormPanel>,
    );
    expect(screen.getByRole("button", { name: "Trocar" }).querySelector("svg")).toBeNull();
  });

  it("Modal: botão Fechar tem ícone no lugar do '✕' e mantém o nome", () => {
    render(
      <Modal open onOpenChange={() => {}} titulo="T">
        corpo
      </Modal>,
    );
    const fechar = screen.getByRole("button", { name: "Fechar" });
    temIcone(fechar);
    expect(fechar).not.toHaveTextContent("✕");
  });

  it("CalcPopover: botão Fechar memória de cálculo tem ícone no lugar do '×'", () => {
    const { container } = render(<CalcPopover {...teorReal({ massaCap: 5_200, massaTotal: 100_000 })} />);
    fireEvent.click(container.querySelector("button[aria-expanded]") as HTMLElement);
    const fechar = screen.getByRole("button", { name: "Fechar memória de cálculo" });
    temIcone(fechar);
    expect(fechar).not.toHaveTextContent("×");
  });

  it("LoginForm: botão Entrar leva ícone e mantém o nome", () => {
    render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    temIcone(screen.getByRole("button", { name: "Entrar" }));
  });

  it("GradeActionBar: Salvar rascunho, Exportar Excel/PDF e Validar levam ícone e mantêm o nome", () => {
    render(
      <GradeActionBar
        fichaId="f1"
        status="em_ensaio"
        podeValidar
        versoes={[]}
        onSaveManual={async () => true}
      />,
    );
    temIcone(screen.getByRole("button", { name: "Salvar rascunho" }));
    temIcone(screen.getByRole("link", { name: "Exportar Excel" }));
    temIcone(screen.getByRole("link", { name: "Exportar PDF (não validado)" }));
    temIcone(screen.getByRole("button", { name: "Validar ficha" }));
    // Sem equivalente na biblioteca: continua só com texto.
    expect(screen.getByRole("button", { name: /Ver histórico/ }).querySelector("svg")).toBeNull();
  });

  it("Topbar: botão do menu do celular mostra ícone e a palavra 'Menu', com o mesmo nome acessível", () => {
    render(<Topbar context={CTX} onAbrirMenu={() => {}} />);
    const botao = screen.getByRole("button", { name: "Abrir menu de navegação" });
    temIcone(botao);
    expect(botao).toHaveTextContent("Menu");
  });
});
