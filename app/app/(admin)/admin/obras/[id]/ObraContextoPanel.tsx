"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import {
  criarEtapaObraAction,
  criarSegmentoAction,
  criarTrechoCadastroAction,
} from "@/lib/admin/obra/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import type { EtapaObraRow } from "@/lib/admin/schema";
import {
  TRECHO_FAIXA_LABEL,
  TRECHO_FAIXAS,
  TRECHO_PISTA_LABEL,
  TRECHO_PISTAS,
  TRECHO_SENTIDO_LABEL,
  TRECHO_SENTIDOS,
  TRECHO_TIPO_LABEL,
  TRECHO_TIPOS,
  type TrechoCadastroRow,
} from "@/lib/trecho/schema";
import type { TrechoTipo } from "@/lib/trecho/status";
import {
  SEGMENTO_TIPO_PISTA_LABEL,
  SEGMENTO_TIPOS_PISTA,
  type SegmentoRow,
  type SegmentoTipoPista,
} from "@/lib/segmento/schema";
import { inputClsData } from "@/components/ui/inputCls";
import { NovoIcon } from "@/components/icons/acao";

export interface ObraContextoPanelProps {
  obraId: string;
  trechos: TrechoCadastroRow[];
  etapas: EtapaObraRow[];
  segmentos: SegmentoRow[];
}

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

/**
 * Contexto da obra p/ o funil Control (2026-08-24): trechos (linear|pontual)
 * e catálogo de etapas — cadastro restrito a Admin Cliente/Master, mesma
 * tela de detalhe da obra. Passo 1 do funil de ensaio consome as duas listas.
 */
export function ObraContextoPanel({ obraId, trechos, etapas, segmentos }: ObraContextoPanelProps) {
  return (
    <div className="mt-8 space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <TrechosSection obraId={obraId} trechos={trechos} />
        <EtapasSection obraId={obraId} etapas={etapas} />
      </div>
      <SegmentosSection obraId={obraId} trechos={trechos} segmentos={segmentos} />
    </div>
  );
}

// ----------------------------------------------------------------------------
// Trechos
// ----------------------------------------------------------------------------

