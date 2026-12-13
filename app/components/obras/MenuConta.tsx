"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface MenuContaProps {
  email: string;
  onSair: () => void;
}

/** Botão com a inicial do e-mail; abre um menu com o e-mail e "Sair". Fecha com Escape, clique fora ou escolha. */
export function MenuConta({ email, onSair }: MenuContaProps) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!aberto) return;
    item.current?.focus();
    const fora = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  function fechar() {
    setAberto(false);
    botao.current?.focus();
  }

  return (
    <div ref={raiz} className="relative">
      <button ref={botao} type="button" aria-haspopup="menu" aria-expanded={aberto} aria-controls={aberto ? id : undefined}
        aria-label={`Conta de ${email}`} onClick={() => setAberto((v) => !v)}
        className="grid h-11 w-11 place-items-center rounded-full transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50">
        <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full border border-data font-mono text-[13px] uppercase text-forest-ink">
          {email.charAt(0)}
        </span>
      </button>
      {aberto && (
        <div id={id} role="menu" aria-label="Conta"
          onKeyDown={(e) => {
            if (e.key === "Escape") fechar();
            if (e.key === "Tab") setAberto(false);
          }}
          className="absolute right-0 top-full z-50 mt-1 min-w-[220px] rounded-card border border-data bg-paper p-1 shadow-sm animate-page-enter motion-reduce:animate-none">
          <p className="break-all px-3 py-2 text-app-label text-lichen">{email}</p>
          <button ref={item} type="button" role="menuitem" onClick={() => { setAberto(false); onSair(); }}
            className="flex min-h-[44px] w-full items-center rounded-input px-3 text-left text-[13px] text-status-block-text transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-parchment">
            Sair
          </button>
        </div>
      )}
    </div>
  );
}
