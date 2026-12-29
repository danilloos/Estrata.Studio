"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NovoIcon } from "@/components/icons/acao";
import { feLigaTraco } from "@/lib/ficha/status";
import type { TracoOpcao } from "@/lib/ficha/traco";
import { abrirFichaLaboratorioAction } from "./actions";

/**
 * Nova ficha do laboratório (0227): escolhe a obra pelo NOME, o tipo de ensaio e, se quiser, o equipamento usado.
 * Sem trecho nem etapa (o laboratório não lê o cadastro da obra): a ficha abre em rascunho e o resto se preenche
 * na grade. As listas chegam prontas do servidor, vindas das visões mínimas dele.
 */
export interface NovaFichaLaboratorioProps {
  obras: readonly { id: string; nome: string }[];
  feCodes: readonly { code: string; label: string }[];
  equipamentos: readonly { id: string; codigo: string; descricao: string }[];
  /** Ensaios habilitados de cada obra (id da obra → códigos). A lista de ensaios segue a obra escolhida. */
  feHabilitadasPorObra: Readonly<Record<string, readonly string[]>>;
  /** Misturas de cada obra (nome, faixa e teor de projeto), para o ensaio de mistura asfáltica. */
  tracosPorObra: Readonly<Record<string, readonly TracoOpcao[]>>;
}

const CAMPO = "w-full border border-subtle rounded-md px-3 py-2.5 min-h-11 bg-paper text-forest-ink text-app-body";

export function NovaFichaLaboratorio({ obras, feCodes, equipamentos, feHabilitadasPorObra, tracosPorObra }: NovaFichaLaboratorioProps) {
  const router = useRouter();
  const [obraId, setObraId] = useState(obras.length === 1 ? obras[0].id : "");
  const [feCode, setFeCode] = useState("");
  const habilitadas = feHabilitadasPorObra[obraId] ?? [];
  const feCodesDaObra = feCodes.filter((f) => habilitadas.includes(f.code));

  const [tracoId, setTracoId] = useState("");
  const tracos = feLigaTraco(feCode) ? (tracosPorObra[obraId] ?? []) : [];

  function trocarObra(novaObraId: string) {
    setObraId(novaObraId);
    setTracoId("");
    // O ensaio escolhido que a nova obra não habilita sai da escolha.
    if (!(feHabilitadasPorObra[novaObraId] ?? []).includes(feCode)) setFeCode("");
  }
  const [equipamentoId, setEquipamentoId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();

  function abrir() {
    setErro(null);
    startTransition(async () => {
      const r = await abrirFichaLaboratorioAction({ obraId, feCode, equipamentoId: equipamentoId || undefined, tracoId: tracos.length > 0 ? tracoId || undefined : undefined });
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      router.push(`/fichas/${r.fichaId}`);
    });
  }

  return (
    <form
      className="space-y-4"
      data-testid="nova-ficha-laboratorio"
      onSubmit={(e) => {
        e.preventDefault();
        abrir();
      }}
    >
      <label className="block space-y-1">
        <span className="text-app-label font-semibold text-forest-ink">Obra</span>
        <select value={obraId} onChange={(e) => trocarObra(e.target.value)} className={CAMPO} required data-testid="nova-ficha-obra">
          <option value="">Escolha a obra</option>
          {obras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nome}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-app-label font-semibold text-forest-ink">Tipo de ensaio</span>
        <select value={feCode} onChange={(e) => setFeCode(e.target.value)} className={CAMPO} required data-testid="nova-ficha-fe">
          <option value="">Escolha o ensaio</option>
          {feCodesDaObra.map((f) => (
            <option key={f.code} value={f.code}>
              {f.code} · {f.label}
            </option>
          ))}
        </select>
      </label>

      {tracos.length > 0 && (
        <label className="block space-y-1">
          <span className="text-app-label font-semibold text-forest-ink">Mistura (traço de projeto), opcional</span>
          <select value={tracoId} onChange={(e) => setTracoId(e.target.value)} className={CAMPO} data-testid="nova-ficha-traco">
            <option value="">Não informar agora</option>
            {tracos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.rotulo}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block space-y-1">
        <span className="text-app-label font-semibold text-forest-ink">Equipamento usado (opcional)</span>
        <select value={equipamentoId} onChange={(e) => setEquipamentoId(e.target.value)} className={CAMPO} data-testid="nova-ficha-equipamento">
          <option value="">Nenhum por enquanto</option>
          {equipamentos.map((e) => (
            <option key={e.id} value={e.id}>
              {e.codigo} · {e.descricao}
            </option>
          ))}
        </select>
      </label>

      {erro && (
        <p role="alert" className="text-app-body text-status-block-text" data-testid="nova-ficha-erro">
          {erro}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pendente || !obraId || !feCode}
          className="btn btn-fill inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
          data-testid="nova-ficha-abrir"
        >
          <NovoIcon width={20} height={20} />
          {pendente ? "Abrindo…" : "Abrir ficha"}
        </button>
        <button type="button" onClick={() => router.push("/fichas")} className="btn whitespace-nowrap">
          Cancelar
        </button>
      </div>
    </form>
  );
}
