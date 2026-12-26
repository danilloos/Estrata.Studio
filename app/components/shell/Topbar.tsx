"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ContextSwitcher, type ConcessaoGrupo, type TrechoSwitcher } from "./ContextSwitcher";
import { ClienteSwitcher, type ClienteSwitcherProps } from "./ClienteSwitcher";
import { BuscarIcon, MenuIcon } from "@/components/icons/acao";
import { sairManual } from "@/lib/offline/logout";
import { FUSO_PADRAO, hojeLocal } from "@/lib/domain/format";
import { ROLE_LABEL as ROLE_LABEL_PAPEL } from "@/lib/admin/schema";

export interface TopbarContext {
  concessoes: ConcessaoGrupo[];
  logoUrl: string | null;
  tenantNome: string;
  trechoNome: string | null;
  userInitials: string;
  userNome: string;
  userRole: string;
  /** Usuário da sessão (o servidor entrega): o "Sair" apaga só os rascunhos dele. */
  userId?: string;
  /** T-209: só para Master Admin — seletor de cliente + aviso de cliente assumido. */
  cliente?: ClienteSwitcherProps;
  /** T-281: obras do mesmo trecho homogêneo da obra ativa (troca rápida). */
  trecho?: TrechoSwitcher;
  /** Laboratório (DECISÃO-374): trabalha sem obra ativa; a barra mostra só o nome do cliente (sem seletor de obra nem trecho). */
  soLaboratorio?: boolean;
}

// Rótulos de papel vêm de lib/admin/schema (fonte única); aqui só o que a barra
// diz diferente (gestor) e a chave antiga `visualizador`.
const ROLE_LABEL: Record<string, string> = {
  ...ROLE_LABEL_PAPEL,
  gestor: "Gestor de Qualidade",
  visualizador: ROLE_LABEL_PAPEL.leitor,
};

