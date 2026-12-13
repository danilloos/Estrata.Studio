"use client";

import Link from "next/link";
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
    <Link href="/fichas/nova" className="btn btn-sm btn-fill" data-testid="ficha-nova-link">
      + Nova ficha
    </Link>
  );
}
