"use client";

import { useState, useTransition } from "react";
import { gravarGreideAction } from "@/lib/cadastro/greide/actions";
import {
  JUSTIFICATIVA_MAX,
  JUSTIFICATIVA_MIN,
  type LinhaRecusada,
  type PontoGreide,
} from "@/lib/cadastro/greide/schema";
import type { CenarioGreide } from "@/lib/cadastro/status";
import { lerColagem, type LimitesDoTrecho } from "@/lib/domain/cadastro/perfil_colagem";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import { FormPanel } from "@/components/ui/FormPanel";

/**
 * Edição do perfil (só o administrador; quem decide é a página, com `podeAdministrar`): digitar um ponto e colar da
 * planilha. Uma justificativa por gravação. Colar confere antes de gravar e uma linha errada recusa tudo; o banco confere de
 * novo e é a autoridade. A rampa nunca é digitada: o banco a calcula e a tela mostra o que ele devolve.
 */
export interface PerfilEdicaoProps {
  eixoId: string;
  trecho: string;
  cenario: CenarioGreide;
  limites: LimitesDoTrecho;
  /** Chamado com o que o banco devolveu (os pontos do trecho e cenário, já com as rampas recalculadas). */
  onGravado: (trecho: string, cenario: CenarioGreide, pontos: PontoGreide[], mensagem: string) => void;
}

export const POR_QUE = "Por que esta alteração? (ex.: revisão B do projeto)";
const FALTA_JUSTIFICATIVA = `Escreva por que esta alteração (de ${JUSTIFICATIVA_MIN} a ${JUSTIFICATIVA_MAX} caracteres).`;

const justificativaValida = (t: string): boolean => {
  const n = t.trim().length;
  return n >= JUSTIFICATIVA_MIN && n <= JUSTIFICATIVA_MAX;
};

const campo = "mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body";
const rotulo = "block text-app-label font-medium text-lichen";

function CampoJustificativa({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <label className="block">
      <span className={rotulo}>{POR_QUE}</span>
      <textarea
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        rows={2}
        maxLength={JUSTIFICATIVA_MAX}
        className={`${campo} resize-none`}
      />
    </label>
  );
}

export function PerfilEdicao({ eixoId, trecho, cenario, limites, onGravado }: PerfilEdicaoProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5" data-testid="perfil-edicao">
      <DigitarPonto eixoId={eixoId} trecho={trecho} cenario={cenario} limites={limites} onGravado={onGravado} />
      <ColarDaPlanilha eixoId={eixoId} trecho={trecho} cenario={cenario} limites={limites} onGravado={onGravado} />
    </div>
  );
}

function DigitarPonto({ eixoId, trecho, cenario, limites, onGravado }: PerfilEdicaoProps) {
  const [aberto, setAberto] = useState(false);
  const [km, setKm] = useState("");
  const [cota, setCota] = useState("");
  const [curva, setCurva] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  function gravar() {
    setErro(null);
    // Mesma leitura da colagem: uma linha com as três colunas.
    const lida = lerColagem(`${km}\t${cota}\t${curva}`, limites).linhas[0];
    if (!lida || lida.erro) return setErro(lida?.erro ? `${lida.erro[0].toUpperCase()}${lida.erro.slice(1)}.` : "Informe km e cota.");
    if (!justificativaValida(justificativa)) return setErro(FALTA_JUSTIFICATIVA);
    iniciar(async () => {
      const r = await gravarGreideAction({
        eixoId,
        trecho,
        cenario,
        pontos: [{ km: lida.km, cota: lida.cota, comp_curva_m: lida.compCurvaM }],
        justificativa,
      });
      if (!r.ok) return setErro(r.error);
      onGravado(trecho, cenario, r.pontos, r.mensagem);
      setKm("");
      setCota("");
      setCurva("");
      setJustificativa("");
      setAberto(false);
    });
  }

  return (
    <FormPanel
      title="Incluir ou alterar ponto do greide"
      subtitle={`Trecho ${trecho}, cenário ${cenario.toLowerCase()}. O km que já existe é alterado; km novo é incluído.`}
      ctaLabel="Incluir ou alterar ponto"
      ctaVariant="outline"
      somenteEscrita={false}
      open={aberto}
      onOpenChange={setAberto}
      storageKey="perfil-digitar-ponto"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={rotulo}>Km</span>
          <input value={km} onChange={(e) => setKm(e.target.value)} inputMode="decimal" className={`${campo} font-mono tabular-nums`} />
        </label>
        <label className="block">
          <span className={rotulo}>Cota (m)</span>
          <input value={cota} onChange={(e) => setCota(e.target.value)} inputMode="decimal" className={`${campo} font-mono tabular-nums`} />
        </label>
        <label className="block">
          <span className={rotulo}>Comprimento da curva (m)</span>
          <input value={curva} onChange={(e) => setCurva(e.target.value)} inputMode="decimal" placeholder="0" className={`${campo} font-mono tabular-nums`} />
        </label>
      </div>
      <p className="mt-2 text-app-label text-lichen">
        Km entre {formatDecimal(Math.min(limites.kmIni, limites.kmFim), 3)} e {formatDecimal(Math.max(limites.kmIni, limites.kmFim), 3)}. As rampas o sistema calcula.
      </p>
      <div className="mt-3">
        <CampoJustificativa valor={justificativa} aoMudar={setJustificativa} />
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn btn-primary btn-sm min-h-11 lg:min-h-0" onClick={gravar} disabled={pendente} aria-busy={pendente}>
          {pendente ? "Gravando…" : "Gravar"}
        </button>
      </div>
    </FormPanel>
  );
}

