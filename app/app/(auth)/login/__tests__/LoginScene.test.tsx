import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LoginScene } from "../LoginScene";

// Mock next/navigation useRouter (LoginForm não usa, mas LoginScene usa)
const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push, replace: vi.fn() }),
}));

const entrar = vi.fn();
vi.mock("@/lib/neon/auth-actions", () => ({
  entrarAction: (...a: unknown[]) => entrar(...a),
}));

describe("LoginScene", () => {
  describe("credenciais", () => {
    it("renderiza o LoginForm (a escolha de obra saiu do login, T-207)", () => {
      render(
        <LoginScene
          nextPath="/home"
        />
      );
      // LoginForm tem o subtítulo "Acesse com seu e-mail corporativo."
      expect(
        screen.getByText("Acesse com seu e-mail corporativo.")
      ).toBeInTheDocument();
      expect(screen.queryByText("Selecione a obra")).not.toBeInTheDocument();
    });
  });

  it("T-259: rodapé com links para Privacidade e Termos (passe T259v D1)", () => {
    render(<LoginScene nextPath="/home" />);
    expect(screen.getByRole("link", { name: "Privacidade" })).toHaveAttribute("href", "/privacidade");
    expect(screen.getByRole("link", { name: "Termos" })).toHaveAttribute("href", "/termos");
  });

  describe("estrutura visual", () => {
    it("root usa o fundo bg-parchment do DS", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      const root = container.querySelector("[data-login-scene]") as HTMLElement;
      expect(root.className).toMatch(/bg-parchment/);
    });

    // T-84: card 400 → 380px (medida da DS §Login) e `bg-white` → `bg-paper`,
    // o token — o valor é o mesmo branco, o que muda é a origem.
    it("card 380px com shadow-modal + bg-paper", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      const card = container.querySelector("[data-login-scene] > div.relative");
      expect(card?.className).toMatch(/w-\[380px\]/);
      expect(card?.className).toMatch(/bg-paper/);
      expect(card?.className).toMatch(/shadow-modal/);
    });

    it("marca Estrata.Studio no header do card", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      // Marca SVG multicor + wordmark (não um PNG de logotipo).
      const icon = container.querySelector('[data-brand-icon="multicolor"]');
      expect(icon).not.toBeNull();
      expect(
        container.querySelector('[data-brand-wordmark="full"]')?.textContent
      ).toBe("Estrata.Studio");
    });

    // Símbolo de concessionária é do cliente (tenant), não do produto: não entra no chrome (DS §10.4).
    it("nenhuma marca de concessionária no chrome do login", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      expect(
        container.querySelectorAll(
          'img[src*="folha"], img[src*="ecorodovias"], img[src*="pavicycle-logo"]'
        ).length
      ).toBe(0);
    });

    it("assinatura de endosso do fabricante no rodapé do card", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      expect(container.querySelector("[data-endosso-fabricante]")?.textContent).toBe(
        "by vdc.studio"
      );
      expect(container.textContent).not.toMatch(/VDC Engenharia/i);
    });
  });

  describe("conta cancelada (T-181)", () => {
    it("exibe o aviso como status quando veio de /login?conta=cancelada", () => {
      render(
        <LoginScene
          nextPath="/home"
          contaCancelada
        />
      );
      expect(screen.getByRole("status")).toHaveTextContent("Sua conta foi cancelada.");
    });

    it("não exibe o aviso num login normal", () => {
      render(
        <LoginScene nextPath="/home" />
      );
      expect(screen.queryByText("Sua conta foi cancelada.")).not.toBeInTheDocument();
    });
  });

  describe("timeout por inatividade", () => {
    it("exibe o aviso quando a sessão caiu por inatividade", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
          expiradoPorInatividade
        />
      );
      const aviso = container.querySelector("[data-sessao-expirada]");
      expect(aviso).not.toBeNull();
      expect(aviso?.textContent).toContain("1");
      expect(aviso?.getAttribute("role")).toBe("status");
    });

    it("não exibe o aviso num login normal", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
        />
      );
      expect(container.querySelector("[data-sessao-expirada]")).toBeNull();
    });

    it("fica no rodapé do card, depois do formulário, sem cara de alerta", () => {
      const { container } = render(
        <LoginScene
          nextPath="/home"
          expiradoPorInatividade
        />
      );
      const aviso = container.querySelector(
        "[data-sessao-expirada]"
      ) as HTMLElement;
      const form = container.querySelector("form") as HTMLElement;
      // Ordem no DOM = ordem visual aqui (sem reordenação por CSS).
      expect(
        form.compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // Peso baixo: texto secundário, sem caixa/borda/fundo de alerta.
      expect(aviso.className).toContain("text-lichen");
      expect(aviso.className).not.toMatch(/bg-status|border/);
    });
  });
});

describe("LoginScene — escolha de cliente do Master Admin (T-209)", () => {
  async function logar() {
    render(<LoginScene nextPath="/home" />);
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "m@vdc.test" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha123" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  }

  it("Master Admin vai para /clientes", async () => {
    push.mockClear();
    refresh.mockClear();
    entrar.mockResolvedValueOnce({ ok: true, escolherCliente: true });
    await logar();
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/clientes"));
  });

  it("F2: Master Admin com tela de origem vai para /clientes levando o next (a escolha do cliente continua obrigatória)", async () => {
    push.mockClear();
    entrar.mockResolvedValueOnce({ ok: true, escolherCliente: true });
    render(<LoginScene nextPath="/fichas/f1?aba=1" />);
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "m@vdc.test" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha123" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/clientes?next=%2Ffichas%2Ff1%3Faba%3D1"));
  });

  it("usuário comum só atualiza a rota (page.tsx redireciona)", async () => {
    push.mockClear();
    refresh.mockClear();
    entrar.mockResolvedValueOnce({ ok: true, escolherCliente: false });
    await logar();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });
});
