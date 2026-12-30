"use client";

import { useEffect, useId, useRef, useState } from "react";
import { inputClsPaper } from "@/components/ui/inputCls";
import { formatDecimal, formatTimestamp, FUSO_PADRAO } from "@/lib/domain/format";
import { GMM_MANUAL, GMM_MOTIVO_MIN, type GmmOpcao, type ResolucaoGmm } from "@/lib/ficha/gmm_ref";

interface DensidadeMaximaRefProps {
  readonly valor: number | null;
  readonly resolucao: ResolucaoGmm;
  /** `null` = a lista não foi lida. */
  readonly opcoes: readonly GmmOpcao[] | null;
  readonly refId: string | null;
  readonly motivo: string | null;
  readonly tracoId: string | null;
  readonly origemId: string | null;
  readonly editavel: boolean;
  /** Só em ficha validada: o ensaio de origem mudou depois da validação? */
  readonly situacao?: "em_dia" | "valor_mudou" | "nao_vale";
  readonly exigeMotivo: (refId: string | null) => boolean;
  readonly onEscolher: (refId: string | null, motivo: string | null) => void;
}

const casas = (v: number | null) => (v === null ? "sem valor" : formatDecimal(v, 3));
const validadoEm = (o: GmmOpcao) => (o.validadoEm ? `validado em ${formatTimestamp(o.validadoEm, FUSO_PADRAO)}` : "sem data de validação");

