"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { MOTIVO_INATIVIDADE, MSG_SESSAO_EXPIRADA } from "@/lib/session-timeout";

/**
 * Endereço do login que, depois de entrar, leva de volta à tela de origem.
 * O destino passa por `proximoCaminhoSeguro` (o mesmo saneamento do login):
 * só caminho interno do app; qualquer outra coisa vira /home.
 */
export function urlLoginDeVolta(caminho: string, busca: string): string {
  const next = proximoCaminhoSeguro(`${caminho}${busca}`);
  return `/login?motivo=${MOTIVO_INATIVIDADE}&next=${encodeURIComponent(next)}`;
}

/**
 * Aviso persistente de sessão expirada, para qualquer tela autenticada.
 * Não fecha sozinho e não mexe na tela de baixo: o que a pessoa digitou fica
 * onde está (não foi salvo). Anunciado por leitor de tela (`role="alert"`),
 * recebe o foco ao aparecer; o botão é um link comum, alcançável com Tab.
 */
export function AvisoSessaoExpirada() {
  const ref = useRef<HTMLDivElement>(null);
  const [pronto, setPronto] = useState(false);

  // O aviso vai para o `body` (portal), fora de qualquer painel, e usa a camada
  // declarada `--z-aviso-sessao` (topo da escala em globals.css).
  useEffect(() => setPronto(true), []);

  useEffect(() => {
    const el = ref.current;
    if (!pronto || !el) return;
    // Um diálogo modal do Radix (FormPanel, Dialog) prende o foco, trata clique/foco fora como
    // "fechar" e põe `pointer-events: none` no body. Estes eventos param no aviso, antes de
    // chegar aos ouvintes do diálogo no `document`: o painel não fecha (o digitado fica) e não
    // puxa o foco de volta. O `blur()` antes evita o `focusout` com destino fora do painel, que
    // a armadilha de foco desfaz.
    const parar = (e: Event) => e.stopPropagation();
    const eventos = ["pointerdown", "mousedown", "touchstart", "focusin"] as const;
    for (const ev of eventos) el.addEventListener(ev, parar);
    (document.activeElement as HTMLElement | null)?.blur?.();
    el.focus();
    return () => {
      for (const ev of eventos) el.removeEventListener(ev, parar);
    };
  }, [pronto]);

  if (!pronto) return null;

  return createPortal(
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      data-testid="aviso-sessao-expirada"
      style={{ pointerEvents: "auto" }}
      className="camada-aviso-sessao fixed inset-x-0 top-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-status-warn-dot bg-status-warn-bg px-4 py-3 text-status-warn-text shadow-md"
    >
      <span aria-hidden="true" data-testid="aviso-sessao-icone" className="text-app-card">
        ▲
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-app-body font-semibold">Sessão expirada</p>
        <p className="text-app-body">
          {MSG_SESSAO_EXPIRADA} O que você digitou nesta tela não foi salvo.
        </p>
      </div>
      <a
        href={typeof window === "undefined" ? urlLoginDeVolta("/home", "") : urlLoginDeVolta(window.location.pathname, window.location.search)}
        className="btn btn-fill btn-sm"
      >
        Entrar de novo
      </a>
    </div>,
    document.body,
  );
}
