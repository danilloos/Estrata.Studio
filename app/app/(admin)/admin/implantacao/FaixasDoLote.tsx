"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { adicionarFaixaLoteAction, removerFaixaLoteAction } from "@/lib/admin/lote/faixa_actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import type { LoteComFaixas } from "@/lib/malha/queries";
import { formatKmRange } from "@/lib/trecho/format";
import { inputClsData } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

/**
 * Um lote na etapa Lotes do wizard (T-169 f5): suas fatias de malha, remoção
 * e cadastro de faixa nova em painel flutuante (padrão T-165). Spec
 * §T-169-Malha §3.2/§4.
 */
export function FaixasDoLote({
  lote,
  rodovias,
  cor,
}: {
  lote: LoteComFaixas;
  rodovias: string[];
  cor: string;
}) {
  const router = useRouter();
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [erroRemocao, setErroRemocao] = useState<string | null>(null);

  async function remover(id: string) {
    setRemovendo(id);
    setErroRemocao(null);
    const r = await removerFaixaLoteAction(id);
    setRemovendo(null);
    if (r.ok) router.refresh();
    else setErroRemocao(r.error ?? "Falha ao remover.");
  }

  const extensao = lote.faixas.reduce((s, f) => s + (f.km_final - f.km_inicial), 0);

  return (
    <li className="rounded-card bg-paper elev-lattice p-4" data-testid={`lote-${lote.codigo}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: cor }} />
            <span className="font-mono text-app-card text-forest-ink">{lote.codigo}</span>
          </div>
          <p className="mt-0.5 text-app-body text-lichen">{lote.descricao}</p>
        </div>
        <NovaFaixaPanel loteId={lote.id} codigo={lote.codigo} rodovias={rodovias} />
      </div>

      {lote.faixas.length === 0 ? (
        <p className="mt-2 text-app-label text-mist">Nenhuma fatia da malha atribuída a este lote.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse">
          <thead>
            <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
              <th className="py-1 pr-3">Rodovia</th>
              <th className="py-1 pr-3">Trecho</th>
              <th className="py-1 pr-3 text-right">Extensão (km)</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {lote.faixas.map((f) => (
              <tr key={f.id} className="data-border">
                <td className="py-1.5 pr-3 text-app-cell">{f.rodovia}</td>
                <td className="py-1.5 pr-3 text-app-cell font-mono">{formatKmRange(f.km_inicial, f.km_final)}</td>
                <td className="py-1.5 pr-3 text-app-cell text-right tnum">
                  {(f.km_final - f.km_inicial).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
                </td>
                <td className="py-1.5 text-right">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label underline text-status-block-text disabled:opacity-50"
                    disabled={removendo === f.id}
                    onClick={() => void remover(f.id)}
                    aria-label={`Remover faixa ${f.rodovia} ${formatKmRange(f.km_inicial, f.km_final)} do lote ${lote.codigo}`}
                  >
                    <ExcluirIcon width={16} height={16} />
                    Remover
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td className="pt-1.5 text-app-label text-lichen" colSpan={2}>Total</td>
              <td className="pt-1.5 text-app-label text-right tnum">
                {extensao.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
              </td>
              <td />
            </tr>
          </tbody>
        </table>
        </div>
      )}
      {erroRemocao && <p className={errorCls} role="alert">{erroRemocao}</p>}
    </li>
  );
}

function NovaFaixaPanel({ loteId, codigo, rodovias }: { loteId: string; codigo: string; rodovias: string[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [rodovia, setRodovia] = useState(rodovias[0] ?? "");
  const [kmInicial, setKmInicial] = useState("");
  const [kmFinal, setKmFinal] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const r = await adicionarFaixaLoteAction({
          lote_concessao_id: loteId,
          rodovia,
          km_inicial: kmInicial,
          km_final: kmFinal,
        });
        setState(r);
        if (r.ok) {
          setKmInicial("");
          setKmFinal("");
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title={`Nova faixa — lote ${codigo}`}
      subtitle="Trecho da malha que pertence a este lote. O fim é exclusivo: 0+000 até 120+000 e 120+000 até 250+000 encostam sem sobrepor."
      ctaLabel="+ Faixa"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="lote-faixa"
      testId={`nova-faixa-${codigo}`}
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block">
          <span className={labelCls}>Rodovia</span>
          <select className={inputClsData} value={rodovia} onChange={(e) => setRodovia(e.target.value)}>
            {rodovias.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {erro("rodovia") && <p className={errorCls}>{erro("rodovia")}</p>}
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={labelCls}>Km inicial</span>
            <input
              className={inputClsData}
              value={kmInicial}
              onChange={(e) => setKmInicial(e.target.value)}
              placeholder="0+000"
              inputMode="decimal"
            />
            {erro("km_inicial") && <p className={errorCls}>{erro("km_inicial")}</p>}
          </label>
          <label className="block">
            <span className={labelCls}>Km final</span>
            <input
              className={inputClsData}
              value={kmFinal}
              onChange={(e) => setKmFinal(e.target.value)}
              placeholder="120+000"
              inputMode="decimal"
            />
            {erro("km_final") && <p className={errorCls}>{erro("km_final")}</p>}
          </label>
        </div>
        {state && !state.ok && !state.fieldErrors && <p className={errorCls}>{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <SalvarIcon width={20} height={20} />
          {pending ? "Gravando…" : "Gravar faixa"}
        </button>
      </form>
    </FormPanel>
  );
}
