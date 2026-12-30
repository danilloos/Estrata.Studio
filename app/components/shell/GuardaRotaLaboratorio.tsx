"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { rotaPermitidaAoLaboratorio } from "@/lib/shell/rotas_laboratorio";

/**
 * Laboratório (DECISÃO-374): a trava de rota do layout `(operacao)` roda no servidor, e o layout persiste na navegação
 * suave do app; este guarda repete a mesma regra (`rotaPermitidaAoLaboratorio`, fonte única) a cada troca de caminho
 * e manda o laboratório de volta para `/fichas`. Só o layout o monta, e só para o só-laboratório.
 */
export function GuardaRotaLaboratorio() {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (pathname && !rotaPermitidaAoLaboratorio(pathname)) router.replace("/fichas");
  }, [pathname, router]);
  return null;
}
