"use client";

import { useForm } from "react-hook-form";
import { TipBasic } from "@/components/ui/TipBasic";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import type { FichaInsertFormValues } from "@/lib/ficha/schema";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { inputClsPaper } from "@/components/ui/inputCls";
import { NumeroInput } from "@/components/fichas/NumeroInput";
import { FieldGroup } from "./_fieldGroup";

/**
 * Bloco de resultado do form de ficha — T-53 fatia 7.
 *
 * Dois modos: `ResultadoDinamico` quando a FE tem spec catalogada (renderiza
 * um campo por `Campo` da spec via `CampoDinamico`) e `ResultadoGenerico`
 * quando não tem (jsonb livre). Quem escolhe é quem usa este componente.
 */

// ----------------------------------------------------------------------------
// Sub-componentes — Resultado dinâmico (spec catalogada) ou genérico (jsonb livre)
// ----------------------------------------------------------------------------

interface ResultadoDinamicoProps {
  spec: NonNullable<ReturnType<typeof getSpec>>;
  resultadoBruto: Record<string, unknown>;
  setResultadoBruto: (v: Record<string, unknown>) => void;
  atributos: Record<string, unknown>;
  setAtributos: (v: Record<string, unknown>) => void;
}

/**
 * Renderiza campos dinâmicos a partir da spec do catálogo (FE17, etc.).
 *
 * Cada campo `resultado_bruto[]` vira um input com tipo apropriado:
 * - number → `<input type="number">` com min/max/step.
 * - text → `<input type="text">`.
 * - date → `<input type="date">`.
 * - select → `<select>` com options da spec.
 * - boolean → `<input type="checkbox">`.
 * - demais (table_*, polynomial_lookup, formula_output) → placeholder
 * "tipo complexo — T-40.B".
 *
 * `atributos[]` segue o mesmo padrão (campos do header da amostra).
 *
 * O state local (`resultadoBruto`/`atributos`) é fonte de verdade para
 * o payload final — serializado no submit via `JSON.stringify`.
 */
