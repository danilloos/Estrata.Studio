"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { restaurarNomeAutomaticoAction, salvarObraAction } from "@/lib/admin/obra/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { OBRA_STATUS, OBRA_STATUS_LABEL, type LoteOpcao, type ObraRow, type ObraStatus } from "@/lib/admin/schema";
import { LoteSelect } from "../LoteSelect";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";
import {
  DICA_LADO_PISTA_NOVA,
  LADOS_PISTA_NOVA,
  LADO_NAO_INFORMADO,
  LADO_PISTA_NOVA_LABEL,
  textoLocalizacao,
  type LocalizacaoLinha,
} from "@/lib/admin/trecho/schema";
import { TIPO_ACESSOS } from "@/lib/domain/malha/tipos_obra";
import { SalvarIcon } from "@/components/icons/acao";

export interface ObraFormPanelProps {
  obra: ObraRow;
  projetos: { id: string; nome: string }[];
  /** T-166 — lotes do tenant; o seletor filtra pela concessão escolhida. */
  lotes: LoteOpcao[];
  /** T-282 — localização do acesso (só lida para obra do tipo acessos); a confirmação mora em Trechos homogêneos. */
  localizacao?: LocalizacaoLinha | null;
}

/** Edição de obra — Task usuário 2026-08-22 #2/#5, não existia CRUD antes. */
export function ObraFormPanel({ obra, projetos, lotes, localizacao }: ObraFormPanelProps) {
  const router = useRouter();
  // T-210: o campo edita a parte digitada; o prefixo Zona · TH vem da malha.
  const [nome, setNome] = useState(obra.nome_base ?? obra.nome);
  const [codigo, setCodigo] = useState(obra.codigo ?? "");
  const [contrato, setContrato] = useState(obra.contrato ?? "");
  const [tipoDetalhe, setTipoDetalhe] = useState(obra.tipo_detalhe ?? "");
  const [projetoId, setProjetoId] = useState(obra.projeto_id);
  const [status, setStatus] = useState<ObraStatus>(obra.status);
  const [loteId, setLoteId] = useState(obra.lote_concessao_id ?? "");
  const [latitude, setLatitude] = useState(obra.latitude?.toString() ?? "");
  const [longitude, setLongitude] = useState(obra.longitude?.toString() ?? "");
  // T-281: o lado da pista nova só existe para duplicação.
  const ehDuplicacao = obra.tipo_catalogo === "duplicacao";
  const [lado, setLado] = useState<string>(obra.lado_pista_nova ?? "");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);
  const [restaurando, setRestaurando] = useState(false);
  const [erroRestaurar, setErroRestaurar] = useState<string | null>(null);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarObraAction(obra.id, {
          nome,
          codigo,
          contrato,
          tipo_detalhe: tipoDetalhe,
          projeto_id: projetoId,
          status,
          latitude: latitude === "" ? null : Number(latitude),
          longitude: longitude === "" ? null : Number(longitude),
          lote_concessao_id: loteId,
          ...(ehDuplicacao ? { lado_pista_nova: lado } : {}),
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  function voltarAoNomeAutomatico() {
    setRestaurando(true);
    setErroRestaurar(null);
    void (async () => {
      try {
        const result = await restaurarNomeAutomaticoAction(obra.id);
        if (result.ok) router.refresh();
        else setErroRestaurar(result.error ?? "Não foi possível restaurar o nome.");
      } finally {
        setRestaurando(false);
      }
    })();
  }

  return (
    <form onSubmit={onSubmit} className="rounded-card bg-paper p-5 elev-lattice space-y-4 max-w-lg">
      <div className="flex items-center gap-2.5">
        <span className="font-display text-app-card text-forest-ink">Dados da obra</span>
      </div>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Nome</span>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
        {obra.nome_automatico && (
          <p className="text-app-label text-mist mt-1">
            Nome gerado automaticamente pela malha (zona, TH e obra principal do TH). Editar o nome desliga a atualização automática.
          </p>
        )}
        {!obra.nome_automatico && obra.nome_base && obra.nome_base !== obra.nome && (
          <p className="text-app-label text-mist mt-1">
            Exibido como <span className="text-forest-ink">{obra.nome}</span> — o prefixo de zona e TH vem da malha.
          </p>
        )}
      </label>
      {!obra.nome_automatico && obra.tem_faixa && (
        <div>
          <button type="button" className="btn btn-sm" disabled={restaurando} onClick={voltarAoNomeAutomatico}>
            {restaurando ? "Restaurando…" : "Voltar ao nome automático"}
          </button>
          {erroRestaurar && <p className="text-app-label text-status-block-text mt-1" role="alert">{erroRestaurar}</p>}
        </div>
      )}

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Código</span>
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
        />
        {fieldError("codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Contrato (opcional)</span>
        <input
          value={contrato}
          onChange={(e) => setContrato(e.target.value)}
          maxLength={120}
          placeholder="número ou referência do contrato da obra"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        <p className="text-app-label text-mist mt-1">A ficha de ensaio aberta pelo assistente já nasce com este contrato.</p>
        {fieldError("contrato") && <p className="text-app-label text-status-block-text mt-1">{fieldError("contrato")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Tipo detalhado (opcional)</span>
        <input
          value={tipoDetalhe}
          onChange={(e) => setTipoDetalhe(e.target.value)}
          maxLength={120}
          placeholder="ex.: Trevo completo"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        <p className="text-app-label text-mist mt-1">Entra no nome automático no lugar do tipo da obra.</p>
        {fieldError("tipo_detalhe") && <p className="text-app-label text-status-block-text mt-1">{fieldError("tipo_detalhe")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Concessão</span>
        <select
          value={projetoId}
          onChange={(e) => {
            setProjetoId(e.target.value);
            // Lote é da concessão: trocou a concessão, o lote antigo não vale mais.
            setLoteId("");
          }}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          {projetos.map((p) => (
            <option key={p.id} value={p.id}>{p.nome}</option>
          ))}
        </select>
        {fieldError("projeto_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("projeto_id")}</p>}
      </label>

      <LoteSelect
        lotes={lotes}
        projetoId={projetoId}
        value={loteId}
        onChange={setLoteId}
        error={fieldError("lote_concessao_id")}
        className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
      />

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Status</span>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ObraStatus)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          {OBRA_STATUS.map((s) => (
            <option key={s} value={s}>{OBRA_STATUS_LABEL[s]}</option>
          ))}
        </select>
      </label>

      {obra.tipo_catalogo === TIPO_ACESSOS && (
        <div className="text-app-body" data-testid="localizacao-acesso">
          <span className="text-app-label font-medium text-lichen">Localização do acesso:</span>{" "}
          <span className="text-forest-ink">{textoLocalizacao(localizacao ?? null)}</span>
          {localizacao?.estado !== "confirmada" && (
            <div className="mt-1">
              <Link href={`/admin/trechos?concessao=${obra.projeto_id}`} className="text-app-label underline text-forest-ink">
                Confirmar em Trechos homogêneos
              </Link>
            </div>
          )}
        </div>
      )}

      {ehDuplicacao && (
        <div>
          <label htmlFor="obra-lado-pista-nova" className="text-app-label font-medium text-lichen">
            Lado da pista nova
          </label>
          <select
            id="obra-lado-pista-nova"
            value={lado}
            onChange={(e) => setLado(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          >
            <option value="">{LADO_NAO_INFORMADO}</option>
            {LADOS_PISTA_NOVA.map((l) => (
              <option key={l} value={l}>{LADO_PISTA_NOVA_LABEL[l]}</option>
            ))}
          </select>
          <p className="text-app-label text-mist mt-1">{DICA_LADO_PISTA_NOVA}</p>
          {fieldError("lado_pista_nova") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("lado_pista_nova")}</p>
          )}
        </div>
      )}

      <MapsLinkInput
        onResolved={(lat, lng) => {
          setLatitude(String(lat));
          setLongitude(String(lng));
        }}
      />

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Latitude</span>
          <input
            type="number"
            step="0.000001"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
            placeholder="Opcional — mapa de gestão"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
          {fieldError("latitude") && <p className="text-app-label text-status-block-text mt-1">{fieldError("latitude")}</p>}
        </label>
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Longitude</span>
          <input
            type="number"
            step="0.000001"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
            placeholder="Opcional — mapa de gestão"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>
      </div>

      {state && !state.ok && <p className="text-app-label text-status-block-text">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar"}
        </button>
        {state?.ok && <span className="text-app-label text-status-ok-text">Salvo.</span>}
      </div>
    </form>
  );
}
