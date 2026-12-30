"use client";

import { useForm } from "react-hook-form";
import { inputClsPaper } from "@/components/ui/inputCls";
import {
  ENSAIO_REF_TIPO_LABEL,
  type EnsaioRefTipo,
} from "@/lib/ensaio/status";
import type {
  EnsaioSelectOption,
  EnsaioFormValues,
} from "@/lib/ensaio/schema";
import { FieldGroup } from "@/components/ui/FieldGroup";

/**
 * Campo de referência do ensaio (lote / trecho / pilha / ...) — T-53 fatia 7.
 *
 * Alterna entre `<select>` e texto livre conforme `REF_TIPOS_COM_SELECT`.
 */

interface RefValueFieldProps {
  refTipo: EnsaioRefTipo;
  lotes: EnsaioSelectOption[];
  projetosDosagem: EnsaioSelectOption[];
  estudosSolo: EnsaioSelectOption[];
  estudosConcreto: EnsaioSelectOption[];
  pontosColeta: EnsaioSelectOption[];
  amostras: EnsaioSelectOption[];
  register: ReturnType<typeof useForm<EnsaioFormValues>>["register"];
  errorRefId?: string;
  errorRefLabel?: string;
}

const REF_TIPOS_COM_SELECT = new Set<EnsaioRefTipo>([
  "lote",
  "projeto_dosagem",
  "estudo_solo",
  "estudo_concreto",
  "ponto_coleta",
  "amostra",
]);

/**
 * Renderiza o input de referência dinâmico conforme `refTipo`:
 *   - `lote`             → `<select>` de lotes da obra ativa (ref_id)
 *   - `projeto_dosagem`  → `<select>` de projetos da concessão (ref_id)
 *   - `estudo_solo`      → `<select>` de estudos de solo da concessão (ref_id, T-71)
 *   - `estudo_concreto`  → `<select>` de traços de concreto da concessão (ref_id, T-71)
 *   - `ponto_coleta`     → `<select>` de pontos de coleta do tenant (ref_id, T-127)
 *   - `amostra`          → `<select>` de amostras guardadas do tenant (ref_id, T-127)
 *   - `rodovia_km`       → `<input>` texto livre (ref_label, ex.: "BR-116 km 423+500")
 *   - `ficha`            → `<input>` texto livre (ref_label, T-29+ terá select)
 */
export function RefValueField({
  refTipo,
  lotes,
  projetosDosagem,
  estudosSolo,
  estudosConcreto,
  pontosColeta,
  amostras,
  register,
  errorRefId,
  errorRefLabel,
}: RefValueFieldProps) {
  if (REF_TIPOS_COM_SELECT.has(refTipo)) {
    const OPTIONS_BY_TIPO: Record<string, EnsaioSelectOption[]> = {
      lote: lotes,
      projeto_dosagem: projetosDosagem,
      estudo_solo: estudosSolo,
      estudo_concreto: estudosConcreto,
      ponto_coleta: pontosColeta,
      amostra: amostras,
    };
    const PLACEHOLDER_BY_TIPO: Record<string, string> = {
      lote: "— Selecionar lote —",
      projeto_dosagem: "— Selecionar projeto —",
      estudo_solo: "— Selecionar estudo de solo —",
      estudo_concreto: "— Selecionar traço de concreto —",
      ponto_coleta: "— Selecionar ponto de coleta —",
      amostra: "— Selecionar amostra —",
    };
    const EMPTY_MSG_BY_TIPO: Record<string, string> = {
      lote: "Nenhum lote disponível (cadastre um lote primeiro).",
      projeto_dosagem: "Nenhum projeto de dosagem ativo nesta concessão.",
      estudo_solo: "Nenhum estudo de solo cadastrado (Estudos › Solo).",
      estudo_concreto: "Nenhum traço de concreto cadastrado (Estudos › Concreto).",
      ponto_coleta: "Nenhum ponto de coleta cadastrado (Jazidas › detalhe › Pontos).",
      amostra: "Nenhuma amostra guardada (Jazidas › detalhe › Amostragem).",
    };
    const options = OPTIONS_BY_TIPO[refTipo];
    const placeholder = PLACEHOLDER_BY_TIPO[refTipo];
    const emptyMsg = EMPTY_MSG_BY_TIPO[refTipo];
    return (
      <FieldGroup
        label={ENSAIO_REF_TIPO_LABEL[refTipo] + " *"}
        error={errorRefId}
        htmlFor="ref_id"
        data-testid="ensaio-ref_id-field"
      >
        <select
          id="ref_id"
          data-testid="ensaio-ref_id"
          defaultValue=""
          {...register("ref_id")}
          className={inputClsPaper(!!errorRefId)}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.codigo ? `${o.codigo} · ${o.nome}` : o.nome}
            </option>
          ))}
          {options.length === 0 && <option value="" disabled>{emptyMsg}</option>}
        </select>
      </FieldGroup>
    );
  }

  // rodovia_km ou ficha: input texto livre → preenche ref_label.
  const placeholder =
    refTipo === "rodovia_km"
      ? "Ex.: BR-116 km 423+500"
      : "Ex.: CPA-0001 ou CPC-0001-1 (corpo de prova)";
  return (
    <FieldGroup
      label={ENSAIO_REF_TIPO_LABEL[refTipo]}
      error={errorRefLabel}
      htmlFor="ref_label"
      data-testid="ensaio-ref_label-field"
    >
      <input
        id="ref_label"
        data-testid="ensaio-ref_label"
        {...register("ref_label")}
        placeholder={placeholder}
        className={inputClsPaper(!!errorRefLabel)}
        maxLength={200}
      />
    </FieldGroup>
  );
}