export function ResultadoDinamico({
  spec,
  resultadoBruto,
  setResultadoBruto,
  atributos,
  setAtributos,
}: ResultadoDinamicoProps) {
  const updateResultado = (name: string, value: unknown) => {
    setResultadoBruto({ ...resultadoBruto, [name]: value });
  };
  // Campo `oculto` é dado do sistema (ex.: UUID da FE02 de referência): nunca vira input.
  const atributosVisiveis = spec.atributos.filter((c) => !c.oculto);
  const resultadoVisivel = spec.resultado_bruto.filter((c) => !c.oculto);
  const updateAtributo = (name: string, value: unknown) => {
    setAtributos({ ...atributos, [name]: value });
  };

  return (
    <div
      className="border border-subtle rounded-lg p-4 space-y-4 bg-parchment/20"
      data-testid="ficha-resultado-dinamico"
      data-spec-fe-code={spec.fe_code}
    >
      <header>
        <h3 className="font-sans font-bold text-forest-ink text-sm">
          Resultado do ensaio
        </h3>
        <p className="text-app-label text-lichen mt-0.5">
          {spec.titulo} · {spec.norma_principal}
        </p>
      </header>

      {atributosVisiveis.length > 0 && (
        <div>
          <h4 className="font-sans font-semibold text-forest-ink text-[11px] uppercase tracking-wide mb-2">
            Atributos da amostra
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {atributosVisiveis.map((campo) => (
              <CampoDinamico
                key={campo.name}
                campo={campo}
                value={atributos[campo.name]}
                onChange={(v) => updateAtributo(campo.name, v)}
              />
            ))}
          </div>
        </div>
      )}

      <div>
        <h4 className="font-sans font-semibold text-forest-ink text-[11px] uppercase tracking-wide mb-2">
          Valores medidos
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {resultadoVisivel.map((campo) => (
            <CampoDinamico
              key={campo.name}
              campo={campo}
              value={resultadoBruto[campo.name]}
              onChange={(v) => updateResultado(campo.name, v)}
            />
          ))}
        </div>
      </div>

      {spec.formulas.length > 0 && (
        <div>
          <h4 className="font-sans font-semibold text-forest-ink text-[11px] uppercase tracking-wide mb-2">
            Fórmulas ({spec.formulas.length})
          </h4>
          <ul
            className="text-app-label text-lichen space-y-1"
            data-testid="ficha-formulas-list"
          >
            {spec.formulas.map((f) => (
              <li key={f.id} data-formula-id={f.id}>
                <span className="font-semibold text-forest-ink">
                  {f.output}
                </span>
                {" — "}
                <code className="font-mono text-forest-ink">
                  {f.formula_expr}
                </code>
                {" · "}
                {f.norma}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface CampoDinamicoProps {
  campo: Campo;
  value: unknown;
  onChange: (value: unknown) => void;
}

function CampoDinamico({ campo, value, onChange }: CampoDinamicoProps) {
  const label = (
    <span className="inline-flex items-center gap-1">
      {campo.tooltip ? (
        <TipBasic
          label={`${campo.label}${campo.required === false ? "" : " *"}`}
          text={campo.tooltip}
        />
      ) : (
        `${campo.label}${campo.required === false ? "" : " *"}`
      )}
    </span>
  );

  // Tipos complexos ainda não suportados em UI (T-40.B).
  if (
    campo.tipo === "table_9peneiras" ||
    campo.tipo === "table_replicates" ||
    campo.tipo === "polynomial_lookup" ||
    campo.tipo === "formula_output"
  ) {
    return (
      <FieldGroup label={label} htmlFor={campo.name}>
        <div
          className="px-3 py-2 bg-parchment rounded text-app-label text-lichen border border-subtle"
          data-testid={`ficha-campo-${campo.name}`}
          data-tipo={campo.tipo}
        >
          Tipo complexo ({campo.tipo}) — adiado para T-40.B.
        </div>
      </FieldGroup>
    );
  }

  if (campo.tipo === "select" && campo.options) {
    return (
      <FieldGroup label={label} htmlFor={campo.name}>
        <select
          id={campo.name}
          data-testid={`ficha-campo-${campo.name}`}
          value={(value as string) ?? campo.default ?? ""}
          onChange={(e) => onChange(e.target.value || undefined)}
          className={inputClsPaper(false)}
        >
          <option value="">— Selecionar —</option>
          {campo.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </FieldGroup>
    );
  }

  if (campo.tipo === "boolean") {
    return (
      <FieldGroup label={label} htmlFor={campo.name}>
        <label className="inline-flex items-center gap-2 px-3 py-2 cursor-pointer">
          <input
            id={campo.name}
            type="checkbox"
            data-testid={`ficha-campo-${campo.name}`}
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-app-body text-forest-ink">
            {Boolean(value) ? "Sim" : "Não"}
          </span>
        </label>
      </FieldGroup>
    );
  }

  const inputType =
    campo.tipo === "number"
      ? "number"
      : campo.tipo === "date"
        ? "date"
        : campo.tipo === "time"
          ? "time"
          : campo.tipo === "datetime"
            ? "datetime-local"
            : "text";

  // T-197: número pt-BR via `NumeroInput` (mesma regra da grade).
  if (campo.tipo === "number") {
    return (
      <FieldGroup label={label} htmlFor={campo.name}>
        <NumeroInput
          id={campo.name}
          placeholder={campo.placeholder}
          data-testid={`ficha-campo-${campo.name}`}
          value={typeof value === "number" ? value : null}
          onValor={(n) => onChange(n ?? undefined)}
          className={inputClsPaper(false)}
        />
      </FieldGroup>
    );
  }

  return (
    <FieldGroup label={label} htmlFor={campo.name}>
      <input
        id={campo.name}
        type={inputType}
        placeholder={campo.placeholder}
        data-testid={`ficha-campo-${campo.name}`}
        value={formatInputValue(value, campo.tipo)}
        onChange={(e) => onChange(parseInputValue(e.target.value))}
        className={inputClsPaper(false)}
      />
    </FieldGroup>
  );
}

interface ResultadoGenericoProps {
  register: ReturnType<typeof useForm<FichaInsertFormValues>>["register"];
  errorResultado?: string;
}

/**
 * Modo fallback: quando o fe_code não está catalogado (Wave 2/3/4 futuro),
 * renderiza um textarea JSON livre para `resultado_bruto`. Mantém o jsonb
 * flexível — o usuário cola estrutura ad-hoc.
 */
export function ResultadoGenerico({
  register,
  errorResultado,
}: ResultadoGenericoProps) {
  return (
    <div
      className="border border-subtle rounded-lg p-4 space-y-2 bg-parchment/20"
      data-testid="ficha-resultado-generico"
    >
      <h3 className="font-sans font-bold text-forest-ink text-sm">
        Resultado (JSON)
      </h3>
      <p className="text-app-label text-lichen">
        FE não catalogado em Wave 1 — cole a estrutura JSON livre. Campos
        refinados por spec entrarão em Wave 2 (T-40.NN).
      </p>
      <textarea
        data-testid="ficha-resultado-bruto-json"
        {...register("resultado_bruto")}
        rows={4}
        placeholder='Ex.: {"valor": 65, "unidade": "dmm"}'
        className={inputClsPaper(!!errorResultado)}
      />
      {errorResultado && (
        <p className="text-app-label text-status-block-dot" role="alert">
          {errorResultado}
        </p>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Helpers UI
// ----------------------------------------------------------------------------

function formatInputValue(value: unknown, tipo: Campo["tipo"]): string {
  if (value === undefined || value === null) return "";
  if (tipo === "number") return String(value);
  return String(value);
}

function parseInputValue(raw: string): unknown {
  return raw === "" ? undefined : raw;
}
