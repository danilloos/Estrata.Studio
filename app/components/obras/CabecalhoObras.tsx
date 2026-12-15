"use client";

import type { ReactNode } from "react";
import { sairManual } from "@/lib/offline/logout";
import type { MarcaCliente as Marca } from "@/lib/obra/marca";
import { MarcaCliente } from "./MarcaCliente";
import { MenuConta } from "./MenuConta";

export interface CabecalhoObrasProps {
  titulo: string;
  marca: Marca;
  concessaoId: string | null;
  /** Com e-mail aparece o menu da conta (com "Sair"); sem, não. */
  userEmail?: string | null;
  /** Usuário da sessão (o servidor entrega): o "Sair" apaga só os rascunhos dele. */
  userId?: string | null;
  /** Links e botões de ação, depois do título. */
  children?: ReactNode;
}

/**
 * Cabeçalho de `/obras` e `/painel` (T-212, SPECS §Home-Obras §15): título e ações à esquerda;
 * logos do cliente e da concessão e o menu da conta à direita. Abaixo de 640 px a marca vem primeiro.
 */
export function CabecalhoObras({ titulo, marca, concessaoId, userEmail, userId, children }: CabecalhoObrasProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-data bg-paper px-4 py-2">
      <div data-testid="cabecalho-titulo" className="order-2 mr-auto flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 sm:order-1">
        <h1 className="font-display text-[18px] font-bold text-forest-ink">{titulo}</h1>
        {children}
      </div>
      <div data-testid="cabecalho-marca" className="order-1 flex w-full min-w-0 items-center justify-end gap-3 sm:order-2 sm:w-auto">
        <MarcaCliente marca={marca} concessaoId={concessaoId} />
        {userEmail && <MenuConta email={userEmail} onSair={() => void sairManual(userId)} />}
      </div>
    </header>
  );
}
