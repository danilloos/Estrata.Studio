"use client";

import { useState } from "react";
import { Sidebar, type SidebarContext } from "./Sidebar";

/**
 * T-275 M3 — corpo do `/admin`: a MESMA Sidebar da operação (menu único) mais o
 * conteúdo. Abaixo de `lg` a Sidebar é gaveta; como o `/admin` não tem Topbar,
 * o botão que abre a gaveta mora aqui. Overlay, arrasto, ESC e fechar ao clicar
 * num link vêm da própria Sidebar (T-275 M4; herdado do T-230).
 */
export function AdminShell({
  sidebar,
  children,
}: {
  sidebar: SidebarContext;
  children: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <div className="flex">
      <Sidebar
        context={sidebar}
        mobileAberto={aberto}
        onFecharMobile={() => setAberto(false)}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="lg:hidden border-b border-data bg-paper px-4 py-2">
          <button
            type="button"
            aria-label="Abrir menu de navegação"
            aria-expanded={aberto}
            onClick={() => setAberto(true)}
            className="min-h-11 px-3 py-2 rounded-sm text-app-body text-forest-ink hover:bg-parchment"
          >
            <span aria-hidden>☰</span> Menu
          </button>
        </div>
        <main className="flex-1 min-w-0 p-4 md:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
