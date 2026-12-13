"use client";

import { FieldGroup } from "@/components/ui/FieldGroup";
import {
  periodosCandidatos,
  rotuloPeriodo,
  type PeriodoOpcao,
} from "@/lib/trecho/aplicacao/schema";

/**
 * T-272 F8 — campo "Período" do cadastro de aplicação (formulário desktop e wizard de campo).
 *
 * Só aparece com a data completa. O mês da data decide:
 *   - 0 períodos: aviso "Sem período" (a aplicação não fica travada);
 *   - 1 período: aviso automático (o banco liga sozinho);
 *   - 2 ou mais: seletor obrigatório entre os não cancelados.
 */
export interface PeriodoAplicacaoCampoProps {
  periodos: readonly PeriodoOpcao[];
  data: string;
  valor: string;
  onChange: (periodoId: string) => void;
  error?: string;
  /** Classe do `<select>` (o desktop e o wizard têm alturas diferentes). */
  inputClassName: string;
  /** Prefixo do id do select (evita id repetido quando há mais de um formulário na tela). */
  idPrefix?: string;
}

export function PeriodoAplicacaoCampo({
  periodos,
  data,
  valor,
  onChange,
  error,
  inputClassName,
  idPrefix = "",
}: PeriodoAplicacaoCampoProps) {
  if (data.length < 10) return null;
  const candidatos = periodosCandidatos(periodos, data);

  if (candidatos.length >= 2) {
    const id = `${idPrefix}periodo_medicao_id`;
    return (
      <div data-testid="aplicacao-periodo-campo">
        <FieldGroup label="Período *" error={error} htmlFor={id}>
          <select
            id={id}
            data-testid="aplicacao-periodo_medicao_id"
            value={valor}
            onChange={(e) => onChange(e.target.value)}
            className={inputClassName}
          >
            <option value="">— Escolha o período —</option>
            {candidatos.map((p) => (
              <option key={p.id} value={p.id}>
                {rotuloPeriodo(p)}
              </option>
            ))}
          </select>
        </FieldGroup>
        <p className="text-app-label text-lichen mt-1">
          Este mês tem mais de um período de medição. Escolha em qual esta aplicação será medida.
        </p>
      </div>
    );
  }

  let aviso: string;
  if (candidatos.length === 0) {
    aviso = "Sem período: esta aplicação não ficará travada até existir período do mês.";
  } else {
    aviso = `Período do mês: ${rotuloPeriodo(candidatos[0])} (automático).`;
    if (candidatos[0].status !== "aberto") {
      aviso += " Ele não está aberto. Peça ao gestor para reabrir antes de salvar.";
    }
  }
  return (
    <div data-testid="aplicacao-periodo-campo">
      <p className="text-app-label text-lichen" data-testid="aplicacao-periodo-aviso">
        {aviso}
      </p>
    </div>
  );
}
