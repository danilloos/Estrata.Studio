"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { CepChart } from "@/components/qualidade/CepChart";
import type { CepSeriesData } from "@/lib/cep/series";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";

/**
 * CepSectionClient (T-41) — wrapper client da seção CEP.
 *
 * Envolve o `<CepChart>` com o estado do parâmetro ativo. A troca de parâmetro
 * atualiza o query param `?cep=<chave>` e força `router.push`, que re-executa
 * o server component `CepSection` (que busca a nova série). Padrão Next.js
 * App Router para dados dinâmicos baseados em URL.
 *
 * O `key={parametroAtivo}` no `<CepChart>` força remontagem limpa do Recharts
 * ao trocar de parâmetro (evita estado de tooltip/eixo residual).
 */

export interface CepSectionClientProps {
  series: CepSeriesData | null;
  parametroAtivo: ParametroFPChave;
  parametros: { chave: ParametroFPChave; label: string }[];
}

export function CepSectionClient({
  series,
  parametroAtivo,
  parametros,
}: CepSectionClientProps) {
  const router = useRouter();
  const pathname = usePathname();

  const handleParametroChange = (chave: ParametroFPChave) => {
    const params = new URLSearchParams();
    params.set("cep", chave);
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <CepChart
      key={parametroAtivo}
      data={series}
      parametroAtivo={parametroAtivo}
      parametros={parametros}
      onParametroChange={handleParametroChange}
    />
  );
}
