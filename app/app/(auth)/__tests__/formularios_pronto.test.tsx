import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

// Telas de entrada (DECISÃO-230 A3). `entrar` já nasce com o botão desligado até a tela carregar; `esqueci minha senha`
// não nascia: o envio antes de carregar recarregava a página com o e-mail no endereço. A nova senha (convite, recuperação,
// restauração) só desenha o formulário depois de carregar, então "Ativar conta" não existe antes disso.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/neon/auth-actions", () => ({
  solicitarRecuperacaoAction: vi.fn(),
  entrarAction: vi.fn(),
  definirSenhaComTokenAction: vi.fn(),
  linkSenhaValidoAction: vi.fn(),
}));
vi.mock("@/lib/conta/actions", () => ({ restaurarContaComTokenAction: vi.fn() }));
vi.mock("@/lib/lgpd/actions", () => ({ clienteDoConviteAction: vi.fn() }));

import { RecuperarSenhaForm } from "../recuperar-senha/RecuperarSenhaForm";
import { NovaSenhaForm } from "../recuperar-senha/nova/NovaSenhaForm";
import { LoginForm } from "../login/LoginForm";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("Formulários de entrada antes de a parte interativa carregar", () => {
  it("'Esqueci minha senha': o botão de envio nasce desligado", () => {
    const b = doc(renderToString(<RecuperarSenhaForm />)).querySelector('button[type="submit"]')!;
    expect(b.hasAttribute("disabled"), "Sem isto, o envio antes de carregar recarrega a página com o e-mail no endereço.").toBe(true);
  });

  it("'Entrar': o botão já nasce desligado", () => {
    const b = doc(renderToString(<LoginForm nextPath="/home" onLoggedIn={vi.fn()} />)).querySelector('button[type="submit"]')!;
    expect(b.hasAttribute("disabled")).toBe(true);
  });

  it("'Ativar conta': o HTML do servidor não traz o botão (o formulário só aparece depois de carregar e conferir o link)", () => {
    const html = renderToString(<NovaSenhaForm modo="convite" />);
    expect(html).not.toContain("Ativar conta");
    expect(html).toContain("Verificando link");
  });
});
