"use client";

import { DataTable } from "@/components/ui/DataTable";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import type { LimitePavimento } from "@/lib/pavimento/monitoracao/queries";
import { ROTULO_PARAMETRO, ROTULO_PISTA, rotuloPeriodo } from "../rotulos";
import { LimitePanel } from "./LimitePanel";

/** Lista de limites da concessão. `podeEditar` vem da página (`podeAdministrarCliente`): sem ele, não há botão de editar. */
export function LimitesTabela({ limites, podeEditar }: { limites: LimitePavimento[]; podeEditar: boolean }) {
  return (
    <DataTable<LimitePavimento>
      ariaLabel="Limites de monitoração do pavimento"
      testId="pavimento-limites"
      rows={limites}
      rowKey={(l) => l.id}
      columns={[
        { key: "parametro", header: "Parâmetro", accessor: (l) => ROTULO_PARAMETRO[l.parametro] },
        { key: "pista", header: "Pista", accessor: (l) => ROTULO_PISTA[l.pista] },
        {
          key: "valor",
          header: "Limite",
          align: "right",
          accessor: (l) => `${l.sentido_limite === "maximo" ? "Máximo" : "Mínimo"} ${formatDecimal(l.valor, 2)}`,
        },
        { key: "base", header: "Base do segmento", accessor: (l) => `${l.base_m} m` },
        {
          key: "ext",
          header: "Extensão mínima",
          align: "right",
          accessor: (l) => (l.extensao_minima_pct === null ? "Não exige" : `${formatDecimalAte(l.extensao_minima_pct, 2)}%`),
        },
        { key: "papel", header: "Papel", accessor: (l) => (l.papel === "contratual" ? "Contratual" : "Alerta") },
        { key: "vig", header: "Vigência", accessor: (l) => rotuloPeriodo(l.vig_ini, l.vig_fim) },
        { key: "fonte", header: "Fonte", accessor: (l) => l.fonte ?? "Não informada" },
        ...(podeEditar ? [{ key: "acoes", header: "Ações", render: (l: LimitePavimento) => <LimitePanel limite={l} /> }] : []),
      ]}
    />
  );
}
