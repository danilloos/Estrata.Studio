"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FecharIcon, SalvarIcon } from "@/components/icons/acao";
import { useForm } from "react-hook-form";
import { zodResolver } from "@/lib/rhf/zodResolver";
import {
  TAREFA_FORM_SCHEMA,
  caminhoInternoOuNull,
  type MembroObraOption,
  type TarefaFormValues,
} from "@/lib/tarefa/schema";
import { TAREFA_ORIGEM_LABEL, type TarefaOrigemTipo } from "@/lib/domain/tarefa";
import type { TarefaActionState } from "@/lib/tarefa/schema";

/**
 * TarefaFormPanel (T-63 + rework 0043) — criação (manual e delegação de
 * pendência) e edição, dentro do TarefaModal.
 *
 * Padrão T-61.2 (React 18): SEM useActionState — handler direto de submit
 * com pending via useState; sucesso delega a `onSucesso` (o modal fecha e
 * refresh; era redirect para a rota de detalhe).
 *
 * Responsáveis/apoios: chips com typeahead sobre membros da obra; os ids
 * viajam no FormData como inputs hidden repetidos (`responsaveis`/`apoios`).
 *
 * Rework 0043: datas de início/término planejadas (era data_planejada única)
 * e tokens Studio (DS — a tela foi atualizada, migrou junto).
 */

const inputCls =
  "w-full px-3 py-2 rounded-input border border-data bg-paper text-app-body text-forest-ink";

const labelCls = "block text-app-label font-medium text-lichen mb-1.5";

export interface OrigemPendenciaPrefill {
  origem_tipo: string;
  origem_id: string;
  origem_href: string;
  titulo_sugerido: string;
  motivo: string;
}

