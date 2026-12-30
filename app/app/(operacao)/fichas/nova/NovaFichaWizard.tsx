"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";

import { QrScanner } from "@/components/ui/QrScanner";
import { Modal } from "@/components/ui/Modal";
import { computeCalibracaoStatus } from "@/lib/equipamento/status";
import {
  CATEGORIAS,
  CATEGORIA_LABEL,
  SUBGRUPOS_ASFALTO,
  SUBGRUPO_LABEL,
  categoriaDaFamilia,
  subgrupoDeAsfalto,
} from "@/lib/ficha/categorias";
import {
  consultarEquipamentoAction,
  abrirFichaAction,
  type EquipamentoResumo,
} from "./actions";
import { feLigaTraco } from "@/lib/ficha/status";
import type { TracoOpcao } from "@/lib/ficha/traco";

/**
 * NovaFichaWizard (funil Control S2, 2026-08-24) — entrada única do menu
 * Control: "Novo ensaio". 5 passos:
 *   1. Equipamento (OPCIONAL — scan QR/código, ou "Pular"; deep-link do
 *      dispatcher de /campo já chega com o equipamento resolvido e pula
 *      este passo)
 *   2. Trecho + etapa (+ comentário livre sobre a execução)
 *   3. Classe do serviço (Solos/Asfalto/Concreto — filtra o catálogo de FEs)
 *   4. Ensaio (tipo de ficha, já filtrado pela classe)
 *   5. Revisar → abre a ficha RASCUNHO com o cabeçalho preenchido
 * Molde do AplicacaoCampoWizard (T-30): stepper, alvo de toque 56px.
 */

export interface ObraOption {
  id: string;
  nome: string;
  projeto_nome: string;
}

export interface TrechoOption {
  id: string;
  label: string;
}

export interface EtapaOption {
  id: string;
  nome: string;
}

export interface FeOption {
  code: string;
  label: string;
  familia: string;
}

/** As classes são as categorias da lista de fichas (mesma ordem e rótulos, `lib/ficha/categorias.ts`). */
const CLASSES = CATEGORIAS.map((c) => ({ value: c, label: CATEGORIA_LABEL[c] }));

const STEPS = ["Equipamento", "Segmento e etapa", "Classe", "Ensaio", "Revisar"] as const;

const STATUS_CALIBRACAO_CLS: Record<string, string> = {
  vencido: "text-status-block-text bg-status-block-bg",
  a_vencer: "text-status-warn-text bg-status-warn-bg",
  valido: "text-status-ok-text bg-status-ok-bg",
  sem_certificado: "text-lichen bg-parchment",
};

const STATUS_CALIBRACAO_LABEL: Record<string, string> = {
  vencido: "Calibração vencida",
  a_vencer: "Calibração a vencer",
  valido: "Calibração válida",
  sem_certificado: "Sem certificado",
};

const inputCls =
  "w-full min-h-[56px] px-3 rounded-sm border border-input bg-paper text-[16px] text-forest-ink focus:outline-hidden focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500 disabled:opacity-60";
const selectCls =
  "w-full min-h-[56px] px-3 rounded-sm border border-input bg-paper text-[16px] text-forest-ink focus:outline-hidden focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500";
const labelCls = "block text-app-label font-medium text-lichen mb-1";
const btnVoltar =
  "flex-1 min-h-[56px] rounded-sm border border-subtle text-[15px] font-bold text-forest-ink hover:bg-parchment transition-colors";
const btnCancelar =
  "min-h-[44px] px-4 rounded-sm text-[15px] font-medium text-lichen hover:bg-parchment hover:text-forest-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/60 transition-colors";
const btnAvancar =
  "flex-1 min-h-[56px] rounded-sm bg-accent-700 text-paper text-[15px] font-bold disabled:opacity-60 hover:bg-accent-900 transition-colors";

