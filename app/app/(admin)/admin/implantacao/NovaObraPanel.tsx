"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarObraComFaixaAction } from "@/lib/admin/obra/actions";
import { criarTipoObraClienteAction } from "@/lib/admin/obra/tipo_actions";
import { TIPOS_OBRA, FAMILIAS_OBRA } from "@/lib/domain/malha/tipos_obra";
import type { AdminActionState } from "@/lib/admin/_shared";
import type { TipoObraCliente } from "@/lib/malha/queries";
import { inputClsData } from "@/components/ui/inputCls";
import { NovoIcon } from "@/components/icons/acao";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

/**
 * Cadastro manual de obra com a 1ª faixa (T-169 f6, etapa Obras). O tipo é
 * XOR catálogo/cliente (§3.1); o tipo do cliente pode nascer aqui dentro,
 * pelo botão "+ novo tipo" — §3.3 pede que o usuário não saia do wizard.
 */
export function NovaObraPanel({
  projetoId,
  lotes,
  tiposCliente,
  rodovias,
}: {
  projetoId: string;
  lotes: { id: string; codigo: string }[];
  tiposCliente: TipoObraCliente[];
  rodovias: string[];
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [contrato, setContrato] = useState("");
  const [tipo, setTipo] = useState(""); // `catalogo:<chave>` ou `cliente:<uuid>`
  const [ano, setAno] = useState("");
  const [loteId, setLoteId] = useState("");
  const [rodovia, setRodovia] = useState("");
  const [kmInicial, setKmInicial] = useState("");
  const [kmFinal, setKmFinal] = useState("");
  const [sentido, setSentido] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);
  const tipoValor = (chave: string) => (chave === "" ? "" : `catalogo:${chave}`);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const [prefixo, ...resto] = tipo.split(":");
        const valor = resto.join(":");
        const r = await criarObraComFaixaAction({
          nome,
          codigo,
          projeto_id: projetoId,
          status: "ativo",
          lote_concessao_id: loteId,
          ...(contrato.trim() ? { contrato } : {}),
          tipo_catalogo: prefixo === "catalogo" ? valor : "",
          tipo_cliente_id: prefixo === "cliente" ? valor : "",
          ano_concessao: ano,
          faixa_rodovia: rodovia,
          faixa_km_inicial: kmInicial,
          faixa_km_final: kmFinal,
          faixa_sentido: sentido,
        });
        setState(r);
        if (r.ok) {
          setNome("");
          setCodigo("");
          setContrato("");
          setTipo("");
          setAno("");
          setLoteId("");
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
      title="Nova obra"
      subtitle="Obra prevista no PER (ou obrigação contínua, como restauração) com o trecho da malha que ela ocupa."
      ctaLabel="+ Nova obra"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="obra-wizard"
      testId="nova-obra-panel"
    >
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        <label className="block">
          <span className={labelCls}>Nome</span>
          <input
            className={inputClsData}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="ex.: Duplicação km 10+000 a 20+500"
          />
          {erro("nome") && <p className={errorCls}>{erro("nome")}</p>}
        </label>

        <label className="block">
          <span className={labelCls}>Contrato (opcional)</span>
          <input
            className={inputClsData}
            value={contrato}
            onChange={(e) => setContrato(e.target.value)}
            maxLength={120}
            placeholder="número ou referência do contrato da obra"
          />
          {erro("contrato") && <p className={errorCls}>{erro("contrato")}</p>}
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={labelCls}>Código (opcional)</span>
            <input className={inputClsData} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="OB-01" />
            {erro("codigo") && <p className={errorCls}>{erro("codigo")}</p>}
          </label>
          <label className="block">
            <span className={labelCls}>Ano de concessão (opcional)</span>
            <input
              className={inputClsData}
              value={ano}
              onChange={(e) => setAno(e.target.value)}
              placeholder="1–50"
              inputMode="numeric"
            />
            {erro("ano_concessao") && <p className={errorCls}>{erro("ano_concessao")}</p>}
          </label>
        </div>

        <div className="flex items-end gap-2">
          <label className="block grow">
            <span className={labelCls}>Tipo de obra</span>
            <select className={inputClsData} value={tipo} onChange={(e) => setTipo(e.target.value)} data-testid="nova-obra-tipo">
              <option value="">Selecione…</option>
              {/* optgroup NÃO aninha (HTML inválido é descartado pelo browser) — uma grupo por família. */}
              {FAMILIAS_OBRA.map((fam) => (
                <optgroup key={fam.chave} label={fam.rotulo}>
                  {TIPOS_OBRA.filter((t) => t.familia === fam.chave).map((t) => (
                    <option key={t.chave} value={tipoValor(t.chave)}>
                      {t.rotulo}
                    </option>
                  ))}
                </optgroup>
              ))}
              {tiposCliente.length > 0 && (
                <optgroup label="Do cliente">
                  {tiposCliente.map((t) => (
                    <option key={t.id} value={`cliente:${t.id}`}>
                      {t.nome}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {erro("tipo_catalogo") && <p className={errorCls}>{erro("tipo_catalogo")}</p>}
          </label>
          <NovoTipoPanel />
        </div>

        <label className="block">
          <span className={labelCls}>Lote (opcional)</span>
          <select className={inputClsData} value={loteId} onChange={(e) => setLoteId(e.target.value)}>
            <option value="">Sem lote</option>
            {lotes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.codigo}
              </option>
            ))}
          </select>
          {erro("lote_concessao_id") && <p className={errorCls}>{erro("lote_concessao_id")}</p>}
        </label>

        <fieldset className="rounded-card border border-data p-3">
          <legend className="px-1 text-app-label font-medium text-lichen">1ª faixa da obra</legend>
          <label className="block">
            <span className={labelCls}>Rodovia</span>
            <select className={inputClsData} value={rodovia} onChange={(e) => setRodovia(e.target.value)}>
              <option value="">Selecione…</option>
              {rodovias.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            {erro("faixa_rodovia") && <p className={errorCls}>{erro("faixa_rodovia")}</p>}
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>Km inicial</span>
              <input
                className={inputClsData}
                value={kmInicial}
                onChange={(e) => setKmInicial(e.target.value)}
                placeholder="0+000"
                inputMode="decimal"
              />
              {erro("faixa_km_inicial") && <p className={errorCls}>{erro("faixa_km_inicial")}</p>}
            </label>
            <label className="block">
              <span className={labelCls}>Km final</span>
              <input
                className={inputClsData}
                value={kmFinal}
                onChange={(e) => setKmFinal(e.target.value)}
                placeholder="20+500 (ponto: igual)"
                inputMode="decimal"
              />
              {erro("faixa_km_final") && <p className={errorCls}>{erro("faixa_km_final")}</p>}
            </label>
          </div>
          <label className="mt-3 block">
            <span className={labelCls}>Sentido (opcional)</span>
            <input
              className={inputClsData}
              value={sentido}
              onChange={(e) => setSentido(e.target.value)}
              placeholder="ex.: Norte–Sul"
            />
            {erro("faixa_sentido") && <p className={errorCls}>{erro("faixa_sentido")}</p>}
          </label>
        </fieldset>

        {state && !state.ok && !state.fieldErrors && <p className={errorCls} role="alert">{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <NovoIcon width={20} height={20} />
          {pending ? "Criando…" : "Criar obra"}
        </button>
      </form>
    </FormPanel>
  );
}

/** Cadastro de tipo do cliente sem sair do wizard (§3.3). */
export function NovoTipoPanel() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState("");
  const [familia, setFamilia] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const r = await criarTipoObraClienteAction({ codigo, nome, familia });
        setState(r);
        if (r.ok) {
          setCodigo("");
          setNome("");
          setFamilia("");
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
      title="Novo tipo de obra do cliente"
      subtitle="Somado ao catálogo fixo do PER. Código lowercase_snake, único no seu cliente."
      ctaLabel="+ novo tipo"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="tipo-obra-cliente"
      testId="novo-tipo-obra-panel"
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block">
          <span className={labelCls}>Código</span>
          <input
            className={`${inputClsData} font-mono`}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="ex.: viaduto_urbano"
          />
          {erro("codigo") && <p className={errorCls}>{erro("codigo")}</p>}
        </label>
        <label className="block">
          <span className={labelCls}>Nome</span>
          <input className={inputClsData} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Viaduto urbano" />
          {erro("nome") && <p className={errorCls}>{erro("nome")}</p>}
        </label>
        <label className="block">
          <span className={labelCls}>Família</span>
          <select className={inputClsData} value={familia} onChange={(e) => setFamilia(e.target.value)}>
            <option value="">Selecione…</option>
            {FAMILIAS_OBRA.map((f) => (
              <option key={f.chave} value={f.chave}>
                {f.rotulo}
              </option>
            ))}
          </select>
          {erro("familia") && <p className={errorCls}>{erro("familia")}</p>}
        </label>
        {state && !state.ok && !state.fieldErrors && <p className={errorCls} role="alert">{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <NovoIcon width={20} height={20} />
          {pending ? "Criando…" : "Criar tipo"}
        </button>
      </form>
    </FormPanel>
  );
}
