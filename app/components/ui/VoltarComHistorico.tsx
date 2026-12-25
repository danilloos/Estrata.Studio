"use client";

import { useRouter } from "next/navigation";
import { VoltarIcon } from "@/components/icons/acao";

/**
 * Botão "Voltar" (T-281 J2). Com tela anterior do próprio app, volta pelo histórico (o mapa ou
 * a lista de onde o usuário veio, com filtros e posição). Aberto direto (link, aba nova) ou vindo
 * de outro site, vai ao `fallbackHref` que a página escolhe. Mesmo visual do `BackLink`.
 */
export interface VoltarComHistoricoProps {
  fallbackHref: string;
  /** Texto do botão; o padrão é "Voltar". */
  rotulo?: string;
  className?: string;
}

/** A página anterior foi do mesmo site: `router.back()` não leva para fora do app. */
function veioDoApp(): boolean {
  try {
    return document.referrer !== "" && new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function VoltarComHistorico({ fallbackHref, rotulo = "Voltar", className }: VoltarComHistoricoProps) {
  const router = useRouter();
  return (
    <nav className={className ?? "text-app-body text-lichen"} aria-label="Voltar">
      <button
        type="button"
        onClick={() => (veioDoApp() ? router.back() : router.push(fallbackHref))}
        className="inline-flex min-h-11 items-center gap-1.5 lg:min-h-0 hover:text-forest-ink underline-offset-2 hover:underline"
      >
        <VoltarIcon width={16} height={16} />
        {rotulo}
      </button>
    </nav>
  );
}