function TrechosSection({ obraId, trechos }: { obraId: string; trechos: TrechoCadastroRow[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState<TrechoTipo>("linear");
  const [rodovia, setRodovia] = useState("");
  const [kmInicial, setKmInicial] = useState("");
  const [kmFinal, setKmFinal] = useState("");
  const [sentido, setSentido] = useState(TRECHO_SENTIDOS[0]);
  const [pista, setPista] = useState(TRECHO_PISTAS[0]);
  const [faixa, setFaixa] = useState(TRECHO_FAIXAS[0]);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) => (state && !state.ok ? state.fieldErrors?.[field] : undefined);
  const linear = tipo === "linear";

  function resetForm() {
    setRodovia("");
    setKmInicial("");
    setKmFinal("");
    setLatitude("");
    setLongitude("");
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarTrechoCadastroAction(obraId, {
          tipo,
          rodovia,
          km_inicial: Number(kmInicial),
          km_final: linear && kmFinal !== "" ? Number(kmFinal) : undefined,
          sentido: linear ? sentido : undefined,
          pista: linear ? pista : undefined,
          faixa: linear ? faixa : undefined,
          latitude: Number(latitude),
          longitude: Number(longitude),
        });
        setState(result);
        if (result.ok) {
          resetForm();
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice space-y-4">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="pill-category">Contexto</span>
          <span className="font-display text-app-card text-forest-ink">Segmentos</span>
        </div>
        <FormPanel
          title="Novo segmento"
          ctaLabel="+ Novo segmento"
          open={aberto}
          onOpenChange={setAberto}
        >
          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block">
              <span className={labelCls}>Tipo</span>
              <select
                value={tipo}
                onChange={(e) => setTipo(e.target.value as TrechoTipo)}
                className={inputClsData}
              >
                {TRECHO_TIPOS.map((t) => (
                  <option key={t} value={t}>
                    {TRECHO_TIPO_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className={labelCls}>Rodovia</span>
              <input value={rodovia} onChange={(e) => setRodovia(e.target.value)} required className={inputClsData} />
              {fieldError("rodovia") && <p className={errorCls}>{fieldError("rodovia")}</p>}
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={labelCls}>{linear ? "KM inicial" : "KM de referência"}</span>
                <input
                  type="number"
                  step="0.001"
                  value={kmInicial}
                  onChange={(e) => setKmInicial(e.target.value)}
                  required
                  className={inputClsData}
                />
                {fieldError("km_inicial") && <p className={errorCls}>{fieldError("km_inicial")}</p>}
              </label>
              {linear && (
                <label className="block">
                  <span className={labelCls}>KM final</span>
                  <input
                    type="number"
                    step="0.001"
                    value={kmFinal}
                    onChange={(e) => setKmFinal(e.target.value)}
                    required
                    className={inputClsData}
                  />
                  {fieldError("km_final") && <p className={errorCls}>{fieldError("km_final")}</p>}
                </label>
              )}
            </div>

            {linear && (
              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className={labelCls}>Sentido</span>
                  <select value={sentido} onChange={(e) => setSentido(e.target.value as typeof sentido)} className={inputClsData}>
                    {TRECHO_SENTIDOS.map((s) => (
                      <option key={s} value={s}>
                        {TRECHO_SENTIDO_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelCls}>Pista</span>
                  <select value={pista} onChange={(e) => setPista(e.target.value as typeof pista)} className={inputClsData}>
                    {TRECHO_PISTAS.map((p) => (
                      <option key={p} value={p}>
                        {TRECHO_PISTA_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelCls}>Faixa</span>
                  <select value={faixa} onChange={(e) => setFaixa(e.target.value as typeof faixa)} className={inputClsData}>
                    {TRECHO_FAIXAS.map((f) => (
                      <option key={f} value={f}>
                        {TRECHO_FAIXA_LABEL[f]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={labelCls}>Latitude</span>
                <input
                  type="number"
                  step="0.000001"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  required
                  className={inputClsData}
                />
                {fieldError("latitude") && <p className={errorCls}>{fieldError("latitude")}</p>}
              </label>
              <label className="block">
                <span className={labelCls}>Longitude</span>
                <input
                  type="number"
                  step="0.000001"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  required
                  className={inputClsData}
                />
                {fieldError("longitude") && <p className={errorCls}>{fieldError("longitude")}</p>}
              </label>
            </div>

            {state && !state.ok && <p className={errorCls}>{state.error}</p>}

            <div className="flex items-center gap-3">
              <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
                <NovoIcon width={20} height={20} />
                {pending ? "Cadastrando…" : "Cadastrar segmento"}
              </button>
              <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
                Cancelar
              </button>
            </div>
          </form>
        </FormPanel>
      </div>

      <ul className="space-y-2">
        {trechos.length === 0 && <li className="text-app-body text-lichen">Nenhum segmento cadastrado.</li>}
        {trechos.map((t) => (
          <li key={t.id} className="text-app-body text-forest-ink border-t border-data pt-2 first:border-t-0 first:pt-0">
            <span className="font-mono text-app-cell">{t.rodovia}</span>{" "}
            {t.tipo === "linear" ? (
              <>
                km {t.km_inicial}–{t.km_final} · {t.sentido} · {t.pista} · {t.faixa}
              </>
            ) : (
              <>km {t.km_inicial} · pontual</>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Etapas
// ----------------------------------------------------------------------------

function EtapasSection({ obraId, etapas }: { obraId: string; etapas: EtapaObraRow[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [ordem, setOrdem] = useState(String(etapas.length + 1));
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) => (state && !state.ok ? state.fieldErrors?.[field] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarEtapaObraAction(obraId, { nome, ordem: Number(ordem) });
        setState(result);
        if (result.ok) {
          setNome("");
          setOrdem(String(etapas.length + 1));
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice space-y-4">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="pill-category">Contexto</span>
          <span className="font-display text-app-card text-forest-ink">Etapas</span>
        </div>
        <FormPanel
          title="Nova etapa"
          ctaLabel="+ Nova etapa"
          open={aberto}
          onOpenChange={setAberto}
        >
          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block">
              <span className={labelCls}>Nome</span>
              <input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="ex.: Terraplenagem, Base, Capa asfáltica"
                required
                className={inputClsData}
              />
              {fieldError("nome") && <p className={errorCls}>{fieldError("nome")}</p>}
            </label>

            <label className="block">
              <span className={labelCls}>Ordem</span>
              <input
                type="number"
                value={ordem}
                onChange={(e) => setOrdem(e.target.value)}
                className={inputClsData}
              />
            </label>

            {state && !state.ok && <p className={errorCls}>{state.error}</p>}

            <div className="flex items-center gap-3">
              <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
                <NovoIcon width={20} height={20} />
                {pending ? "Cadastrando…" : "Cadastrar etapa"}
              </button>
              <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
                Cancelar
              </button>
            </div>
          </form>
        </FormPanel>
      </div>

      <ol className="space-y-2">
        {etapas.length === 0 && <li className="text-app-body text-lichen">Nenhuma etapa cadastrada.</li>}
        {etapas.map((e) => (
          <li key={e.id} className="text-app-body text-forest-ink border-t border-data pt-2 first:border-t-0 first:pt-0">
            {e.ordem}. {e.nome}
          </li>
        ))}
      </ol>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Segmentos (Fase 7, 2026-08-25)
// ----------------------------------------------------------------------------

const checkboxLabelCls = "flex items-center gap-2 text-app-body text-forest-ink";

function SegmentosSection({
  obraId,
  trechos,
  segmentos,
}: {
  obraId: string;
  trechos: TrechoCadastroRow[];
  segmentos: SegmentoRow[];
}) {
  const router = useRouter();
  const trechosLineares = trechos.filter((t) => t.tipo === "linear");
  const [aberto, setAberto] = useState(false);
  const [trechoId, setTrechoId] = useState(trechosLineares[0]?.id ?? "");
  const [ordem, setOrdem] = useState("1");
  const [kmRefInicial, setKmRefInicial] = useState("");
  const [kmRefFinal, setKmRefFinal] = useState("");
  const [tipoPista, setTipoPista] = useState<SegmentoTipoPista>(SEGMENTO_TIPOS_PISTA[0]);
  const [previsaoDuplicacao, setPrevisaoDuplicacao] = useState(false);
  const [marginalSulExiste, setMarginalSulExiste] = useState(false);
  const [marginalNorteExiste, setMarginalNorteExiste] = useState(false);
  const [previsaoMarginalSul, setPrevisaoMarginalSul] = useState(false);
  const [previsaoMarginalNorte, setPrevisaoMarginalNorte] = useState(false);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) => (state && !state.ok ? state.fieldErrors?.[field] : undefined);
  const trechoById = new Map(trechos.map((t) => [t.id, t]));

  function resetForm() {
    setOrdem("1");
    setKmRefInicial("");
    setKmRefFinal("");
    setPrevisaoDuplicacao(false);
    setMarginalSulExiste(false);
    setMarginalNorteExiste(false);
    setPrevisaoMarginalSul(false);
    setPrevisaoMarginalNorte(false);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarSegmentoAction(obraId, {
          trecho_id: trechoId,
          ordem: Number(ordem),
          km_ref_inicial: kmRefInicial,
          km_ref_final: kmRefFinal,
          tipo_pista: tipoPista,
          previsao_duplicacao: previsaoDuplicacao,
          marginal_sul_existe: marginalSulExiste,
          marginal_norte_existe: marginalNorteExiste,
          previsao_marginal_sul: previsaoMarginalSul,
          previsao_marginal_norte: previsaoMarginalNorte,
        });
        setState(result);
        if (result.ok) {
          resetForm();
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="pill-category">Contexto</span>
          {/* T-166: a hierarquia exibida é Lote › Obra › Segmento ›
              Subsegmento. No banco continuam `trecho` e `segmento` — só o
              rótulo mudou, não a estrutura. */}
          <span className="font-display text-app-card text-forest-ink">Subsegmentos</span>
        </div>
        {trechosLineares.length > 0 && (
          <FormPanel
            title="Novo subsegmento"
            ctaLabel="+ Novo subsegmento"
            open={aberto}
            onOpenChange={setAberto}
          >
            <form onSubmit={onSubmit} className="space-y-3">
              <label className="block">
                <span className={labelCls}>Segmento</span>
                <select value={trechoId} onChange={(e) => setTrechoId(e.target.value)} className={inputClsData}>
                  {trechosLineares.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.rodovia} · km {t.km_inicial}–{t.km_final}
                    </option>
                  ))}
                </select>
                {fieldError("trecho_id") && <p className={errorCls}>{fieldError("trecho_id")}</p>}
              </label>
  
              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className={labelCls}>Ordem</span>
                  <input
                    type="number"
                    min={1}
                    value={ordem}
                    onChange={(e) => setOrdem(e.target.value)}
                    required
                    className={inputClsData}
                  />
                  {fieldError("ordem") && <p className={errorCls}>{fieldError("ordem")}</p>}
                </label>
                <label className="block">
                  <span className={labelCls}>KM inicial</span>
                  <input
                    value={kmRefInicial}
                    onChange={(e) => setKmRefInicial(e.target.value)}
                    placeholder="ex.: 408+500"
                    required
                    className={inputClsData}
                  />
                  {fieldError("km_ref_inicial") && <p className={errorCls}>{fieldError("km_ref_inicial")}</p>}
                </label>
                <label className="block">
                  <span className={labelCls}>KM final</span>
                  <input
                    value={kmRefFinal}
                    onChange={(e) => setKmRefFinal(e.target.value)}
                    placeholder="ex.: 409+000"
                    required
                    className={inputClsData}
                  />
                  {fieldError("km_ref_final") && <p className={errorCls}>{fieldError("km_ref_final")}</p>}
                </label>
              </div>
  
              <label className="block">
                <span className={labelCls}>Tipo de pista</span>
                <select
                  value={tipoPista}
                  onChange={(e) => setTipoPista(e.target.value as SegmentoTipoPista)}
                  className={inputClsData}
                >
                  {SEGMENTO_TIPOS_PISTA.map((tp) => (
                    <option key={tp} value={tp}>
                      {SEGMENTO_TIPO_PISTA_LABEL[tp]}
                    </option>
                  ))}
                </select>
              </label>
  
              <div className="grid grid-cols-2 gap-2">
                <label className={checkboxLabelCls}>
                  <input type="checkbox" checked={previsaoDuplicacao} onChange={(e) => setPrevisaoDuplicacao(e.target.checked)} />
                  Previsão de duplicação
                </label>
                <label className={checkboxLabelCls}>
                  <input type="checkbox" checked={marginalSulExiste} onChange={(e) => setMarginalSulExiste(e.target.checked)} />
                  Marginal sul existe
                </label>
                <label className={checkboxLabelCls}>
                  <input type="checkbox" checked={marginalNorteExiste} onChange={(e) => setMarginalNorteExiste(e.target.checked)} />
                  Marginal norte existe
                </label>
                <label className={checkboxLabelCls}>
                  <input type="checkbox" checked={previsaoMarginalSul} onChange={(e) => setPrevisaoMarginalSul(e.target.checked)} />
                  Previsão marginal sul
                </label>
                <label className={checkboxLabelCls}>
                  <input type="checkbox" checked={previsaoMarginalNorte} onChange={(e) => setPrevisaoMarginalNorte(e.target.checked)} />
                  Previsão marginal norte
                </label>
              </div>
  
              {state && !state.ok && <p className={errorCls}>{state.error}</p>}
  
              <div className="flex items-center gap-3">
                <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
                  <NovoIcon width={20} height={20} />
                  {pending ? "Cadastrando…" : "Cadastrar subsegmento"}
                </button>
                <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
                  Cancelar
                </button>
              </div>
            </form>
          </FormPanel>
        )}
      </div>

      {trechosLineares.length === 0 && (
        <p className="text-app-body text-lichen">Cadastre um segmento linear antes de adicionar subsegmentos.</p>
      )}

      <ul className="space-y-2">
        {segmentos.length === 0 && <li className="text-app-body text-lichen">Nenhum subsegmento cadastrado.</li>}
        {segmentos.map((s) => (
          <li key={s.id} className="text-app-body text-forest-ink border-t border-data pt-2 first:border-t-0 first:pt-0">
            <span className="font-mono text-app-cell">{trechoById.get(s.trecho_id)?.rodovia ?? "—"}</span>{" "}
            #{s.ordem} · km {s.km_ref_inicial}–{s.km_ref_final} · {SEGMENTO_TIPO_PISTA_LABEL[s.tipo_pista]}
            {s.previsao_duplicacao && " · duplicação prevista"}
            {(s.marginal_sul_existe || s.marginal_norte_existe) && (
              <>
                {" "}
                · marginal {[s.marginal_sul_existe && "sul", s.marginal_norte_existe && "norte"].filter(Boolean).join("/")}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