function ColarDaPlanilha({ eixoId, trecho, cenario, limites, onGravado }: PerfilEdicaoProps) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [recusadas, setRecusadas] = useState<LinhaRecusada[]>([]);
  const [pendente, iniciar] = useTransition();

  const lido = lerColagem(texto, limites);
  const n = lido.linhas.length;
  const doBanco = new Map(recusadas.map((l) => [l.linha, l.motivo]));

  const resumo =
    n === 0
      ? "Cole as linhas copiadas da planilha."
      : lido.erros > 0
        ? `Corrija ${lido.erros} ${lido.erros === 1 ? "linha" : "linhas"} antes de gravar.`
        : `${n} ${n === 1 ? "linha lida" : "linhas lidas"}, nenhuma com problema.`;

  function mudouTexto(v: string) {
    setTexto(v);
    setErro(null);
    setRecusadas([]);
  }

  function gravar() {
    setErro(null);
    setRecusadas([]);
    if (n === 0 || lido.erros > 0) return;
    if (!justificativaValida(justificativa)) return setErro(FALTA_JUSTIFICATIVA);
    iniciar(async () => {
      const r = await gravarGreideAction({
        eixoId,
        trecho,
        cenario,
        pontos: lido.linhas.map((l) => ({ km: l.km, cota: l.cota, comp_curva_m: l.compCurvaM })),
        justificativa,
      });
      if (!r.ok) {
        setErro(r.error);
        setRecusadas(r.linhas ?? []);
        return;
      }
      onGravado(trecho, cenario, r.pontos, r.mensagem);
      setTexto("");
      setJustificativa("");
      setAberto(false);
    });
  }

  return (
    <FormPanel
      title="Colar pontos da planilha"
      subtitle={`Trecho ${trecho}, cenário ${cenario.toLowerCase()}. Uma linha errada recusa tudo.`}
      ctaLabel="Colar da planilha"
      ctaVariant="outline"
      somenteEscrita={false}
      open={aberto}
      onOpenChange={setAberto}
      storageKey="perfil-colar-planilha"
    >
      <label className="block">
        <span className={rotulo}>Linhas copiadas da planilha (km, cota e comprimento da curva)</span>
        <textarea
          value={texto}
          onChange={(e) => mudouTexto(e.target.value)}
          rows={5}
          spellCheck={false}
          placeholder={"20,000\t100,0\t0\n20,200\t101,0\t0"}
          className={`${campo} font-mono tabular-nums`}
        />
      </label>
      <p className="mt-1 text-app-label text-lichen">
        Separe as colunas com tabulação (copiar do Excel) ou ponto e vírgula. Vírgula ou ponto nos decimais. A primeira linha pode ser o cabeçalho.
      </p>

      <p className="mt-3 text-app-body text-forest-ink" data-testid="colagem-resumo">
        {resumo}
      </p>
      {n > 0 && (
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full border-collapse">
            <caption className="sr-only">Conferência das linhas coladas</caption>
            <thead>
              <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
                <th scope="col" className="py-1 pr-3">Linha</th>
                <th scope="col" className="py-1 pr-3 text-right">Km</th>
                <th scope="col" className="py-1 pr-3 text-right">Cota (m)</th>
                <th scope="col" className="py-1 pr-3 text-right">Curva (m)</th>
                <th scope="col" className="py-1">Situação</th>
              </tr>
            </thead>
            <tbody>
              {lido.linhas.map((l) => {
                const problema = l.erro ?? doBanco.get(l.linha) ?? null;
                return (
                  <tr key={l.linha} className="data-border align-top">
                    <td className="py-1 pr-3 text-app-cell font-mono tabular-nums">{l.linha}</td>
                    <td className="py-1 pr-3 text-right text-app-cell font-mono tabular-nums">{l.km === null ? "—" : formatDecimal(l.km, 3)}</td>
                    <td className="py-1 pr-3 text-right text-app-cell font-mono tabular-nums">{l.cota === null ? "—" : formatDecimal(l.cota, 3)}</td>
                    <td className="py-1 pr-3 text-right text-app-cell font-mono tabular-nums">
                      {l.compCurvaM === null ? "—" : formatDecimalAte(l.compCurvaM, 3)}
                    </td>
                    <td className={problema ? "py-1 text-app-cell text-status-block-text" : "py-1 text-app-cell text-lichen"}>
                      {problema ? <span>{problema}</span> : "Pronta"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3">
        <CampoJustificativa valor={justificativa} aoMudar={setJustificativa} />
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          className="btn btn-primary btn-sm min-h-11 lg:min-h-0"
          onClick={gravar}
          disabled={pendente || n === 0 || lido.erros > 0}
          aria-busy={pendente}
        >
          {pendente ? "Gravando…" : "Gravar"}
        </button>
      </div>
    </FormPanel>
  );
}
