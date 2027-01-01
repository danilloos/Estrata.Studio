"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { confirmarDensidadeAction, type DensidadeActionState } from "@/lib/densidade/actions";
import { CODIGO_RAP, ESTADO_INFO, ESTADOS_DENSIDADE, type EstadoDensidade } from "@/lib/densidade/schema";
import { hojeLocal } from "@/lib/domain/format";

export function DensidadeFormPanel({ materiais }: { materiais: { id: string; codigo: string; nome: string }[] }) {
  const router = useRouter();
  const [estado, setEstado] = useState<EstadoDensidade>("solto");
  const [state, setState] = useState<DensidadeActionState>(null);
  const [pending, setPending] = useState(false);
  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("estado", estado);
    setPending(true);
    try {
      const r = await confirmarDensidadeAction(fd);
      setState(r);
      if (r?.ok) {
        router.push("/densidades");
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={salvar} noValidate className="space-y-4 max-w-xl" data-testid="densidade-form">
      <FieldGroup size="md" label="Material *" htmlFor="densidade-material" error={erro("material_id")}>
        <select
          id="densidade-material"
          name="material_id"
          defaultValue={materiais.find((m) => m.codigo === CODIGO_RAP)?.id ?? ""}
          className={inputCls(!!erro("material_id"))}
        >
          <option value="">Selecione…</option>
          {materiais.map((m) => (
            <option key={m.id} value={m.id}>{m.nome}</option>
          ))}
        </select>
      </FieldGroup>

      <div>
        <span className="block text-app-label font-semibold text-lichen mb-1.5">Estado do material *</span>
        <SegmentedControl
          options={ESTADOS_DENSIDADE.map((e) => ({ value: e, label: ESTADO_INFO[e].label }))}
          value={estado}
          onChange={setEstado}
          ariaLabel="Estado do material"
        />
        <p className="text-app-label text-lichen mt-1">{ESTADO_INFO[estado].descricao}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FieldGroup size="md" label="Densidade medida (t/m³) *" htmlFor="densidade-valor" error={erro("valor_t_m3")}>
          <input id="densidade-valor" name="valor_t_m3" type="text" inputMode="decimal" placeholder="Ex.: 1,520" className={inputCls(!!erro("valor_t_m3"))} />
        </FieldGroup>
        <FieldGroup size="md" label="Data da medição *" htmlFor="densidade-data" error={erro("data")}>
          <input id="densidade-data" name="data" type="date" max={hojeLocal()} className={inputCls(!!erro("data"))} />
        </FieldGroup>
      </div>

      <FieldGroup size="md" label="Como foi medido *" htmlFor="densidade-metodo" error={erro("metodo")}>
        <input
          id="densidade-metodo"
          name="metodo"
          maxLength={200}
          placeholder="Ex.: caminhão pesado na balança e volume da caçamba"
          className={inputCls(!!erro("metodo"))}
        />
      </FieldGroup>

      <FieldGroup size="md" label="Observação" htmlFor="densidade-observacao" error={erro("observacao")}>
        <textarea id="densidade-observacao" name="observacao" rows={2} maxLength={500} className={inputCls(!!erro("observacao"))} />
      </FieldGroup>

      {state && !state.ok && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="densidade-form-error">{state.error}</p>
      )}

      <button type="submit" disabled={pending} className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed" data-testid="densidade-salvar">
        {pending ? "Salvando…" : "Confirmar densidade"}
      </button>
    </form>
  );
}