/** Formata data atual por extenso em pt-BR. Ex.: "9 jul 2026". */
function formatarDataHoje(): string {
  // Fuso fixo: servidor (UTC) e navegador têm de escrever o mesmo dia, senão a hidratação falha (#418).
  return new Date().toLocaleDateString("pt-BR", {
    timeZone: FUSO_PADRAO,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Topbar (rework shell 2026-08-23) — CONTEXTO mora aqui.
 *
 * Esquerda: hambúrguer (<lg) + ContextSwitcher (cascata concessão→obra com
 * logo do tenant — troca de obra pela mesma action/cookie do login) +
 * trecho (breadcrumb remanescente, nunca trunca).
 *
 * Direita: chip Sincronizado (DS §Shell, fixo) + data mono + ⚙ admin +
 * avatar do usuário (menu Perfil / Sair — migrou do footer da sidebar).
 *
 * A sidebar ficou só com brand + navegação (pedido do usuário: "sidebar
 * deve ter apenas o menu de navegação; informações de contexto apenas na
 * topbar").
 */
export function Topbar({
  context,
  onAbrirMenu,
}: {
  context: TopbarContext;
  /** T-65: abre o drawer da Sidebar (só visível <lg). */
  onAbrirMenu?: () => void;
}) {
  const pathname = usePathname();
  const [menuUsuario, setMenuUsuario] = useState(false);

  // T-60 (ADR-002 D5): limpa fila IndexedDB + caches do SW ANTES do
  // signOut — páginas cacheadas contêm dado da obra. T-262: registro não
  // enviado BLOQUEIA o logout; só erro permanente descarta (digitando DESCARTAR).
  const handleLogout = () => sairManual(context.userId);

  return (
    <header
      data-topbar
      className="flex h-[56px] flex-none items-center justify-between gap-2 border-b border-data bg-paper pl-3 pr-3 sm:px-5 sticky top-0 z-20"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
        {/* T-65: hambúrguer do drawer (<lg). T-275 M4: sem `onAbrirMenu` (usuário da
            barra inferior) não há gaveta, então não há botão. */}
        {onAbrirMenu && <button
          type="button"
          onClick={onAbrirMenu}
          aria-label="Abrir menu de navegação"
          data-btn-menu
          className="flex h-11 flex-none items-center justify-center gap-1.5 rounded-input px-2 text-app-body font-medium text-forest-ink transition-colors hover:bg-parchment lg:hidden"
        >
          <MenuIcon width={20} height={20} />
          Menu
        </button>}

        {context.soLaboratorio ? (
          <span
            className="truncate text-app-body font-semibold text-forest-ink"
            data-testid="topbar-cliente"
            title={context.tenantNome}
          >
            {context.tenantNome}
          </span>
        ) : (
          <>
            {/* Cascata concessão → obra + logo (contexto migrou da sidebar) */}
            <ContextSwitcher
              concessoes={context.concessoes}
              logoUrl={context.logoUrl}
              tenantNome={context.tenantNome}
              trecho={context.trecho}
            />

            {context.cliente && <ClienteSwitcher {...context.cliente} />}

            {/* Trecho — remanescente do breadcrumb antigo, nunca trunca */}
            <span className="hidden md:inline text-mist">/</span>
            <span
              className="hidden md:inline whitespace-nowrap flex-none text-app-label font-bold text-forest-ink"
              data-breadcrumb-trecho
              title={context.trechoNome ?? ""}
            >
              {context.trechoNome ?? "—"}
            </span>
          </>
        )}
      </div>

      {/* Direita: status + data + admin + usuário */}
      <div className="flex flex-none items-center gap-2 sm:gap-3">
        {/* DS §Shell: "chip Sincronizado" — status FIXO, nunca por tenant. */}
        <div className="hidden xl:flex items-center gap-[7px] rounded-full bg-status-ok-bg px-3 py-1.5">
          <span className="h-[7px] w-[7px] rounded-full bg-status-ok-dot" />
          <span className="text-app-label font-semibold text-status-ok-text">
            Sincronizado
          </span>
        </div>

        <span className="hidden xl:block h-[22px] w-px bg-(--data-border)" />

        <time
          className="hidden lg:block font-mono text-app-cell tnum text-lichen"
          data-topbar-date
          dateTime={hojeLocal()}
        >
          {formatarDataHoje()}
        </time>

        <span className="hidden lg:block h-[22px] w-px bg-(--data-border)" />

        {/* T-159 fatia 3: ⌕ abre a CommandPalette global (⌘K no físico,
            botão no touch — mesmo destino via custom event). */}
        <button
          type="button"
          title="Buscar (⌘K)"
          aria-label="Buscar (⌘K)"
          data-command-palette-trigger
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("pavicycle:open-command-palette")
            )
          }
          className="flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-input text-lichen transition-colors hover:bg-parchment hover:text-forest-ink"
        >
          <BuscarIcon width={20} height={20} />
        </button>

        {!context.soLaboratorio && (
          <Link
            href="/admin"
            title="Administração"
            aria-label="Administração"
            data-admin-link
            className="flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-input text-lichen transition-colors hover:bg-parchment hover:text-forest-ink"
          >
            <span className="text-[15px] font-bold" aria-hidden>
              ⚙
            </span>
          </Link>
        )}

        {/* Usuário — migrou do footer da sidebar */}
        <div className="relative" data-topbar-user>
          <button
            type="button"
            onClick={() => setMenuUsuario((v) => !v)}
            aria-expanded={menuUsuario}
            aria-haspopup="menu"
            data-user-button
            className="flex min-h-11 items-center gap-2 rounded-input px-1.5 py-1 transition-colors hover:bg-parchment lg:min-h-0"
          >
            <span
              aria-hidden
              className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-300 text-app-label font-bold text-forest-ink"
            >
              {context.userInitials}
            </span>
            <span className="hidden max-w-[140px] flex-col items-start leading-tight sm:flex">
              <span className="w-full truncate text-app-label font-semibold text-forest-ink">
                {context.userNome}
              </span>
              <span className="text-app-label text-lichen">
                {ROLE_LABEL[context.userRole] ?? context.userRole}
              </span>
            </span>
          </button>

          {menuUsuario && (
            <>
              <div
                aria-hidden
                className="fixed inset-0 z-20"
                onClick={() => setMenuUsuario(false)}
              />
              <div
                role="menu"
                data-user-menu
                className="absolute right-0 top-full z-30 mt-1 w-[200px] rounded-card bg-paper elev-lattice py-1.5"
              >
                <div className="border-b border-data px-3 pb-1.5 pt-1 sm:hidden">
                  <p className="truncate text-app-label font-semibold text-forest-ink">
                    {context.userNome}
                  </p>
                  <p className="text-app-label text-lichen">
                    {ROLE_LABEL[context.userRole] ?? context.userRole}
                  </p>
                </div>
                <Link
                  href="/perfil"
                  role="menuitem"
                  data-perfil-link
                  onClick={() => setMenuUsuario(false)}
                  className={`block px-3 py-2 text-app-body text-forest-ink hover:bg-parchment ${
                    pathname === "/perfil" ? "font-semibold" : ""
                  }`}
                >
                  Meu perfil
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  data-logout-button
                  onClick={() => void handleLogout()}
                  className="block w-full px-3 py-2 text-left text-app-body text-status-block-text hover:bg-parchment"
                >
                  Sair
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
