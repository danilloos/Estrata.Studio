import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovaSenhaForm } from "../NovaSenhaForm";
import { MSG_ACEITE_OBRIGATORIO } from "@/lib/lgpd/termos";

// §Migracao-Neon §3: o link traz `?token=` de uso único emitido pelo app; o
// submit troca token + senha numa Server Action que já abre a sessão.
const definirSenha = vi.fn();
const push = vi.fn();
const linkValido = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/neon/auth-actions", () => ({
  definirSenhaComTokenAction: (token: string, senha: string, aceite?: unknown) => definirSenha(token, senha, aceite),
  linkSenhaValidoAction: (token: string) => linkValido(token),
}));
// T-269: o convite mostra a política do cliente que convidou.
vi.mock("@/lib/lgpd/actions", () => ({
  clienteDoConviteAction: async () => ({ nome: "Acme Rodovias", slug: "acme" }),
}));
// T-181: o modo "restauracao" troca o token por senha + nome e reativa a conta.
const restaurar = vi.fn();
vi.mock("@/lib/conta/actions", () => ({
  restaurarContaComTokenAction: (token: string, senha: string, nome: string, email: string) =>
    restaurar(token, senha, nome, email),
}));

function abrirCom(url: string, modo?: "recuperacao" | "convite" | "restauracao") {
  window.history.replaceState(null, "", url);
  return render(<NovaSenhaForm modo={modo} />);
}

