"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";

import { abrirFichaRecebimentoAction } from "./actions";

/**
 * Mapa ligante.codigo → FE catalogada — só os 3 códigos com FE hoje.
 * Chaveado pelo código canônico ANP (T-91), estável — antes era o `tipo`
 * livre da tabela `ligante` (achado de fragilidade: qualquer edição de nome
 * quebrava silenciosamente esse lookup).
 *
 * Vive AQUI (componente cliente), não em `actions.ts` ("use server"):
 * Next.js só cruza o boundary de Server Actions para exports que são
 * FUNÇÃO — um `const` de dado puro exportado de um arquivo "use server"
 * chega `undefined` no bundle do cliente (achado real do passe visual —
 * o lookup falhava silenciosamente, sem erro de build nem de runtime).
 */
export const LIGANTE_CODIGO_TO_FE: Record<string, string> = {
  "CAP-AB8": "FE14",
  "CAP-AB22": "FE14",
  "CAP-60-85-E": "FE15",
  "CAP-50-70": "FE17",
};

/**
 * UsinaEnsaiosWizard (funil control-usina, 2026-08-24) — recebimento de
 * carga de ligante/emulsão, 3 passos: usina → NF-e + ensaio → revisar.
 * Molde do NovaFichaWizard (funil geral): stepper simples, styling Studio.
 */

export interface UsinaOption {
  id: string;
  nome: string;
}

export interface NfeOption {
  id: string;
  numero: string;
  dataChegada: string;
  quantidadeT: number;
  liganteNome: string;
  liganteCodigo: string;
}

export interface FeOption {
  code: string;
  label: string;
}

const STEPS = ["Usina", "NF-e e ensaio", "Revisar"] as const;

const selectCls =
  "w-full min-h-[48px] px-3 rounded-[7px] border border-input bg-paper text-[16px] text-forest-ink focus:outline-none focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500";
const labelCls = "block text-app-label font-medium text-lichen mb-1";
const btnVoltar =
  "flex-1 min-h-[48px] rounded-[7px] border border-subtle text-[15px] font-bold text-forest-ink hover:bg-parchment transition-colors";
const btnAvancar =
  "flex-1 min-h-[48px] rounded-[7px] bg-forest-ink text-parchment text-[15px] font-bold disabled:opacity-60 hover:bg-forest-ink-hover transition-colors";

