"use client";

/**
 * TanqueListagem — DataTable de tanques da usina (T-104). O nível é o da última
 * medição registrada na conta de ligante.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { nivelPct, type TanqueLiganteRow } from "@/lib/tanque_ligante/schema";
import { AcaoPanel, AvisoLeitura, Campo, campoCls } from "@/app/(operacao)/ligantes/AcaoPanel";
import { definirDensidadeTanqueAction, desativarTanqueLiganteAction } from "./actions";
import { formatDecimalAte } from "@/lib/domain/format";
import { formatNumeroPtBr } from "@/lib/form/parse-form-value";
import { diaMes } from "@/lib/ligante_conta/status";

export interface TanqueListagemProps {
  usinaId: string;
  /** Nulo = não foi possível ler. */
  rows: TanqueLiganteRow[] | null;
  /** Administrador do cliente ou gestor da obra: quem o banco deixa mudar tanque. */
  podeGerir: boolean;
}

export function TanqueListagem({ usinaId, rows, podeGerir }: TanqueListagemProps) {
  const router = useRouter();
  const [desativando, setDesativando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (rows === null) return <AvisoLeitura oQue="os tanques" />;
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum tanque cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Cadastre os tanques físicos desta usina para medir o ligante de cada um.
        </p>
      </div>
    );
  }

  async function onDesativar(tanqueId: string) {
    setErro(null);
    setDesativando(tanqueId);
    try {
      const r = await desativarTanqueLiganteAction(usinaId, tanqueId);
      if (r.ok) router.refresh();
      else setErro(r.error ?? "Não foi possível desativar o tanque.");
    } catch {
      setErro("Não foi possível desativar o tanque. Tente de novo.");
    } finally {
      setDesativando(null);
    }
  }

  const columns: DataTableColumn<TanqueLiganteRow>[] = [
    {
      key: "codigo",
      header: "Tanque",
      render: (r) => (
        <span className="font-semibold text-forest-ink">
          {r.codigo}
          {!r.ativo && <span className="text-lichen font-normal"> · inativo</span>}
        </span>
      ),
    },
    {
      key: "ligante",
      header: "Ligante",
      accessor: (r) => `${r.ligante_codigo} · ${r.ligante_nome}`,
    },
    {
      key: "densidade",
      header: "Densidade a 20 °C",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={r.densidade20 === null ? "text-lichen" : "tnum text-forest-ink"}>
            {r.densidade20 === null ? "Não informada" : `${formatDecimalAte(r.densidade20, 1)} kg/m³`}
          </span>
          {podeGerir && r.ativo && <DensidadePanel usinaId={usinaId} tanque={r} />}
        </div>
      ),
    },
    {
      key: "medicao",
      header: "Última medição",
      width: "280px",
      render: (r) => <UltimaMedicao row={r} />,
    },
    {
      key: "acoes",
      header: "",
      width: "90px",
      render: (r) =>
        podeGerir && r.ativo ? (
          <button
            type="button"
            onClick={() => onDesativar(r.tanque_id)}
            disabled={desativando !== null}
            className="min-h-[44px] text-caption font-semibold text-lichen hover:text-status-block-text disabled:opacity-50"
            data-testid={`tanque-desativar-${r.tanque_id}`}
          >
            {desativando === r.tanque_id ? "Desativando…" : "Desativar"}
          </button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3" data-testid="tanque-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Tanques{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({rows.length} {rows.length === 1 ? "tanque" : "tanques"})
        </span>
      </h2>
      {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.tanque_id}
        emptyMessage="Nenhum tanque cadastrado."
        testId="tanque-data-table"
      />
    </div>
  );
}

function DensidadePanel({ usinaId, tanque }: { usinaId: string; tanque: TanqueLiganteRow }) {
  const id = `tanque-densidade-${tanque.tanque_id}`;
  return (
    <AcaoPanel
      title={`Densidade do tanque ${tanque.codigo}`}
      subtitle="O sistema usa este valor quando a última carga chegou sem a densidade do certificado. Deixe vazio para apagar."
      ctaLabel="Editar densidade"
      enviarLabel="Gravar densidade"
      executar={(v) => definirDensidadeTanqueAction(usinaId, tanque.tanque_id, v)}
    >
      {(erros) => (
        <Campo id={id} label="Densidade a 20 °C (kg/m³)" erro={erros.densidade20}>
          <input
            id={id}
            name="densidade20"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={tanque.densidade20 === null ? "" : formatNumeroPtBr(tanque.densidade20)}
            className={campoCls(erros.densidade20)}
          />
        </Campo>
      )}
    </AcaoPanel>
  );
}

function UltimaMedicao({ row }: { row: TanqueLiganteRow }) {
  const { medicao } = row;
  if (medicao === null || medicao === "indisponivel") {
    return <span className="text-lichen" data-testid={`tanque-medicao-${row.tanque_id}`}>{medicao === null ? "Sem medição" : "Não disponível"}</span>;
  }
  const pct = nivelPct(medicao.volumeM3, row.capacidade_m3);
  return (
    <div className="space-y-1" data-testid={`tanque-medicao-${row.tanque_id}`}>
      <span className="text-forest-ink tabular-nums">
        {formatDecimalAte(medicao.volumeM3, 3)} m³ de {formatDecimalAte(row.capacidade_m3, 3)} m³{pct !== null && ` (${pct.toFixed(0)}%)`}, em {diaMes(medicao.em)}
      </span>
      {pct !== null && (
        <div className="h-2 rounded-full bg-parchment overflow-hidden" aria-hidden="true">
          <div className={pct > 95 ? "h-full bg-status-block-dot" : "h-full bg-accent-500"} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