function TypeaheadChips({
  label,
  membros,
  selecionados,
  onToggle,
  testeId,
  soQuemVeNc = false,
}: {
  label: string;
  membros: MembroObraOption[];
  selecionados: string[];
  onToggle: (uid: string) => void;
  testeId: string;
  /** NC: não oferece quem não vê relatórios (fiscal da usina, apontador). */
  soQuemVeNc?: boolean;
}) {
  const [busca, setBusca] = useState("");
  const sugeridos = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return membros
      .filter((m) => !selecionados.includes(m.user_id))
      .filter((m) => !soQuemVeNc || m.ve_relatorios !== false)
      .filter(
        (m) =>
          b === "" ||
          m.nome.toLowerCase().includes(b) ||
          m.email.toLowerCase().includes(b)
      )
      .slice(0, 6);
  }, [busca, membros, selecionados, soQuemVeNc]);

  const nomeDe = (uid: string) =>
    membros.find((m) => m.user_id === uid)?.nome ?? uid;

  return (
    <div data-testid={testeId}>
      <span className={labelCls}>{label}</span>
      <div className="flex flex-wrap gap-1.5 mb-2 min-h-[28px]">
        {selecionados.map((uid) => (
          <button
            key={uid}
            type="button"
            onClick={() => onToggle(uid)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-forest-ink text-app-label font-semibold hover:brightness-95"
          >
            {nomeDe(uid)}
            <FecharIcon width={14} height={14} />
          </button>
        ))}
        {selecionados.length === 0 && (
          <span className="text-app-label text-lichen">
            Nenhum selecionado
          </span>
        )}
      </div>
      <input
        type="text"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar por nome ou e-mail…"
        className={inputCls}
        aria-label={`Buscar ${label.toLowerCase()}`}
      />
      {busca && (
        <ul className="mt-1 border border-data rounded-input bg-paper elev-lattice max-h-40 overflow-auto">
          {sugeridos.map((m) => (
            <li key={m.user_id}>
              <button
                type="button"
                onClick={() => {
                  onToggle(m.user_id);
                  setBusca("");
                }}
                className="w-full text-left px-3 py-2 text-app-body text-forest-ink hover:bg-parchment"
              >
                {m.nome}{" "}
                <span className="text-app-label text-mist">
                  {m.email}
                </span>
              </button>
            </li>
          ))}
          {sugeridos.length === 0 && (
            <li className="px-3 py-2 text-app-label text-lichen">
              Nenhum membro encontrado.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export function TarefaFormPanel({
  action,
  membros,
  origem,
  tarefaId,
  tarefaInicial,
  chipsIniciais,
  submitLabel = "Salvar tarefa",
  onSucesso,
  ehNc = false,
}: {
  action: (prev: TarefaActionState, formData: FormData) => Promise<TarefaActionState>;
  membros: MembroObraOption[];
  /** A tarefa é uma NC: a lista de pessoas esconde quem não vê relatórios (a action também recusa). */
  ehNc?: boolean;
  origem?: OrigemPendenciaPrefill | null;
  tarefaId?: string;
  tarefaInicial?: Partial<TarefaFormValues>;
  chipsIniciais?: { responsaveis: string[]; apoios: string[] };
  submitLabel?: string;
  /** Rework 0043: callback de sucesso (modal fecha + refresh). Default: volta ao kanban. */
  onSucesso?: (id: string) => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<TarefaActionState>(null);
  const [pending, setPending] = useState(false);

  const { register, handleSubmit, watch, setValue, formState } =
    useForm<TarefaFormValues>({
      resolver: zodResolver(TAREFA_FORM_SCHEMA),
      defaultValues: {
        titulo: tarefaInicial?.titulo ?? origem?.titulo_sugerido ?? "",
        descricao: tarefaInicial?.descricao ?? origem?.motivo ?? "",
        prioridade: tarefaInicial?.prioridade ?? "media",
        data_inicio_planejada: tarefaInicial?.data_inicio_planejada ?? "",
        data_fim_planejada: tarefaInicial?.data_fim_planejada ?? "",
        responsaveis: chipsIniciais?.responsaveis ?? [],
        apoios: chipsIniciais?.apoios ?? [],
      },
    });

  // Chips são parte do schema (min 1 responsável) — RHF é a fonte única.
  const responsaveisSel = watch("responsaveis") ?? [];
  const apoiosSel = watch("apoios") ?? [];

  const toggleChip = (
    campo: "responsaveis" | "apoios",
    outro: "responsaveis" | "apoios",
    uid: string
  ) => {
    const atual = (watch(campo) as string[]) ?? [];
    const atualOutro = (watch(outro) as string[]) ?? [];
    const novo = atual.includes(uid)
      ? atual.filter((x) => x !== uid)
      : [...atual, uid];
    setValue(campo, novo, { shouldValidate: true });
    // Um user não pode ser responsável e apoio simultaneamente:
    if (novo.includes(uid) && atualOutro.includes(uid)) {
      setValue(outro, atualOutro.filter((x) => x !== uid), {
        shouldValidate: true,
      });
    }
  };

  // Erro do servidor (action) primeiro; senão o do zodResolver no cliente —
  // sem este, o submit barrado no cliente ficava mudo (T-176).
  const fieldError = (field: keyof TarefaFormValues): string | undefined =>
    (state && !state.ok && state.fieldErrors ? state.fieldErrors[field] : undefined) ??
    formState.errors[field]?.message;

  const onSubmit = handleSubmit(async (values) => {
    setPending(true);
    setState(null);
    try {
      const fd = new FormData();
      fd.set("titulo", values.titulo);
      fd.set("descricao", values.descricao ?? "");
      fd.set("prioridade", values.prioridade);
      fd.set("data_inicio_planejada", values.data_inicio_planejada ?? "");
      fd.set("data_fim_planejada", values.data_fim_planejada ?? "");
      for (const uid of values.responsaveis) fd.append("responsaveis", uid);
      for (const uid of values.apoios) fd.append("apoios", uid);
      if (origem) {
        fd.set("origem_tipo", origem.origem_tipo);
        fd.set("origem_id", origem.origem_id);
        fd.set("origem_href", caminhoInternoOuNull(origem.origem_href) ?? "");
        fd.set("origem_titulo_sugerido", origem.titulo_sugerido);
      }
      if (tarefaId) {
        fd.set("tarefa_id", tarefaId);
      }
      const result = await action(null, fd);
      setState(result);
      if (result?.ok) {
        if (onSucesso) {
          onSucesso(result.id);
        } else {
          router.push("/minhas-tarefas");
          router.refresh();
        }
      }
    } finally {
      setPending(false);
    }
  });

  return (
    <form
      onSubmit={onSubmit}
      data-testid="tarefa-form"
      className="space-y-5"
      noValidate
    >
      {state && !state.ok && state.error && (
        <p
          role="alert"
          data-testid="tarefa-form-error"
          className="text-app-body text-status-block-text p-2 bg-status-block-bg rounded"
        >
          {state.error}
        </p>
      )}

      {origem && (
        <div
          data-testid="tarefa-origem-prefill"
          className="p-3 rounded-input border border-data bg-parchment flex items-center justify-between gap-3"
        >
          <p className="text-app-body text-forest-ink">
            Delegando pendência de{" "}
            <strong>
              {TAREFA_ORIGEM_LABEL[origem.origem_tipo as TarefaOrigemTipo] ??
                origem.origem_tipo}
            </strong>
            : {origem.titulo_sugerido}
          </p>
          {caminhoInternoOuNull(origem.origem_href) && (
            <a
              href={caminhoInternoOuNull(origem.origem_href) as string}
              className="text-app-label text-forest-ink underline whitespace-nowrap"
            >
              Ver origem
            </a>
          )}
        </div>
      )}

      <div>
        <label htmlFor="titulo" className={labelCls}>
          Título
        </label>
        <input
          id="titulo"
          type="text"
          {...register("titulo")}
          className={inputCls}
          data-testid="tarefa-input-titulo"
        />
        {fieldError("titulo") && (
          <p className="text-app-label text-status-block-text mt-1">
            {fieldError("titulo")}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="descricao" className={labelCls}>
          Descrição
        </label>
        <textarea
          id="descricao"
          rows={3}
          {...register("descricao")}
          className={inputCls}
          data-testid="tarefa-input-descricao"
        />
        {fieldError("descricao") && (
          <p className="text-app-label text-status-block-text mt-1">
            {fieldError("descricao")}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="prioridade" className={labelCls}>
            Prioridade
          </label>
          <select
            id="prioridade"
            {...register("prioridade")}
            className={inputCls}
            data-testid="tarefa-input-prioridade"
          >
            <option value="baixa">Baixa</option>
            <option value="media">Média</option>
            <option value="alta">Alta</option>
            <option value="urgente">Urgente</option>
          </select>
        </div>
        <div>
          <label htmlFor="data_inicio_planejada" className={labelCls}>
            Início planejado
          </label>
          <input
            id="data_inicio_planejada"
            type="date"
            {...register("data_inicio_planejada")}
            className={inputCls}
            data-testid="tarefa-input-data-inicio"
          />
          {fieldError("data_inicio_planejada") && (
            <p className="text-app-label text-status-block-text mt-1">
              {fieldError("data_inicio_planejada")}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="data_fim_planejada" className={labelCls}>
            Término planejado
          </label>
          <input
            id="data_fim_planejada"
            type="date"
            {...register("data_fim_planejada")}
            className={inputCls}
            data-testid="tarefa-input-data-fim"
          />
          {fieldError("data_fim_planejada") && (
            <p className="text-app-label text-status-block-text mt-1">
              {fieldError("data_fim_planejada")}
            </p>
          )}
        </div>
      </div>

      <TypeaheadChips
        label="Responsáveis"
        testeId="tarefa-chips-responsaveis"
        membros={membros}
        selecionados={responsaveisSel}
        soQuemVeNc={ehNc}
        onToggle={(uid) => toggleChip("responsaveis", "apoios", uid)}
      />
      {fieldError("responsaveis") && (
        <p className="text-app-label text-status-block-text -mt-3">
          {fieldError("responsaveis")}
        </p>
      )}

      <TypeaheadChips
        label="Apoios"
        testeId="tarefa-chips-apoios"
        membros={membros}
        selecionados={apoiosSel}
        soQuemVeNc={ehNc}
        onToggle={(uid) => toggleChip("apoios", "responsaveis", uid)}
      />

      <button
        type="submit"
        disabled={pending}
        data-testid="tarefa-btn-salvar"
        className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
      >
        <SalvarIcon width={20} height={20} />
        {pending ? "Salvando…" : submitLabel}
      </button>
    </form>
  );
}