export function UsinaEnsaiosWizard({
  obraId,
  usinas,
  usinaSelecionada,
  nfes,
  feCodesLigante,
  nfeFixa,
}: {
  obraId: string;
  usinas: readonly UsinaOption[];
  usinaSelecionada: string;
  nfes: readonly NfeOption[];
  feCodesLigante: readonly FeOption[];
  /** Entrada única a partir de `NfeDetalhe` (`?nfeId=`) — pula usina+seleção
   *  de NF-e, o wizard nasce direto no passo 2 com a NF já travada. */
  nfeFixa?: NfeOption | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState(nfeFixa ? 2 : usinaSelecionada ? 2 : 1);
  const [usinaId, setUsinaId] = useState(usinaSelecionada);
  const [nfeId, setNfeId] = useState(nfeFixa?.id ?? "");
  const [feCode, setFeCode] = useState(
    nfeFixa ? LIGANTE_CODIGO_TO_FE[nfeFixa.liganteCodigo] ?? "" : ""
  );
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const nfesEfetivas = nfeFixa ? [nfeFixa] : nfes;

  function aoTrocarUsina(novaUsina: string) {
    setUsinaId(novaUsina);
    setNfeId("");
    setFeCode("");
    // Navega pro passo 2 já aqui — o server round-trip (router.push) só traz
    // a lista de NF-e; sem isso o wizard fica preso no passo 1 porque
    // `useState(usinaSelecionada ? 2 : 1)` só roda no mount, não em cada
    // prop nova (achado do passe visual).
    setStep(novaUsina ? 2 : 1);
    const params = new URLSearchParams();
    if (novaUsina) params.set("usina", novaUsina);
    router.push(`/usina-ensaios${params.size ? `?${params}` : ""}`);
  }

  function aoEscolherNfe(novoNfeId: string) {
    setNfeId(novoNfeId);
    const nfe = nfes.find((n) => n.id === novoNfeId);
    const sugestao = nfe ? LIGANTE_CODIGO_TO_FE[nfe.liganteCodigo] : undefined;
    setFeCode(sugestao ?? "");
  }

  async function abrirFicha() {
    if (!obraId || !nfeId || !feCode) return;
    setPending(true);
    setErro(null);
    try {
      const result = await abrirFichaRecebimentoAction({ obraId, nfeId, feCode });
      if (!result.ok) {
        setErro(result.error);
      } else {
        router.push(`/fichas/${result.fichaId}`);
      }
    } catch {
      setErro("Sem conexão para abrir a ficha.");
    } finally {
      setPending(false);
    }
  }

  const nfeEscolhida = nfesEfetivas.find((n) => n.id === nfeId);
  const usinaNome = usinas.find((u) => u.id === usinaId)?.nome ?? usinaId;
  const feLabel = feCodesLigante.find((f) => f.code === feCode)?.label ?? feCode;

  return (
    <div className="space-y-4" data-testid="usina-ensaios-wizard">
      <ol className="flex items-center gap-2" aria-label="Etapas">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2 flex-1">
            <span
              aria-hidden="true"
              className={clsx("h-2 flex-1 rounded-full", i < step ? "bg-forest-ink" : "bg-parchment")}
            />
            <span
              className={clsx(
                "text-app-label whitespace-nowrap",
                i === step - 1 ? "font-bold text-forest-ink" : "text-lichen"
              )}
            >
              {i + 1}. {s}
            </span>
          </li>
        ))}
      </ol>

      {/* PASSO 1 — Usina */}
      {step === 1 && (
        <section className="space-y-4" data-testid="usina-ensaios-passo-usina">
          <div>
            <label htmlFor="usina-ensaios-select-usina" className={labelCls}>
              Usina *
            </label>
            <select
              id="usina-ensaios-select-usina"
              value={usinaId}
              onChange={(e) => aoTrocarUsina(e.target.value)}
              data-testid="usina-ensaios-select-usina"
              className={selectCls}
            >
              <option value="">Selecione a usina…</option>
              {usinas.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
            {usinas.length === 0 && (
              <p className="text-app-label text-lichen mt-1">
                Nenhuma usina cadastrada nesta obra — cadastre em Cadastros → Usinas.
              </p>
            )}
          </div>
        </section>
      )}

      {/* PASSO 2 — NF-e + ensaio */}
      {step === 2 && (
        <section className="space-y-4" data-testid="usina-ensaios-passo-nfe">
          {nfeFixa ? (
            <div
              className="rounded-lg border border-subtle bg-parchment/30 p-3.5"
              data-testid="usina-ensaios-nfe-travada"
            >
              <p className="text-app-label text-lichen">NF-e (entrada única — dado da tela anterior)</p>
              <p className="font-semibold text-forest-ink text-body-sm mt-0.5">
                {nfeFixa.numero} — {nfeFixa.liganteNome} · {nfeFixa.quantidadeT} t · {nfeFixa.dataChegada}
              </p>
            </div>
          ) : (
            <div>
              <label htmlFor="usina-ensaios-select-nfe" className={labelCls}>
                NF-e pendente de ensaio *
              </label>
              <select
                id="usina-ensaios-select-nfe"
                value={nfeId}
                onChange={(e) => aoEscolherNfe(e.target.value)}
                data-testid="usina-ensaios-select-nfe"
                className={selectCls}
                disabled={nfes.length === 0}
              >
                <option value="">
                  {nfes.length === 0 ? "Nenhuma NF-e pendente nesta usina" : "Selecione a NF-e…"}
                </option>
                {nfes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.numero} — {n.liganteNome} · {n.quantidadeT} t · {n.dataChegada}
                  </option>
                ))}
              </select>
              {nfes.length === 0 && (
                <p className="text-app-label text-lichen mt-1">
                  Todas as NF-es desta usina já têm ficha de ensaio, ou nenhuma foi cadastrada.
                </p>
              )}
            </div>
          )}

          {nfeId && (
            <div>
              <label htmlFor="usina-ensaios-select-fe" className={labelCls}>
                Tipo de ensaio (ficha) *
              </label>
              <select
                id="usina-ensaios-select-fe"
                value={feCode}
                onChange={(e) => setFeCode(e.target.value)}
                data-testid="usina-ensaios-select-fe"
                className={selectCls}
              >
                <option value="">Selecione a ficha de ensaio…</option>
                {feCodesLigante.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.code} — {f.label}
                  </option>
                ))}
              </select>
              {!LIGANTE_CODIGO_TO_FE[nfeEscolhida?.liganteCodigo ?? ""] && (
                <p className="text-app-label text-lichen mt-1">
                  Sem ficha catalogada pra "{nfeEscolhida?.liganteNome}" — escolha manualmente.
                </p>
              )}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            {nfeFixa ? (
              <Link href={`/nfe/${nfeFixa.id}`} className={clsx(btnVoltar, "flex items-center justify-center")}>
                Voltar à NF-e
              </Link>
            ) : (
              <button type="button" onClick={() => setStep(1)} className={btnVoltar}>
                Voltar
              </button>
            )}
            <button
              type="button"
              disabled={!nfeId || !feCode}
              onClick={() => setStep(3)}
              data-testid="usina-ensaios-btn-revisar"
              className={btnAvancar}
            >
              Revisar
            </button>
          </div>
        </section>
      )}

      {/* PASSO 3 — Revisar */}
      {step === 3 && (
        <section className="space-y-4" data-testid="usina-ensaios-passo-revisar">
          <dl className="rounded-lg border border-subtle bg-paper p-4 space-y-3 text-app-body">
            {!nfeFixa && (
              <div>
                <dt className="text-app-label text-lichen">Usina</dt>
                <dd className="font-semibold text-forest-ink">{usinaNome}</dd>
              </div>
            )}
            <div>
              <dt className="text-app-label text-lichen">NF-e</dt>
              <dd className="font-semibold text-forest-ink">
                {nfeEscolhida?.numero} — {nfeEscolhida?.liganteNome} ({nfeEscolhida?.quantidadeT} t)
              </dd>
            </div>
            <div>
              <dt className="text-app-label text-lichen">Ficha</dt>
              <dd className="font-semibold text-forest-ink">
                {feCode} — {feLabel}
              </dd>
            </div>
          </dl>
          <p className="text-app-label text-mist">
            A ficha abre em status <strong>rascunho</strong> — os dados do ensaio são preenchidos no
            formulário completo.
          </p>

          {erro && (
            <p role="alert" className="text-app-body text-status-block-text p-2 bg-status-block-bg rounded">
              {erro}
            </p>
          )}

          <div className="flex gap-2">
            <button type="button" onClick={() => setStep(2)} className={btnVoltar}>
              Voltar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void abrirFicha()}
              data-testid="usina-ensaios-btn-abrir"
              className={btnAvancar}
            >
              {pending ? "Abrindo…" : "Abrir ficha"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
