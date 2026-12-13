"use client";

import { useState } from "react";
import { Sidebar, type SidebarContext } from "./Sidebar";
import { Topbar, type TopbarContext } from "./Topbar";
import { InactivityWatchdog } from "./InactivityWatchdog";
import {
  CommandPalette,
  type CommandItem,
} from "@/components/ui/CommandPalette";
import { menuDoPapel, usaBarraInferior, type NavGroup, type NavGroupKey } from "@/lib/nav";
import { BottomNav } from "./BottomNav";

/**
 * T-159 fatia 3 — ⌘K global. A CommandPalette (T-87b) nasceu sem NENHUM
 * consumidor (o listener ⌘K existia, mas ninguém a montava — a única menção
 * a ela no repo era um comentário no `Modal.tsx`). Aquela ela é montada uma
 * vez no Shell com TODAS as rotas do `lib/nav.ts` (mesma fonte da sidebar):
 * salto direto a qualquer módulo de qualquer tela, física (⌘K/Ctrl+K) ou
 * via botão ⌕ do Topbar (mobile, custom event). O pastel por seção segue o
 * mapeamento grupo nav → seção DS.
 */
const SECAO_POR_GRUPO: Record<NavGroupKey, CommandItem["secaoPastel"]> = {
  plataforma: "registry",
  implantacao: "registry",
  pessoas: "registry",
  regras: "registry",
  acompanhar: "overview",
  fazer_agora: "overview",
  usina: "chain",
  pista: "chain",
  laboratorio: "lab",
  acervo: "registry",
  cadastros: "registry",
};

/** Itens do ⌘K = os do menu do papel (mesmo nome no menu e na busca). */
function commandItemsDoPapel(grupos: NavGroup[]): CommandItem[] {
  return grupos.flatMap((g) =>
    g.items.map((item) => ({
      id: item.href,
      label: item.label,
      href: item.href,
      grupo: "IR PARA" as const,
      secaoPastel: SECAO_POR_GRUPO[item.group],
    }))
  );
}

interface ShellProps {
  sidebar: SidebarContext;
  topbar: TopbarContext;
  /**
   * T-85: as 5 CSS vars `--accent-*` do tenant, resolvidas no servidor e
   * aplicadas inline na raiz do shell. Inline de propósito — a cor chega no
   * HTML da primeira resposta, sem flash de acento errado e sem JS no
   * caminho crítico. Fora do shell (login) vale o default VDC do `:root`.
   */
  accentVars?: Record<string, string>;
  children: React.ReactNode;
}

/**
 * Shell operacional — Sidebar 246px + (Topbar 60px + content) flex-1.
 *
 * Server Component (`(operacao)/layout.tsx`) busca contexto e passa para Shell.
 * Client porque Sidebar usa `usePathname` (highlight ativo) e porque envolve
 * forms com server actions (logout).
 *
 * T-65 (mobile 375–768px): abaixo de `lg` a Sidebar vira DRAWER overlay
 * (hambúrguer no Topbar abre; overlay/link fecha; `lg:sticky` restaura o
 * comportamento desktop original). Content sem padding externo <lg — as
 * páginas controlam o próprio padding (`p-4 lg:p-6`).
 */
export function Shell({ sidebar, topbar, accentVars, children }: ShellProps) {
  const [menuAberto, setMenuAberto] = useState(false);
  const grupos = menuDoPapel(sidebar.papel, {
    administra: Boolean(sidebar.administra),
    plataforma: Boolean(sidebar.plataforma),
  });
  // T-275 M4: menu curto (apontador, fiscal da usina) = barra inferior no celular, sem gaveta.
  const barra = usaBarraInferior(grupos);

  return (
    <div
      data-shell
      style={accentVars as React.CSSProperties | undefined}
      className="flex min-h-screen w-full bg-parchment"
    >
      {/* Timeout de inatividade (1h). Camada de UX — a garantia é o
          middleware; ver `lib/session-timeout.ts`. */}
      <InactivityWatchdog />
      {/* T-159 fatia 3: ⌘K global (portal — posição na árvore irrelevante). */}
      <CommandPalette items={commandItemsDoPapel(grupos)} />
      <Sidebar
        context={sidebar}
        mobileAberto={menuAberto}
        onFecharMobile={() => setMenuAberto(false)}
        gaveta={!barra}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          context={topbar}
          onAbrirMenu={barra ? undefined : () => setMenuAberto(true)}
        />
        {/* Com a barra inferior, o conteúdo ganha padding igual à altura dela (56 px + área segura). */}
        <div
          className={`flex-1 min-w-0 p-0 lg:p-7 ${
            barra ? "pb-[calc(56px+env(safe-area-inset-bottom))] lg:pb-[60px]" : "pb-[60px]"
          }`}
        >
          {children}
        </div>
      </div>
      {barra && <BottomNav itens={grupos.flatMap((g) => g.items)} />}
    </div>
  );
}