/** De onde vem a densidade máxima da mistura (Gmm) da ficha, e a troca com motivo (DECISÃO-474). */
export function DensidadeMaximaRef({
  valor, resolucao, opcoes, refId, motivo, tracoId, origemId, editavel, situacao = "em_dia", exigeMotivo, onEscolher,
}: DensidadeMaximaRefProps) {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState("");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<{ campo: "escolha" | "motivo"; texto: string } | null>(null);
  const listaRef = useRef<HTMLSelectElement>(null);
  const motivoRef = useRef<HTMLTextAreaElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const jaAbriu = useRef(false);
  // O foco entra na lista ao abrir e volta ao botão ao fechar.
  useEffect(() => {
    if (aberto) {
      jaAbriu.current = true;
      listaRef.current?.focus();
    } else if (jaAbriu.current) botaoRef.current?.focus();
  }, [aberto]);
  useEffect(() => {
    if (erro) (erro.campo === "motivo" ? motivoRef : listaRef).current?.focus();
  }, [erro]);
  const lista = opcoes ?? [];
  const temAutomatico = tracoId !== null && lista.some((o) => o.tracoId === tracoId);
  const origem = resolucao.opcao ?? lista.find((o) => o.id === origemId) ?? null;
  const pedeMotivo = exigeMotivo(escolha || null);

  const abrir = () => {
    setEscolha(refId ?? "");
    setTexto("");
    setErro(null);
    setAberto(true);
  };
  const usar = () => {
    if (!escolha && !temAutomatico) return setErro({ campo: "escolha", texto: "Escolha um ensaio ou digite o valor." });
    if (pedeMotivo && texto.trim().length < GMM_MOTIVO_MIN) return setErro({ campo: "motivo", texto: `Diga o motivo da troca (mínimo de ${GMM_MOTIVO_MIN} letras).` });
    if ((escolha || null) !== refId) onEscolher(escolha || null, texto.trim() || null);
    setAberto(false);
  };

  return (
    <section aria-labelledby={`${id}-t`} className="max-w-[75ch] space-y-3 rounded-card bg-paper elev-lattice p-4 text-app-body text-forest-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={`${id}-t`} className="font-semibold">Densidade máxima da mistura</h2>
          {origem ? (
            <p>
              <span className="tabular-nums font-semibold">{casas(valor)}</span>, do ensaio {origem.codigo}
              {/* Ensaio corrigido depois: a data nova não é a do valor desta ficha. */}
              {situacao === "em_dia" && `, ${validadoEm(origem)}`}
            </p>
          ) : refId === GMM_MANUAL ? (
            <p>
              <span className="tabular-nums font-semibold">{casas(valor)}</span>, valor digitado
            </p>
          ) : editavel && opcoes === null ? (
            <p role="status">Não foi possível ler os ensaios de densidade máxima. Recarregue a página para trocar o valor.</p>
          ) : resolucao.invalida ? (
            <p className="tabular-nums">{casas(valor)}</p>
          ) : editavel && lista.length === 0 ? (
            <p>A obra ainda não tem ensaio de densidade máxima (FE34) validado. Digite o valor.</p>
          ) : editavel ? (
            <p>Nenhum ensaio validado tem a mesma mistura desta ficha. Escolha um ensaio da obra ou digite o valor.</p>
          ) : (
            <p className="tabular-nums">{casas(valor)}</p>
          )}
          {motivo && <p className="whitespace-pre-wrap break-words text-lichen">Motivo da troca: {motivo}</p>}
        </div>
        {editavel && !aberto && lista.length > 0 && (
          <button ref={botaoRef} type="button" className="btn btn-outline min-h-[44px]" onClick={abrir}>
            {resolucao.modo === "livre" ? "Escolher ensaio" : "Trocar"}
          </button>
        )}
      </div>

      {editavel && resolucao.invalida && opcoes !== null && (
        <p role="alert" className="rounded-md bg-status-warn-bg px-3 py-2 text-status-warn-text">
          O ensaio de origem não vale mais: está em correção ou foi retirado. Escolha outro ensaio ou confira o valor.
        </p>
      )}
      {situacao !== "em_dia" && (
        <p role="status" className="rounded-md bg-status-warn-bg px-3 py-2 text-status-warn-text">
          {situacao === "valor_mudou"
            ? `O ensaio foi corrigido depois desta validação. Valor nesta ficha: ${casas(valor)}. Valor atual do ensaio: ${casas(origem?.gmm ?? null)}.`
            : "O ensaio de origem está em correção ou foi retirado depois desta validação."}{" "}
          Esta ficha não muda sozinha. Se for preciso, peça a repetição do ensaio.
        </p>
      )}

      {aberto && (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span>De onde vem o valor</span>
            <select
              ref={listaRef}
              className={`${inputClsPaper(erro?.campo === "escolha")} min-h-[44px]`}
              aria-invalid={erro?.campo === "escolha"}
              aria-describedby={erro?.campo === "escolha" ? `${id}-erro` : undefined}
              value={escolha}
              onChange={(e) => {
                setEscolha(e.target.value);
                setErro(null);
              }}
            >
              <option value="">{temAutomatico ? "Ensaio mais recente da mesma mistura" : "Escolha"}</option>
              {lista.map((o) => (
                <option key={o.id} value={o.id}>
                  {[o.codigo, casas(o.gmm), validadoEm(o), tracoId && o.tracoId === tracoId ? "mesma mistura" : null].filter(Boolean).join(", ")}
                </option>
              ))}
              <option value={GMM_MANUAL}>Digitar o valor</option>
            </select>
          </label>
          {pedeMotivo && (
            <label className="block space-y-1">
              <span>Motivo da troca (mínimo de {GMM_MOTIVO_MIN} letras)</span>
              <textarea
                ref={motivoRef}
                className={inputClsPaper(erro?.campo === "motivo")}
                aria-invalid={erro?.campo === "motivo"}
                aria-describedby={erro?.campo === "motivo" ? `${id}-erro` : undefined}
                rows={3}
                maxLength={500}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </label>
          )}
          {erro && (
            <p id={`${id}-erro`} role="alert" className="text-status-block-text">
              {erro.texto}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-fill min-h-[44px]" onClick={usar}>
              Usar
            </button>
            <button type="button" className="btn btn-outline min-h-[44px]" onClick={() => setAberto(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