export function NovaFichaWizard({
  equipamentoInicial,
  codigoInicial,
  obras,
  trechos,
  etapas,
  feCodes,
  tracos = [],
  obraSelecionada,
  podeConfigurarEtapas = false,
}: {
  equipamentoInicial: EquipamentoResumo | null;
  codigoInicial: string | null;
  obras: readonly ObraOption[];
  trechos: readonly TrechoOption[];
  etapas: readonly EtapaOption[];
  feCodes: readonly FeOption[];
  /** Misturas da concessão da obra; aparecem só no ensaio de mistura asfáltica. */
  tracos?: readonly TracoOpcao[];
  obraSelecionada: string;
  /** Admin pode cadastrar etapa em /admin/obras/[id] — habilita o link do aviso "Obra sem etapa". */
  podeConfigurarEtapas?: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(equipamentoInicial ? 2 : 1);

  const [equipamento, setEquipamento] = useState<EquipamentoResumo | null>(
    equipamentoInicial
  );
  const [codigo, setCodigo] = useState(codigoInicial ?? "");
  const [buscando, setBuscando] = useState(false);
  const [naoEncontrado, setNaoEncontrado] = useState(false);
  const [erroConsulta, setErroConsulta] = useState<string | null>(null);

  const [obraId, setObraId] = useState(obraSelecionada);
  const [trechoId, setTrechoId] = useState("");
  const [etapaObraId, setEtapaObraId] = useState("");
  const [comentarioEtapa, setComentarioEtapa] = useState("");
  const [classe, setClasse] = useState("");
  const [feCode, setFeCode] = useState("");
  const [tracoId, setTracoId] = useState("");

  const [pending, setPending] = useState(false);
  const [erroAbrir, setErroAbrir] = useState<string | null>(null);
  const [confirmandoCancelar, setConfirmandoCancelar] = useState(false);

  // Deep-link por código (?codigo=EQ-…) resolve o equipamento no mount.
  useEffect(() => {
    if (codigoInicial && !equipamentoInicial) {
      void consultar(codigoInicial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function consultar(valor: string) {
    const v = valor.trim();
    if (!v) return;
    setBuscando(true);
    setErroConsulta(null);
    setNaoEncontrado(false);
    try {
      const result = await consultarEquipamentoAction(v);
      if (!result.ok) {
        setErroConsulta(result.error);
      } else if (!result.equipamento) {
        setNaoEncontrado(true);
      } else {
        setEquipamento(result.equipamento);
        setStep(2);
      }
    } catch {
      setErroConsulta("Sem conexão para consultar o equipamento.");
    } finally {
      setBuscando(false);
    }
  }

  /** Trocar obra re-renderiza o server component (traz trechos + etapas). */
  function aoTrocarObra(novaObra: string) {
    setObraId(novaObra);
    setTrechoId("");
    setEtapaObraId("");
    setTracoId("");
    const params = new URLSearchParams();
    if (equipamento) params.set("equipamento", equipamento.id);
    else if (codigo.trim()) params.set("codigo", codigo.trim());
    if (novaObra) params.set("obra", novaObra);
    router.push(`/fichas/nova${params.size ? `?${params}` : ""}`);
  }

  function aoEscolherClasse(novaClasse: string) {
    setClasse(novaClasse);
    const feAtual = feCodes.find((f) => f.code === feCode);
    if (feAtual && categoriaDaFamilia(feAtual.familia) !== novaClasse) {
      setFeCode("");
      setTracoId("");
    }
  }

  async function abrirFicha() {
    if (!obraId || !trechoId || !etapaObraId || !feCode) return;
    setPending(true);
    setErroAbrir(null);
    try {
      const result = await abrirFichaAction({
        obraId,
        trechoId,
        etapaObraId,
        comentarioEtapa: comentarioEtapa.trim() || undefined,
        feCode,
        equipamentoId: equipamento?.id,
        tracoId: tracoId || undefined,
      });
      if (!result.ok) {
        setErroAbrir(result.error);
      } else {
        router.push(`/fichas/${result.fichaId}`);
      }
    } catch {
      setErroAbrir("Sem conexão para abrir a ficha.");
    } finally {
      setPending(false);
    }
  }

  // "Já digitou ou escolheu algo": qualquer valor diferente do que a página trouxe.
  const temDados =
    equipamento?.id !== equipamentoInicial?.id ||
    codigo.trim() !== (codigoInicial ?? "").trim() ||
    trechoId !== "" ||
    etapaObraId !== "" ||
    comentarioEtapa.trim() !== "" ||
    classe !== "" ||
    feCode !== "";

  function aoCancelar() {
    if (temDados) setConfirmandoCancelar(true);
    else router.push("/fichas");
  }

  const classeOpcao = CLASSES.find((c) => c.value === classe);
  const feCodesFiltrados = classeOpcao
    ? feCodes.filter((f) => categoriaDaFamilia(f.familia) === classeOpcao.value)
    : feCodes;
  const opcaoFe = (f: FeOption) => (
    <option key={f.code} value={f.code}>
      {f.code} — {f.label}
    </option>
  );

  const trechoLabel = trechos.find((t) => t.id === trechoId)?.label ?? trechoId;
  const etapaLabel = etapas.find((e) => e.id === etapaObraId)?.nome ?? etapaObraId;
  const feLabel = feCodes.find((f) => f.code === feCode)?.label ?? feCode;
  const calibracao = equipamento
    ? computeCalibracaoStatus(equipamento.data_validade)
    : null;

  return (
    <div className="space-y-4" data-testid="nova-ficha-wizard">
      {/* Stepper (molde AplicacaoCampoWizard) */}
      <ol className="flex items-center gap-2" aria-label="Etapas">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2 flex-1">
            <span
              aria-hidden="true"
              className={clsx(
                "h-2 flex-1 rounded-full",
                i < step ? "bg-forest-ink" : "bg-parchment"
              )}
            />
            <span
              className={clsx(
                "text-app-label whitespace-nowrap",
                i === step - 1 ? "font-bold text-forest-ink" : "text-lichen"
              )}
            >
              {i + 1}
              <span data-etapa-nome className={i === step - 1 ? undefined : "max-sm:sr-only"}>
                . {s}
              </span>
            </span>
          </li>
        ))}
      </ol>

      {/* PASSO 1 — Equipamento (opcional) */}
      {step === 1 && (
        <section className="space-y-4" data-testid="nova-ficha-passo-equipamento">
          <QrScanner
            onTicket={(t) => void consultar(t)}
            rotulo="código do equipamento"
          />

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void consultar(codigo);
            }}
          >
            <input
              type="text"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="Código do equipamento (EQ-000042)"
              aria-label="Código do equipamento"
              data-testid="nova-ficha-input-codigo"
              className={clsx(inputCls, "flex-1")}
            />
            <button
              type="submit"
              disabled={buscando}
              data-testid="nova-ficha-btn-consultar"
              className="min-h-[56px] px-5 rounded-sm bg-accent-700 text-paper text-[15px] font-bold disabled:opacity-60 hover:bg-accent-900 transition-colors whitespace-nowrap"
            >
              {buscando ? "Consultando…" : "Consultar"}
            </button>
          </form>

          {naoEncontrado && (
            <p
              data-testid="nova-ficha-nao-encontrado"
              className="text-app-body text-status-warn-text p-3 bg-status-warn-bg rounded border border-status-warn-dot"
            >
              Equipamento não encontrado no seu tenant. Confira o código do
              rótulo (EQ-XXXXXX) ou cadastre-o em Cadastros → Equipamentos.
            </p>
          )}
          {erroConsulta && (
            <p role="alert" className="text-app-body text-status-block-text p-2 bg-status-block-bg rounded">
              {erroConsulta}
            </p>
          )}

          <button
            type="button"
            onClick={() => setStep(2)}
            data-testid="nova-ficha-btn-pular-equipamento"
            className={btnVoltar}
          >
            Pular — sem equipamento
          </button>

          <Link
            href="/fichas"
            data-testid="nova-ficha-link-voltar-lista"
            className={clsx(btnVoltar, "flex items-center justify-center")}
          >
            Voltar para a lista
          </Link>
        </section>
      )}

      {/* Card do equipamento identificado (passos 2+) */}
      {equipamento && step > 1 && (
        <div
          data-testid="nova-ficha-equipamento-card"
          className="rounded-lg border border-subtle bg-paper p-4 elev-lattice space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-app-label font-sans font-semibold text-lichen">
                Equipamento
              </p>
              <p className="text-[18px] font-bold text-forest-ink leading-tight">
                {equipamento.codigo}
              </p>
            </div>
            {calibracao && (
              <span
                data-testid="nova-ficha-calibracao"
                className={clsx(
                  "text-app-label font-semibold px-2 py-1 rounded",
                  STATUS_CALIBRACAO_CLS[calibracao]
                )}
              >
                {STATUS_CALIBRACAO_LABEL[calibracao]}
              </span>
            )}
          </div>
          <p className="text-app-body text-forest-ink">{equipamento.descricao}</p>
          {equipamento.marca && (
            <p className="text-app-label text-lichen">Marca: {equipamento.marca}</p>
          )}
          {calibracao === "vencido" && (
            <p className="text-app-label text-status-block-text">
              ⚠ Calibração vencida — o ensaio pode ser registrado, mas o
              certificado deve ser renovado (regra T-69: aviso, não bloqueio).
            </p>
          )}
        </div>
      )}

      {/* PASSO 2 — Trecho + etapa */}
      {step === 2 && (
        <section className="space-y-4" data-testid="nova-ficha-passo-trecho-etapa">
          <div>
            <label htmlFor="nova-ficha-obra" className={labelCls}>
              Obra *
            </label>
            <select
              id="nova-ficha-obra"
              value={obraId}
              onChange={(e) => aoTrocarObra(e.target.value)}
              data-testid="nova-ficha-select-obra"
              className={selectCls}
            >
              <option value="">Selecione a obra…</option>
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome} ({o.projeto_nome})
                </option>
              ))}
            </select>
          </div>

          {obraId && (
            <>
              <div>
                <label htmlFor="nova-ficha-trecho" className={labelCls}>
                  Trecho *
                </label>
                <select
                  id="nova-ficha-trecho"
                  value={trechoId}
                  onChange={(e) => setTrechoId(e.target.value)}
                  data-testid="nova-ficha-select-trecho"
                  className={selectCls}
                  disabled={trechos.length === 0}
                >
                  <option value="">
                    {trechos.length === 0 ? "Nenhum trecho cadastrado" : "Selecione o trecho…"}
                  </option>
                  {trechos.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                {trechos.length === 0 && (
                  <p className="text-app-label text-lichen mt-1">
                    Peça ao Admin Cliente/Master para cadastrar um trecho em
                    Administração → Obras.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="nova-ficha-etapa" className={labelCls}>
                  Etapa *
                </label>
                <select
                  id="nova-ficha-etapa"
                  value={etapaObraId}
                  onChange={(e) => setEtapaObraId(e.target.value)}
                  data-testid="nova-ficha-select-etapa"
                  className={selectCls}
                  disabled={etapas.length === 0}
                >
                  <option value="">
                    {etapas.length === 0 ? "Nenhuma etapa cadastrada" : "Selecione a etapa…"}
                  </option>
                  {etapas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nome}
                    </option>
                  ))}
                </select>
                {etapas.length === 0 && (
                  <div role="alert" className="mt-1 text-app-label text-status-warn-text">
                    <p className="font-semibold">Obra sem etapa</p>
                    <p>
                      A ficha precisa de uma etapa da obra, e esta obra ainda não tem nenhuma.
                      {podeConfigurarEtapas
                        ? " Cadastre a etapa e volte para criar a ficha."
                        : " Peça ao administrador do cliente para cadastrar a etapa."}
                    </p>
                    {podeConfigurarEtapas && (
                      <Link href={`/admin/obras/${obraId}`} className="underline font-medium">
                        Cadastrar etapas da obra
                      </Link>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="nova-ficha-comentario" className={labelCls}>
                  Comentário sobre a etapa (opcional)
                </label>
                <textarea
                  id="nova-ficha-comentario"
                  value={comentarioEtapa}
                  onChange={(e) => setComentarioEtapa(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  data-testid="nova-ficha-comentario"
                  className="w-full px-3 py-2 rounded-sm border border-input bg-paper text-[16px] text-forest-ink focus:outline-hidden focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500"
                />
              </div>
            </>
          )}

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setStep(1)} className={btnVoltar}>
              Voltar
            </button>
            <button
              type="button"
              disabled={!obraId || !trechoId || !etapaObraId}
              onClick={() => setStep(3)}
              data-testid="nova-ficha-btn-avancar-classe"
              className={btnAvancar}
            >
              Avançar
            </button>
          </div>
        </section>
      )}

      {/* PASSO 3 — Classe */}
      {step === 3 && (
        <section className="space-y-4" data-testid="nova-ficha-passo-classe">
          <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Classe do serviço">
            {CLASSES.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={classe === c.value}
                onClick={() => aoEscolherClasse(c.value)}
                data-testid={`nova-ficha-classe-${c.value}`}
                className={clsx(
                  "min-h-[56px] px-4 rounded-sm border text-[16px] font-bold text-left transition-colors",
                  classe === c.value
                    ? "border-accent-500 bg-accent-500/10 text-forest-ink"
                    : "border-subtle text-forest-ink hover:bg-parchment"
                )}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setStep(2)} className={btnVoltar}>
              Voltar
            </button>
            <button
              type="button"
              disabled={!classe}
              onClick={() => setStep(4)}
              data-testid="nova-ficha-btn-avancar-ensaio"
              className={btnAvancar}
            >
              Avançar
            </button>
          </div>
        </section>
      )}

      {/* PASSO 4 — Ensaio */}
      {step === 4 && (
        <section className="space-y-4" data-testid="nova-ficha-passo-ensaio">
          <div>
            <label htmlFor="nova-ficha-fe" className={labelCls}>
              Tipo de ensaio (ficha) *
            </label>
            <select
              id="nova-ficha-fe"
              value={feCode}
              onChange={(e) => {
                setFeCode(e.target.value);
                if (!feLigaTraco(e.target.value)) setTracoId("");
              }}
              data-testid="nova-ficha-select-fe"
              className={selectCls}
            >
              <option value="">Selecione a ficha de ensaio…</option>
              {classe === "asfalto"
                ? SUBGRUPOS_ASFALTO.map((s) => {
                    const doSubgrupo = feCodesFiltrados.filter((f) => subgrupoDeAsfalto(f.familia, f.code) === s);
                    return doSubgrupo.length > 0 ? (
                      <optgroup key={s} label={SUBGRUPO_LABEL[s]}>
                        {doSubgrupo.map(opcaoFe)}
                      </optgroup>
                    ) : null;
                  })
                : feCodesFiltrados.map(opcaoFe)}
            </select>
          </div>

          {feLigaTraco(feCode) && tracos.length > 0 && (
            <div>
              <label htmlFor="nova-ficha-traco" className={labelCls}>
                Mistura (traço de projeto), opcional
              </label>
              <select
                id="nova-ficha-traco"
                value={tracoId}
                onChange={(e) => setTracoId(e.target.value)}
                data-testid="nova-ficha-select-traco"
                className={selectCls}
              >
                <option value="">Não informar agora</option>
                {tracos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.rotulo}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setStep(3)} className={btnVoltar}>
              Voltar
            </button>
            <button
              type="button"
              disabled={!feCode}
              onClick={() => setStep(5)}
              data-testid="nova-ficha-btn-revisar"
              className={btnAvancar}
            >
              Revisar
            </button>
          </div>
        </section>
      )}

      {/* PASSO 5 — Revisar */}
      {step === 5 && (
        <section className="space-y-4" data-testid="nova-ficha-passo-revisar">
          <dl className="rounded-lg border border-subtle bg-paper p-4 space-y-3 text-app-body">
            {equipamento && (
              <div>
                <dt className="text-app-label text-lichen">Equipamento</dt>
                <dd className="font-semibold text-forest-ink">
                  {equipamento.codigo} — {equipamento.descricao}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-app-label text-lichen">Obra</dt>
              <dd className="font-semibold text-forest-ink">
                {obras.find((o) => o.id === obraId)?.nome ?? obraId}
              </dd>
            </div>
            <div>
              <dt className="text-app-label text-lichen">Trecho</dt>
              <dd className="font-semibold text-forest-ink">{trechoLabel}</dd>
            </div>
            <div>
              <dt className="text-app-label text-lichen">Etapa</dt>
              <dd className="font-semibold text-forest-ink">{etapaLabel}</dd>
            </div>
            {comentarioEtapa && (
              <div>
                <dt className="text-app-label text-lichen">Comentário</dt>
                <dd className="text-forest-ink">{comentarioEtapa}</dd>
              </div>
            )}
            <div>
              <dt className="text-app-label text-lichen">Classe</dt>
              <dd className="font-semibold text-forest-ink">{classeOpcao?.label ?? classe}</dd>
            </div>
            <div>
              <dt className="text-app-label text-lichen">Ficha</dt>
              <dd className="font-semibold text-forest-ink">
                {feCode} — {feLabel}
              </dd>
            </div>
            {tracoId && (
              <div>
                <dt className="text-app-label text-lichen">Mistura</dt>
                <dd className="font-semibold text-forest-ink">{tracos.find((t) => t.id === tracoId)?.rotulo ?? tracoId}</dd>
              </div>
            )}
          </dl>
          <p className="text-app-label text-mist">
            A ficha abre em status <strong>rascunho</strong> — os dados do
            ensaio são preenchidos no formulário completo.
          </p>

          {erroAbrir && (
            <p role="alert" className="text-app-body text-status-block-text p-2 bg-status-block-bg rounded">
              {erroAbrir}
            </p>
          )}

          <div className="flex gap-2">
            <button type="button" onClick={() => setStep(4)} className={btnVoltar}>
              Voltar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void abrirFicha()}
              data-testid="nova-ficha-btn-abrir"
              className={btnAvancar}
            >
              {pending ? "Abrindo…" : "Abrir ficha"}
            </button>
          </div>
        </section>
      )}

      <div className="flex justify-center pt-1">
        <button
          type="button"
          onClick={aoCancelar}
          data-testid="nova-ficha-btn-cancelar"
          className={btnCancelar}
        >
          Cancelar
        </button>
      </div>

      <Modal
        open={confirmandoCancelar}
        onOpenChange={setConfirmandoCancelar}
        titulo="Cancelar a nova ficha?"
        maxW="lg"
      >
        <p className="text-app-body text-forest-ink">
          O que você preencheu será perdido.
        </p>
        <div className="flex gap-2 pt-4">
          <button
            type="button"
            onClick={() => setConfirmandoCancelar(false)}
            className={btnAvancar}
          >
            Continuar preenchendo
          </button>
          <button
            type="button"
            onClick={() => router.push("/fichas")}
            className={btnVoltar}
          >
            Cancelar ficha
          </button>
        </div>
      </Modal>
    </div>
  );
}