describe("NovaSenhaForm", () => {
  beforeEach(() => {
    definirSenha.mockReset();
    linkValido.mockReset().mockResolvedValue(true);
    restaurar.mockReset();
    push.mockReset();
    vi.useRealTimers();
  });

  it("link de convite com token mostra o form e tira o token da URL", async () => {
    abrirCom("/convite?token=tok-convite", "convite");

    expect(await screen.findByLabelText("Nova senha")).toBeInTheDocument();
    expect(screen.getByText(/bem-vindo ao pavitrack\.studio/i)).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("sem token na URL, convite mostra link inválido com instrução do admin", async () => {
    abrirCom("/convite", "convite");

    expect(await screen.findByText(/link inválido ou expirado/i)).toBeInTheDocument();
    expect(screen.getByText(/reenviar o convite/i)).toBeInTheDocument();
  });

  it("sem token na URL, recuperação mostra link inválido apontando para /recuperar-senha", async () => {
    abrirCom("/recuperar-senha/nova");

    expect(await screen.findByText(/link inválido ou expirado/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /recuperar senha/i })).toHaveAttribute(
      "href",
      "/recuperar-senha"
    );
  });

  it("com token, recuperação mostra o form", async () => {
    abrirCom("/recuperar-senha/nova?token=tok-1");
    expect(await screen.findByLabelText("Nova senha")).toBeInTheDocument();
  });

  // P-11: o token é conferido (sem consumir) ao abrir a tela.
  it("token já usado ou vencido: mostra o aviso e nenhum campo", async () => {
    linkValido.mockResolvedValueOnce(false);
    abrirCom("/convite?token=tok-usado", "convite");
    expect(await screen.findByText(/link inválido ou expirado/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(linkValido).toHaveBeenCalledWith("tok-usado");
  });

  it("senha curta mostra erro sem chamar a action", async () => {
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "123" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/pelo menos 8/i);
    expect(definirSenha).not.toHaveBeenCalled();
  });

  it("senhas diferentes mostra erro sem chamar a action", async () => {
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "outrasenha1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/não coincidem/i);
    expect(definirSenha).not.toHaveBeenCalled();
  });

  it("senhas válidas e iguais chamam a action com o token da URL e entram no app", async () => {
    definirSenha.mockResolvedValue({ ok: true });
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    await waitFor(() => expect(definirSenha).toHaveBeenCalledWith("tok-1", "senhagrande1", undefined));
    expect(await screen.findByText(/senha alterada/i)).toBeInTheDocument();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"), { timeout: 3000 });
  });

  it("no modo convite, o sucesso diz 'Conta ativada'", async () => {
    definirSenha.mockResolvedValue({ ok: true });
    abrirCom("/convite?token=tok-c", "convite");
    await screen.findByLabelText("Nova senha");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(await screen.findByLabelText(/li e aceito a política de privacidade de acme rodovias/i));
    fireEvent.click(screen.getByLabelText(/declaro ter 18 anos ou mais/i));
    fireEvent.click(screen.getByRole("button", { name: /ativar conta/i }));

    expect(await screen.findByText(/conta ativada/i)).toBeInTheDocument();
    expect(definirSenha).toHaveBeenCalledWith("tok-c", "senhagrande1", { politica: true, maior18: true });
  });

  // Causa do teste intermitente "modo restauração > erro da action...": o timer de 1,5 s do sucesso não era cancelado
  // ao desmontar a tela, e o `push("/")` de um teste anterior caía dentro de outro (o `push` do mock é compartilhado).
  // No app real é o mesmo defeito: quem saiu da tela dentro desse 1,5 s era arrastado para `/`.
  it("sair da tela antes do redirecionamento de 1,5 s cancela a navegação", async () => {
    definirSenha.mockResolvedValue({ ok: true });
    const { unmount } = abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    // Encurta só o timer do redirecionamento (1500 ms -> 50 ms) para o teste não esperar 1,5 s; clearTimeout segue real.
    const original = globalThis.setTimeout;
    const espia = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
      original(fn as () => void, ms === 1500 ? 50 : ms, ...args)) as typeof setTimeout);
    try {
      fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));
      expect(await screen.findByText(/senha alterada/i)).toBeInTheDocument();
      expect(espia).toHaveBeenCalledWith(expect.any(Function), 1500);

      unmount();
      await new Promise((r) => original(r, 300));

      expect(push).not.toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  it("T-269: a caixa de aceite aponta para a política do cliente que convidou", async () => {
    abrirCom("/convite?token=tok-c", "convite");
    const link = await screen.findByRole("link", { name: "Política de Privacidade" });
    expect(link).toHaveAttribute("href", "/privacidade/acme");
  });

  it("T-259: convite sem as duas caixas marcadas não chama a action", async () => {
    abrirCom("/convite?token=tok-c", "convite");
    await screen.findByLabelText("Nova senha");
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });

    fireEvent.click(screen.getByRole("button", { name: /ativar conta/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/aceite a política.*18 anos/i);

    fireEvent.click(await screen.findByLabelText(/li e aceito a política de privacidade de acme rodovias/i)); // só uma das duas
    fireEvent.click(screen.getByRole("button", { name: /ativar conta/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/18 anos/i);
    expect(definirSenha).not.toHaveBeenCalled();
  });

  it("T-259: recuperação de senha não mostra as caixas de aceite", async () => {
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");
    expect(screen.queryByLabelText(/declaro ter 18 anos/i)).not.toBeInTheDocument();
  });

  it("recuperação de conta que nunca definiu senha: o servidor exige o aceite e a tela passa a oferecer as caixas", async () => {
    // Servidor decide: sem senha anterior e sem aceite, recusa com MSG_ACEITE_OBRIGATORIO sem gastar o token.
    definirSenha.mockImplementation(async (_t: string, _s: string, aceite?: { politica: boolean; maior18: boolean }) =>
      aceite?.politica && aceite?.maior18 ? { ok: true } : { ok: false, error: MSG_ACEITE_OBRIGATORIO }
    );
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    // Sem a saída, o usuário ficaria com a mensagem e nenhuma caixa para marcar.
    const politica = await screen.findByLabelText(/li e aceito a política de privacidade de acme rodovias/i);
    expect(screen.getByRole("alert")).toHaveTextContent(MSG_ACEITE_OBRIGATORIO);

    fireEvent.click(politica);
    fireEvent.click(screen.getByLabelText(/declaro ter 18 anos ou mais/i));
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    await waitFor(() =>
      expect(definirSenha).toHaveBeenLastCalledWith("tok-1", "senhagrande1", { politica: true, maior18: true })
    );
    expect(await screen.findByText(/senha alterada/i)).toBeInTheDocument();
  });

  it("recuperação oferecendo as caixas sem marcá-las não chama de novo a action", async () => {
    definirSenha.mockResolvedValue({ ok: false, error: MSG_ACEITE_OBRIGATORIO });
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));
    await screen.findByLabelText(/declaro ter 18 anos ou mais/i);
    expect(definirSenha).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(MSG_ACEITE_OBRIGATORIO);
    expect(definirSenha).toHaveBeenCalledTimes(1);
  });

  it("outro erro da action na recuperação não faz aparecer as caixas", async () => {
    definirSenha.mockResolvedValue({ ok: false, error: "Este link expirou ou já foi usado. Peça um novo." });
    abrirCom("/recuperar-senha/nova?token=tok-1");
    await screen.findByLabelText("Nova senha");
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));
    await screen.findByRole("alert");
    expect(screen.queryByLabelText(/declaro ter 18 anos/i)).not.toBeInTheDocument();
  });

  it("token expirado/usado (recusado pela action) é mostrado como alerta", async () => {
    definirSenha.mockResolvedValue({
      ok: false,
      error: "Este link expirou ou já foi usado. Peça um novo.",
    });
    abrirCom("/recuperar-senha/nova?token=tok-velho");
    await screen.findByLabelText("Nova senha");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/expirou ou já foi usado/i);
    expect(push).not.toHaveBeenCalled();
  });

  describe("modo restauração (T-181)", () => {
    function preencherRestauracao(nome: string, email = "ana@exemplo.com.br") {
      fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: email } });
      fireEvent.change(screen.getByLabelText("Nome"), { target: { value: nome } });
      fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senhagrande1" } });
      fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "senhagrande1" } });
      fireEvent.click(screen.getByRole("button", { name: /restaurar conta/i }));
    }

    it("sem token, aponta para /restaurar-conta", async () => {
      abrirCom("/restaurar-conta/nova", "restauracao");

      expect(await screen.findByText(/link inválido ou expirado/i)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /restaurar conta/i })).toHaveAttribute(
        "href",
        "/restaurar-conta"
      );
    });

    it("com token pede e-mail, nome, nova senha e confirmação, e tira o token da URL", async () => {
      abrirCom("/restaurar-conta/nova?token=tok-r", "restauracao");

      expect(await screen.findByLabelText("Nome")).toBeInTheDocument();
      expect(screen.getByLabelText("E-mail")).toHaveAttribute("type", "email");
      expect(screen.getByLabelText("Nova senha")).toBeInTheDocument();
      expect(screen.getByLabelText("Confirmar senha")).toBeInTheDocument();
      expect(window.location.search).toBe("");
    });

    it("e-mail vazio mostra erro sem chamar a action (T-191c)", async () => {
      abrirCom("/restaurar-conta/nova?token=tok-r", "restauracao");
      await screen.findByLabelText("Nome");

      preencherRestauracao("Ana Martins", "  ");

      expect(await screen.findByRole("alert")).toHaveTextContent(/informe o e-mail/i);
      expect(restaurar).not.toHaveBeenCalled();
    });

    it("recuperação não pede e-mail", async () => {
      abrirCom("/recuperar-senha/nova?token=tok-1");
      await screen.findByLabelText("Nova senha");
      expect(screen.queryByLabelText("E-mail")).not.toBeInTheDocument();
    });

    it("nome vazio mostra erro sem chamar a action", async () => {
      abrirCom("/restaurar-conta/nova?token=tok-r", "restauracao");
      await screen.findByLabelText("Nome");

      preencherRestauracao("  ");

      expect(await screen.findByRole("alert")).toHaveTextContent(/informe seu nome/i);
      expect(restaurar).not.toHaveBeenCalled();
    });

    it("chama restaurarContaComTokenAction(token, senha, nome, email) e entra no app", async () => {
      restaurar.mockResolvedValue({ ok: true });
      abrirCom("/restaurar-conta/nova?token=tok-r", "restauracao");
      await screen.findByLabelText("Nome");

      preencherRestauracao("Ana Martins");

      await waitFor(() =>
        expect(restaurar).toHaveBeenCalledWith("tok-r", "senhagrande1", "Ana Martins", "ana@exemplo.com.br")
      );
      expect(definirSenha).not.toHaveBeenCalled();
      expect(await screen.findByText(/conta restaurada/i)).toBeInTheDocument();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/"), { timeout: 3000 });
    });

    it("erro da action aparece como alerta e não navega", async () => {
      restaurar.mockResolvedValue({
        ok: false,
        error: "Este link expirou ou já foi usado. Peça um novo.",
      });
      abrirCom("/restaurar-conta/nova?token=tok-r", "restauracao");
      await screen.findByLabelText("Nome");

      preencherRestauracao("Ana Martins");

      expect(await screen.findByRole("alert")).toHaveTextContent(/expirou ou já foi usado/i);
      expect(push).not.toHaveBeenCalled();
    });
  });
});
