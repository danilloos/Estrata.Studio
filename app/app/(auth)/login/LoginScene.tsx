"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { pedirLimpezaCachePaginas } from "@/lib/offline/sw_limpar";
import { AuthCardShell } from "../AuthCardShell";
import { LoginForm } from "./LoginForm";

interface LoginSceneProps {
  nextPath: string;
  /**
   * `true` quando o middleware derrubou a sessão por 1h de inatividade
   * (`/login?motivo=inatividade`). Sem este aviso o usuário volta ao login
   * sem entender por quê e assume que o sistema deslogou sozinho por bug.
   */
  expiradoPorInatividade?: boolean;
  /** `true` em `/login?conta=cancelada` — o usuário acabou de cancelar a conta (T-181). */
  contaCancelada?: boolean;
}

/**
 * Container client do login: moldura das telas públicas com o LoginForm.
 *
 * Após login bem-sucedido (LoginForm.onLoggedIn), faz router.refresh() para
 * reexecutar o Server Component page.tsx — que, agora com sessão, redireciona
 * para /home ou /obras (a escolha de obra saiu do login, T-207).
 */
export function LoginScene({
  nextPath,
  expiradoPorInatividade = false,
  contaCancelada = false,
}: LoginSceneProps) {
  const router = useRouter();
  // Chegar em /login = sem sessão válida: o SW apaga as páginas cacheadas.
  useEffect(() => {
    pedirLimpezaCachePaginas();
  }, []);
  function handleLoggedIn(escolherCliente: boolean) {
    // T-209: Master Admin escolhe o cliente antes de qualquer outra tela.
    if (escolherCliente) {
      // A escolha do cliente é obrigatória; a tela de origem (se houver) segue junto até a escolha de obra.
      router.push(nextPath !== "/home" ? `/clientes?next=${encodeURIComponent(nextPath)}` : "/clientes");
      router.refresh();
      return;
    }
    // Força server round-trip: page.tsx redireciona quem já tem sessão.
    router.refresh();
  }

  return (
    <AuthCardShell dataScene="login" entrada>
      <LoginForm nextPath={nextPath} onLoggedIn={handleLoggedIn} />

      {/* Sessão expirada: aviso de rodapé, não alerta de topo — é
          explicação do porquê de estar aqui, não erro a corrigir. Fica
          abaixo do formulário, com peso visual baixo. */}
      {expiradoPorInatividade && (
        <p
          role="status"
          data-sessao-expirada
          className="mt-5 text-[12px] leading-snug text-lichen"
        >
          Sua sessão foi encerrada após 1&nbsp;hora sem atividade. Entre
          novamente para continuar.
        </p>
      )}

      {contaCancelada && (
        <p
          role="status"
          data-conta-cancelada
          className="mt-5 text-[12px] leading-snug text-lichen"
        >
          Sua conta foi cancelada.
        </p>
      )}
    </AuthCardShell>
  );
}
