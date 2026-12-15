"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { pedirLimpezaCachePaginas } from "@/lib/offline/sw_limpar";
import { BrandIcon, BrandWordmark, ManufacturerEndorsement } from "@/components/brand/BrandMark";
import { getBuildNumber } from "@/lib/build-info";
import { NOME_PRODUTO } from "@/lib/brand";
import { LinksLegais } from "@/components/legal/LinksLegais";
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
 * Container client do login: card com o LoginForm.
 *
 * Após login bem-sucedido (LoginForm.onLoggedIn), faz router.refresh() para
 * reexecutar o Server Component page.tsx — que, agora com sessão, redireciona
 * para /home ou /obras (a escolha de obra saiu do login, T-207).
 *
 * Visual: card 400px centralizado sobre verde `bg-halo` com gradientes
 * radiais (sem marca d'água). Ver `DESIGN.md`.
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
    <main
      data-login-scene
      className="min-h-screen w-full flex items-center justify-center bg-halo relative overflow-hidden"
    >
      {/* T-84: as marcas d'água de folha saíram. O cliente é um
          TENANT do produto, não a marca dele — o DS proíbe cor/símbolo de
          concessionária no chrome do PaviCycle.Studio. O que restou
          é o gradiente halo, que é da marca e só aparece aqui e no loader. */}

      <div className="relative w-[380px] bg-paper rounded-xl shadow-modal px-[34px] pt-9 pb-[26px]">
        {/* Marca — ícone multicor + wordmark, escala de marketing */}
        <div className="flex flex-col items-center gap-3 mb-[26px]">
          <BrandIcon size={44} />
          <BrandWordmark size={28} />
        </div>

        <LoginForm nextPath={nextPath} onLoggedIn={handleLoggedIn} />

        {/* Sessão expirada: aviso de rodapé, não alerta de topo — é
            explicação do porquê de estar aqui, não erro a corrigir. Fica
            abaixo do formulário, com peso visual baixo. */}
        {expiradoPorInatividade && (
          <p
            role="status"
            data-sessao-expirada
            className="mt-5 text-center text-[11.5px] leading-snug text-lichen"
          >
            Sua sessão foi encerrada após 1&nbsp;hora sem atividade. Entre
            novamente para continuar.
          </p>
        )}

        {contaCancelada && (
          <p
            role="status"
            data-conta-cancelada
            className="mt-5 text-center text-[11.5px] leading-snug text-lichen"
          >
            Sua conta foi cancelada.
          </p>
        )}

        {/* Endosso — ordem fixa da DS; o fabricante nunca domina, só assina. */}
        <p className="mt-7 pt-4 border-t border-data text-center text-[12px] text-stone">
          <span className="font-display font-medium tracking-tight">{NOME_PRODUTO}</span>{" "}
          <ManufacturerEndorsement />
        </p>
        <LinksLegais className="mt-2" />
        <p
          data-build-number
          className="mt-1 text-center font-mono text-[9px] text-mist"
        >
          Build {getBuildNumber()}
        </p>
      </div>
    </main>
  );
}
