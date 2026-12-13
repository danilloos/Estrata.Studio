"use client";

import type { LoteOpcao } from "@/lib/admin/schema";

export interface LoteSelectProps {
  /** Todos os lotes do tenant; o componente mostra só os da concessão. */
  lotes: LoteOpcao[];
  projetoId: string;
  value: string;
  onChange: (loteId: string) => void;
  error?: string;
  className?: string;
}

/**
 * Seletor de Lote da obra (T-166), compartilhado pelo cadastro e pela edição.
 *
 * Mostra SÓ os lotes da concessão selecionada — lote de outra concessão nem
 * aparece como opção. Quem troca a concessão no formulário é responsável por
 * zerar o lote (o pai faz isso no onChange da concessão); a action recusa
 * lote de concessão diferente e a FK composta da mig 0081 garante no banco.
 *
 * "Sem lote" é uma opção legítima: o vínculo é opcional, e as obras
 * anteriores ao T-166 não pertencem a lote nenhum.
 */
export function LoteSelect({ lotes, projetoId, value, onChange, error, className }: LoteSelectProps) {
  const daConcessao = lotes.filter((l) => l.projeto_id === projetoId);

  return (
    <label className="block">
      <span className="text-app-label font-medium text-lichen">Lote</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className}
        data-testid="obra-lote-select"
      >
        <option value="">Sem lote</option>
        {daConcessao.map((l) => (
          <option key={l.id} value={l.id}>
            {l.codigo} — {l.descricao}
          </option>
        ))}
      </select>
      {daConcessao.length === 0 && (
        <span className="block text-app-label text-mist mt-1">
          Nenhum lote cadastrado nesta concessão.
        </span>
      )}
      {error && <p className="text-app-label text-status-block-text mt-1">{error}</p>}
    </label>
  );
}
