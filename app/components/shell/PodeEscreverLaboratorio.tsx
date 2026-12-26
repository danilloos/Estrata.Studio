"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { rotaDeFichas } from "@/lib/shell/rotas_laboratorio";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

/**
 * Laboratório: escreve só nas telas de ficha. O layout `(operacao)` persiste na navegação suave, então o valor segue a
 * rota atual no cliente (mesma regra do servidor, `rotaDeFichas`). Só o layout o usa, só para o só-laboratório.
 */
export function PodeEscreverLaboratorio({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <PodeEscreverProvider podeEscrever={rotaDeFichas(pathname ?? "")}>{children}</PodeEscreverProvider>;
}
