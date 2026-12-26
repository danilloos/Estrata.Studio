"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { adicionarFaixaObraAction, removerFaixaObraAction } from "@/lib/admin/obra/faixa_actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { formatKmRange } from "@/lib/trecho/format";
import { inputClsData } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

export interface FaixaObraUI {
  id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string | null;
  /** Aviso derivado na leitura (§6.3) — nunca gravado no banco. */
  foraDoLote: boolean;
}

/**
 * Uma obra na etapa Obras do wizard (T-169 f6): suas faixas com o aviso
 * "fora do lote", remoção e cadastro de faixa nova em painel flutuante.
 * Espelho de `FaixasDoLote` (f5) — sobreposição aqui é aviso, não erro.
 */
export function FaixasDaObra({
  obra,
  rodovias,
  cor,
  loteCodigo,
}: {
  obra: {
    id: string;
    nome: string;
    tipoRotulo: string;
    familia: string;
    ano_concessao: number | null;
    faixas: FaixaObraUI[];
  };
  rodovias: string[];
  cor: string;
  loteCodigo: string | null;
}) {
  const router = useRouter();
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [erroRemocao, setErroRemocao] = useState<string | null>(null);

  async function remover(id: string) {
    setRemovendo(id);
    setErroRemocao(null);
    const r = await removerFaixaObraAction(id);
    setRemovendo(null);
    if (r.ok) router.refresh();
    else setErroRemocao(r.error ?? "Falha ao remover.");
  }

  const extensao = obra.faixas.reduce((s, f) => s + (f.km_final - f.km_inicial), 0);
  const fora = obra.faixas.filter((f) => f.foraDoLote).length;

  return (
    <li className="rounded-card bg-paper elev-lattice p-4" data-testid={`obra-${obra.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: cor }} />
            <span className="font-medium text-app-card text-forest-ink">{obra.nome}</span>
            <span className="rounded-badge bg-forest-ink/6 px-2 py-0.5 text-app-label text-forest-ink">
              {obra.tipoRotulo}
            </span>
            {loteCodigo && (
              <span className="text-app-label font-mono text-lichen" title="Lote da obra">
                {loteCodigo}
              </span>
            )}
            {obra.ano_concessao !== null && (
              <span className="text-app-label text-mist">ano {obra.ano_concessao}</span>
            )}
          </div>
          <p className="mt-0.5 text-app-label text-lichen">{obra.familia}</p>
        </div>
        <NovaFaixaPanel obraId={obra.id} nome={obra.nome} rodovias={rodovias} />
      </div>

      {obra.faixas.length === 0 ? (
        <p className="mt-2 text-app-label text-mist">Nenhuma faixa — adicione o trecho (ou km) da obra.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[460px] border-collapse">
            <thead>
              <tr className="text-left text-app-eyebrow font-mono text-lichen">
                <th className="py-1 pr-3">Rodovia</th>
                <th className="py-1 pr-3">Trecho</th>
                <th className="py-1 pr-3">Sentido</th>
                <th className="py-1 pr-3 text-right">Extensão (km)</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {obra.faixas.map((f) => (
                <tr key={f.id} className="data-border">
                  <td className="py-1.5 pr-3 text-app-cell">{f.rodovia}</td>
                  <td className="py-1.5 pr-3 text-app-cell font-mono">
                    {formatKmRange(f.km_inicial, f.km_final)}
                  </td>
                  <td className="py-1.5 pr-3 text-app-cell">{f.sentido ?? "—"}</td>
                  <td className="py-1.5 pr-3 text-app-cell text-right tnum">
                    {(f.km_final - f.km_inicial).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap">
                    {f.foraDoLote && (
                      <span
                        className="mr-3 text-app-label font-semibold text-status-warn-text"
                        data-testid="fora-do-lote"
                        title="A faixa não está contida nas faixas do lote da obra (§6.3)"
                      >
                        <span aria-hidden className="amostra amostra-andamento mr-1.5 align-[-1px]" />
                        fora do lote
                      </span>
                    )}
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label underline text-status-block-text disabled:opacity-50"
                      disabled={removendo === f.id}
                      onClick={() => void remover(f.id)}
                      aria-label={`Remover faixa ${f.rodovia} ${formatKmRange(f.km_inicial, f.km_final)} da obra ${obra.nome}`}
                    >
                      <ExcluirIcon width={16} height={16} />
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
              <tr>
                <td className="pt-1.5 text-app-label text-lichen" colSpan={3}>Total</td>
                <td className="pt-1.5 text-app-label text-right tnum">
                  {extensao.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {fora > 0 && (
        <p className="mt-2 text-app-label text-status-warn-text">
          {fora === 1 ? "1 faixa está" : `${fora} faixas estão`} fora das fatias do lote desta obra.
        </p>
      )}
      {erroRemocao && <p className={errorCls} role="alert">{erroRemocao}</p>}
    </li>
  );
}

function NovaFaixaPanel({ obraId, nome, rodovias }: { obraId: string; nome: string; rodovias: string[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [rodovia, setRodovia] = useState(rodovias[0] ?? "");
  const [kmInicial, setKmInicial] = useState("");
  const [kmFinal, setKmFinal] = useState("");
  const [sentido, setSentido] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const r = await adicionarFaixaObraAction({
          obra_id: obraId,
          rodovia,
          km_inicial: kmInicial,
          km_final: kmFinal,
          sentido,
        });
        setState(r);
        if (r.ok) {
          setKmInicial("");
          setKmFinal("");
          setSentido("");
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
      title={`Nova faixa — ${nome}`}
      subtitle="Trecho (ou km referencial, com inicial = final) da malha ocupado pela obra. Sobreposição com o lote não é barrada: vira aviso 'fora do lote'."
      ctaLabel="+ Faixa"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="obra-faixa"
      testId={`nova-faixa-obra-${obraId}`}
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
              placeholder="120+000 (ponto: igual ao inicial)"
              inputMode="decimal"
            />
            {erro("km_final") && <p className={errorCls}>{erro("km_final")}</p>}
          </label>
        </div>
        <label className="block">
          <span className={labelCls}>Sentido (opcional)</span>
          <input
            className={inputClsData}
            value={sentido}
            onChange={(e) => setSentido(e.target.value)}
            placeholder="ex.: Norte–Sul"
          />
          {erro("sentido") && <p className={errorCls}>{erro("sentido")}</p>}
        </label>
        {state && !state.ok && !state.fieldErrors && <p className={errorCls}>{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <SalvarIcon width={20} height={20} />
          {pending ? "Gravando…" : "Gravar faixa"}
        </button>
      </form>
    </FormPanel>
  );
}
