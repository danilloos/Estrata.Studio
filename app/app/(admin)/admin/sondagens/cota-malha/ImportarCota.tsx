"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { RelatorioCota, ResultadoImportacao } from "@/lib/sondagem/cota_malha";
import { analisarCotaAction, importarCotaAction, recalcularCotasAction } from "./actions";
import { inputClsDataRing } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";

type Fonte = "mdt_anadem" | "topografia_projeto";

const FONTES: { valor: Fonte; rotulo: string; ajuda: string }[] = [
  { valor: "mdt_anadem", rotulo: "MDT ANADEM", ajuda: "Amostrado fora do sistema (script db/tools/anadem_amostrar.py). Precisão de metros." },
  { valor: "topografia_projeto", rotulo: "Topografia do projeto", ajuda: "Prevalece sobre o MDT no marco que tiver as duas." },
];

export function ImportarCota({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [fonte, setFonte] = useState<Fonte>("mdt_anadem");
  const [fonteRef, setFonteRef] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [relatorio, setRelatorio] = useState<RelatorioCota | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<"analisando" | "gravando" | "recalculando" | null>(null);

  function montar(): FormData | null {
    if (!arquivo) return null;
    const fd = new FormData();
    fd.set("projetoId", projetoId);
    fd.set("fonte", fonte);
    fd.set("fonteRef", fonteRef);
    fd.set("arquivo", arquivo);
    return fd;
  }

  function limpar() {
    setRelatorio(null);
    setResultado(null);
    setErro(null);
  }

  async function analisar() {
    const fd = montar();
    if (!fd) return;
    limpar();
    setOcupado("analisando");
    const r = await analisarCotaAction(fd);
    setOcupado(null);
    if (r.ok) setRelatorio(r.relatorio);
    else setErro(r.error);
  }

  async function confirmar() {
    const fd = montar();
    if (!fd) return;
    setErro(null);
    setOcupado("gravando");
    const r = await importarCotaAction(fd);
    setOcupado(null);
    if (r.ok) {
      setResultado(r.resultado);
      setRelatorio(null);
      router.refresh();
    } else setErro(r.error);
  }

  async function recalcular() {
    setErro(null);
    setOcupado("recalculando");
    const r = await recalcularCotasAction(projetoId);
    setOcupado(null);
    if (r.ok) {
      setResultado((atual) => (atual ? { ...atual, furosAtualizados: r.furosAtualizados, avisoRecalculo: null } : atual));
      router.refresh();
    } else setErro(r.error);
  }

  const podeConfirmar = relatorio !== null && relatorio.errosTotal === 0 && relatorio.inserir + relatorio.atualizar > 0;

  return (
    <section className="rounded-card bg-paper elev-lattice p-5" data-testid="importar-cota">
      <h2 className="font-display text-app-h2 text-forest-ink">Importar cota do terreno</h2>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        CSV com cabeçalho <code className="font-mono">rodovia;km;cota</code> (separador ; ou ,; decimal com vírgula ou ponto;
        km como 56+300 ou 56,3). Cada linha é casada com o marco da concessão de mesma rodovia e km (0,001). Uma cota já
        gravada da mesma fonte no marco é substituída.
      </p>

      <fieldset className="mt-4">
        <legend className={labelCls}>Fonte</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {FONTES.map((f) => (
            <label key={f.valor} className="flex max-w-xs cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="fonte"
                className="mt-1"
                checked={fonte === f.valor}
                onChange={() => {
                  setFonte(f.valor);
                  limpar();
                }}
              />
              <span>
                <span className="text-app-body text-forest-ink">{f.rotulo}</span>
                <span className="block text-app-label text-lichen">{f.ajuda}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={labelCls}>Referência da fonte (opcional)</span>
          <input className={inputClsDataRing} value={fonteRef} onChange={(e) => (setFonteRef(e.target.value), limpar())} maxLength={200} placeholder="ex.: ANADEM v1 · tile S13W040 · ou projeto/revisão" />
        </label>
        <label className="block">
          <span className={labelCls}>Arquivo CSV (até 10 MB)</span>
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className={inputClsDataRing}
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              limpar();
            }}
          />
        </label>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button type="button" className="btn btn-fill" disabled={!arquivo || ocupado !== null} onClick={() => void analisar()}>
          {ocupado === "analisando" ? "Analisando…" : "Analisar arquivo"}
        </button>
        {relatorio && (
          <button type="button" className="btn btn-outline" disabled={!podeConfirmar || ocupado !== null} onClick={() => void confirmar()}>
            {ocupado === "gravando" ? "Gravando…" : "Confirmar importação"}
          </button>
        )}
      </div>

      <div aria-live="polite" className="mt-4">
        {erro && (
          <p className="text-app-label text-status-block-text" role="alert">
            {erro}
          </p>
        )}
        {relatorio && <Relatorio r={relatorio} />}
        {(resultado?.avisoRecalculo || erro?.includes("NÃO foram recalculadas")) && (
          <button type="button" className="btn btn-outline mt-2" disabled={ocupado !== null} onClick={() => void recalcular()}>
            {ocupado === "recalculando" ? "Recalculando…" : "Recalcular cotas dos furos"}
          </button>
        )}
        {resultado && (
          <div className="rounded-input border border-data p-3 text-app-body" data-testid="resultado-importacao">
            <p className="text-forest-ink">
              {resultado.gravados} cota(s) gravada(s).
              {resultado.furosAtualizados !== null && <> Cota de boca atualizada em {resultado.furosAtualizados} furo(s).</>}
            </p>
            {resultado.avisoRecalculo && (
              <p className="mt-1 text-app-label text-status-block-text" role="alert">
                {resultado.avisoRecalculo}
              </p>
            )}
            <p className="mt-1 text-app-label text-lichen">
              Furos com cota levantada (RN) ou arbitrária não são alterados.
            </p>
            {resultado.relatorio.semMarco > 0 && (
              <p className="mt-1 text-app-label text-lichen">{resultado.relatorio.semMarco} linha(s) sem marco correspondente foram ignoradas.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Relatorio({ r }: { r: RelatorioCota }) {
  const Item = ({ n, t, destaque }: { n: number; t: string; destaque?: boolean }) => (
    <div className="rounded-input border border-data px-3 py-2">
      <div className={`text-app-h2 font-display tabular-nums ${destaque && n > 0 ? "text-status-block-text" : "text-forest-ink"}`}>{n}</div>
      <div className="text-app-label text-lichen">{t}</div>
    </div>
  );
  return (
    <div data-testid="relatorio-cota">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Item n={r.inserir} t="a inserir" />
        <Item n={r.atualizar} t="a atualizar" />
        <Item n={r.semMarco} t="sem marco (aviso)" />
        <Item n={r.errosTotal} t="com erro" destaque />
      </div>
      {r.errosTotal > 0 && (
        <div className="mt-3">
          <p className="text-app-label text-status-block-text" role="alert">
            {r.errosTotal} linha(s) com erro: NADA será gravado enquanto o arquivo tiver linhas com erro (o arquivo é recusado inteiro, não só as linhas ruins). Corrija e analise de novo.
          </p>
          <ul className="mt-1 max-h-56 overflow-auto text-app-cell">
            {r.erros.map((e, i) => (
              <li key={i}>
                <span className="font-mono text-lichen">{e.linha ? `linha ${e.linha}` : "arquivo"}</span> — {e.mensagem}
              </li>
            ))}
          </ul>
          {r.errosTotal > r.erros.length && <p className="text-app-label text-lichen">…e mais {r.errosTotal - r.erros.length} erro(s).</p>}
        </div>
      )}
      {r.semMarco > 0 && (
        <div className="mt-3">
          <p className="text-app-label text-lichen">
            {r.semMarco} linha(s) não têm marco nesta concessão (rodovia ou km fora da malha) e serão ignoradas. Primeiras:
          </p>
          <p className="text-app-cell font-mono">{r.semMarcoAmostra.join(" · ")}</p>
        </div>
      )}
    </div>
  );
}
