"use client";

import Link from "next/link";
import { NovoIcon } from "@/components/icons/acao";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";

/**
 * DECISÃO-115: "Nova ficha" da lista abre o assistente `/fichas/nova`
 * (um caminho só). Mesmo visual e mesmo gate de escrita do gatilho do
 * FormPanel (T-214 D2): o leitor não vê o botão.
 */
export function NovaFichaLink() {
  const podeEscrever = usePodeEscrever();
  if (!podeEscrever) return null;
  return (
    <Link
      href="/fichas/nova"
      aria-label="+ Nova ficha"
      className="btn btn-sm btn-fill inline-flex items-center gap-2 whitespace-nowrap"
      data-testid="ficha-nova-link"
    >
      <NovoIcon width={20} height={20} />
      Nova ficha
    </Link>
  );
}
