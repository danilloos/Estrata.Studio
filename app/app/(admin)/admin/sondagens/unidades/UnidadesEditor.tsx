"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { FormPanel } from "@/components/ui/FormPanel";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { hachurasDe } from "@/components/sondagem/hachuras";
import { NOMES_HACHURA } from "@/lib/domain/sondagem/hachuras";
import type { UnidadeAdmin } from "@/lib/sondagem/unidades_admin";
import {
  arquivarUnidadeAction,
  atualizarUnidadeAction,
  criarUnidadeAction,
  reordenarUnidadesAction,
  restaurarPadraoAction,
} from "./actions";
import { inputClsDataRing } from "@/components/ui/inputCls";
import { NovoIcon, SalvarIcon } from "@/components/icons/acao";

/** Opções do seletor: "solido" (só a cor, gravado como null) + os nomes que o desenho conhece. */
export const HACHURA_NOMES = ["solido", ...NOMES_HACHURA] as const;

const GRUPOS: { valor: string; rotulo: string }[] = [
  { valor: "pavimento", rotulo: "Pavimento" },
  { valor: "aterro", rotulo: "Aterro" },
  { valor: "transportado", rotulo: "Solo transportado" },
  { valor: "residual", rotulo: "Solo residual" },
  { valor: "saprolito", rotulo: "Saprolito" },
  { valor: "rocha", rotulo: "Rocha" },
];

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";
const linkBtn = "text-app-label underline disabled:opacity-40 disabled:no-underline";

/** Amostra da unidade (cor + hachura) no mesmo desenho do perfil. */
export function Amostra({ cor, hachura, largura = 36, altura = 22 }: { cor: string; hachura: string | null; largura?: number; altura?: number }) {
  const prefixo = useId().replace(/:/g, "");
  const h = useMemo(() => hachurasDe([{ id: "a", cor_hex: cor, hachura }], prefixo), [cor, hachura, prefixo]);
  return (
    <svg width={largura} height={altura} viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true" className="shrink-0 rounded-sm border border-data">
      <defs>{h.defs}</defs>
      <rect width={largura} height={altura} fill={h.preenchimento({ id: "a", cor_hex: cor, hachura })} />
    </svg>
  );
}

interface Props {
  projetoId: string;
  unidades: UnidadeAdmin[];
}

export function UnidadesEditor({ projetoId, unidades }: Props) {
  const router = useRouter();
  const [lista, setLista] = useState(unidades);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [arquivando, setArquivando] = useState<UnidadeAdmin | null>(null);

  useEffect(() => setLista(unidades), [unidades]);

  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  async function aplicarOrdem(nova: UnidadeAdmin[]) {
    const anterior = lista;
    setLista(nova);
    setErro(null);
    setAviso(null);
    setSalvando(true);
    const r = await reordenarUnidadesAction(projetoId, nova.map((u) => u.id));
    setSalvando(false);
    if (!r.ok) {
      setLista(anterior);
      setErro(r.error ?? "Falha ao salvar a ordem.");
    } else {
      router.refresh();
    }
  }

  function aoSoltar(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const de = lista.findIndex((u) => u.id === active.id);
    const para = lista.findIndex((u) => u.id === over.id);
    if (de < 0 || para < 0) return;
    void aplicarOrdem(arrayMove(lista, de, para));
  }

  function mover(indice: number, delta: -1 | 1) {
    const destino = indice + delta;
    if (destino < 0 || destino >= lista.length) return;
    void aplicarOrdem(arrayMove(lista, indice, destino));
  }

  async function restaurar() {
    setErro(null);
    setAviso(null);
    const r = await restaurarPadraoAction(projetoId);
    if (!r.ok) return setErro(r.error ?? "Falha ao restaurar.");
    const { adicionadas = 0, reativadas = [] } = r;
    setAviso(
      adicionadas + reativadas.length === 0
        ? "O catálogo-padrão já está completo. Nada foi alterado."
        : `${adicionadas} unidade(s) adicionada(s) no fim da ordem.` +
            (reativadas.length ? ` Reativadas (estavam arquivadas): ${reativadas.join(", ")}.` : "")
    );
    router.refresh();
  }

  async function confirmarArquivar() {
    if (!arquivando) return;
    const r = await arquivarUnidadeAction(projetoId, arquivando.id);
    if (!r.ok) setErro(r.error ?? "Falha ao arquivar.");
    else {
      setErro(null);
      router.refresh();
    }
    setArquivando(null);
  }

  return (
    <div className="rounded-card bg-paper elev-lattice p-5" data-testid="unidades-editor">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-app-h2 text-forest-ink">Unidades geotécnicas</h2>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            De cima para baixo, a ordem é a estratigráfica (topo → base). Ela define como o perfil longitudinal
            correlaciona as camadas entre furos vizinhos. Arraste, ou use as setas.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void restaurar()}>
            Restaurar catálogo-padrão
          </button>
          <NovaUnidade projetoId={projetoId} />
        </div>
      </div>

      <div aria-live="polite" className="mt-3 min-h-5">
        {salvando && <p className="text-app-label text-lichen">Salvando a ordem…</p>}
        {aviso && <p className="text-app-label text-forest-ink">{aviso}</p>}
        {erro && (
          <p className={errorCls} role="alert">
            {erro}
          </p>
        )}
      </div>

      {lista.length === 0 ? (
        <p className="mt-3 text-app-body text-lichen">
          Nenhuma unidade nesta concessão. Use “Restaurar catálogo-padrão” para começar.
        </p>
      ) : (
        <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={aoSoltar}>
          <SortableContext items={lista.map((u) => u.id)} strategy={verticalListSortingStrategy}>
            <ol className="mt-2 divide-y divide-(--border-data,#d7dedb)" data-testid="unidades-lista">
              {lista.map((u, i) => (
                <Linha
                  key={u.id}
                  u={u}
                  indice={i}
                  total={lista.length}
                  projetoId={projetoId}
                  desabilitado={salvando}
                  onMover={mover}
                  onArquivar={() => setArquivando(u)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <ConfirmDialog
        open={arquivando !== null}
        onOpenChange={(o) => !o && setArquivando(null)}
        titulo={`Arquivar “${arquivando?.nome ?? ""}”`}
        descricao="A unidade sai das listas de escolha e do perfil. O código dela não poderá ser reutilizado nesta concessão. É possível reativá-la com “Restaurar catálogo-padrão” se for uma unidade padrão."
        justificativaLabel="Motivo do arquivamento"
        confirmarLabel="Arquivar"
        onConfirmar={confirmarArquivar}
      />
    </div>
  );
}

function Linha({
  u,
  indice,
  total,
  projetoId,
  desabilitado,
  onMover,
  onArquivar,
}: {
  u: UnidadeAdmin;
  indice: number;
  total: number;
  projetoId: string;
  desabilitado: boolean;
  onMover: (i: number, d: -1 | 1) => void;
  onArquivar: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: u.id });
  const bloqueado = u.camadas > 0;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0) scaleX(${transform.scaleX}) scaleY(${transform.scaleY})` : undefined, transition }}
      className={`flex flex-wrap items-center gap-3 py-2 bg-paper ${isDragging ? "relative z-10 shadow-md" : ""}`}
      data-testid={`unidade-${u.codigo}`}
    >
      <button
        type="button"
        className="cursor-grab touch-none px-1 text-lichen text-app-body"
        aria-label={`Reordenar ${u.nome} (arraste, ou use espaço e as setas)`}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      <span className="w-6 text-right text-app-cell font-mono text-lichen tabular-nums">{indice + 1}</span>
      <Amostra cor={u.cor_hex} hachura={u.hachura} />
      <span className="min-w-40 flex-1">
        <span className="text-app-body text-forest-ink">{u.nome}</span>
        <span className="ml-2 text-app-cell font-mono text-lichen">{u.codigo}</span>
      </span>
      <span className="w-32 text-app-cell text-lichen">{GRUPOS.find((g) => g.valor === u.grupo)?.rotulo ?? u.grupo}</span>
      <span className="w-24 text-right text-app-cell tabular-nums text-lichen">
        {u.camadas} {u.camadas === 1 ? "camada" : "camadas"}
      </span>
      <span className="flex items-center gap-3 whitespace-nowrap">
        <button type="button" className={linkBtn} disabled={desabilitado || indice === 0} onClick={() => onMover(indice, -1)} aria-label={`Mover ${u.nome} para cima`}>
          ↑ Subir
        </button>
        <button type="button" className={linkBtn} disabled={desabilitado || indice === total - 1} onClick={() => onMover(indice, 1)} aria-label={`Mover ${u.nome} para baixo`}>
          ↓ Descer
        </button>
        <EditarUnidade projetoId={projetoId} u={u} />
        <button
          type="button"
          className={`${linkBtn} text-status-block-text`}
          disabled={bloqueado}
          title={bloqueado ? `Há ${u.camadas} camada(s) nesta unidade. Reclassifique-as para outra unidade antes de arquivar.` : undefined}
          onClick={onArquivar}
          aria-label={`Arquivar ${u.nome}`}
        >
          Arquivar
        </button>
      </span>
      {bloqueado && (
        <p className="basis-full pl-12 text-app-label text-lichen">
          Em uso por {u.camadas} camada{u.camadas === 1 ? "" : "s"}: reclassifique-as (perfil longitudinal ou ficha do furo) para poder arquivar.
        </p>
      )}
    </li>
  );
}

interface Valores {
  codigo: string;
  nome: string;
  grupo: string;
  cor_hex: string;
  hachura: string;
}

function FormUnidade({
  inicial,
  codigoFixo,
  rotuloBotao,
  onEnviar,
}: {
  inicial: Valores;
  codigoFixo: boolean;
  rotuloBotao: string;
  onEnviar: (v: Valores) => Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }>;
}) {
  const [v, setV] = useState(inicial);
  const [pending, setPending] = useState(false);
  const [res, setRes] = useState<{ error?: string; fieldErrors?: Record<string, string> } | null>(null);
  const campoErro = (c: string) => res?.fieldErrors?.[c];
  const set = (c: keyof Valores) => (e: { target: { value: string } }) => setV({ ...v, [c]: e.target.value });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setPending(true);
        void (async () => {
          const r = await onEnviar(v);
          setPending(false);
          setRes(r.ok ? null : r);
        })();
      }}
    >
      <label className="block">
        <span className={labelCls}>Código</span>
        <input className={`${inputClsDataRing} font-mono`} value={v.codigo} onChange={set("codigo")} disabled={codigoFixo} maxLength={40} placeholder="ex.: argila_mole" />
        <span className="text-app-label text-lichen">
          {codigoFixo ? "O código não muda: as planilhas de importação o referenciam." : "Minúsculas, números e _. Não muda depois de criado."}
        </span>
        {campoErro("codigo") && <p className={errorCls}>{campoErro("codigo")}</p>}
      </label>
      <label className="block">
        <span className={labelCls}>Nome</span>
        <input className={inputClsDataRing} value={v.nome} onChange={set("nome")} maxLength={80} />
        {campoErro("nome") && <p className={errorCls}>{campoErro("nome")}</p>}
      </label>
      <label className="block">
        <span className={labelCls}>Grupo</span>
        <select className={inputClsDataRing} value={v.grupo} onChange={set("grupo")}>
          {GRUPOS.map((g) => (
            <option key={g.valor} value={g.valor}>
              {g.rotulo}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-4">
        <label className="block">
          <span className={labelCls}>Cor</span>
          <input type="color" className="mt-1 block h-10 w-16 rounded-input border border-data" value={v.cor_hex} onChange={set("cor_hex")} />
          {campoErro("cor_hex") && <p className={errorCls}>{campoErro("cor_hex")}</p>}
        </label>
        <Amostra cor={v.cor_hex} hachura={v.hachura} largura={96} altura={40} />
      </div>
      <fieldset>
        <legend className={labelCls}>Hachura (impressão em P&amp;B)</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {HACHURA_NOMES.map((h) => (
            <label key={h} className={`flex cursor-pointer flex-col items-center gap-1 rounded-input border p-1.5 ${v.hachura === h ? "border-accent-500 ring-1 ring-accent-500" : "border-data"}`}>
              <input type="radio" name="hachura" className="sr-only" checked={v.hachura === h} onChange={() => setV({ ...v, hachura: h })} />
              <Amostra cor={v.cor_hex} hachura={h} largura={48} altura={28} />
              <span className="text-app-label text-lichen">{h.replace("_", " ")}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {res?.error && !res.fieldErrors && (
        <p className={errorCls} role="alert">
          {res.error}
        </p>
      )}
      <button type="submit" className="btn btn-fill inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
        {rotuloBotao === "Salvar" ? <SalvarIcon width={20} height={20} /> : <NovoIcon width={20} height={20} />}
        {pending ? "Salvando…" : rotuloBotao}
      </button>
    </form>
  );
}

function NovaUnidade({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  return (
    <FormPanel title="Nova unidade geotécnica" ctaLabel="+ Unidade" open={aberto} onOpenChange={setAberto} storageKey="sondagem-unidade-nova">
      <FormUnidade
        inicial={{ codigo: "", nome: "", grupo: "residual", cor_hex: "#9ca3af", hachura: "solido" }}
        codigoFixo={false}
        rotuloBotao="Criar unidade"
        onEnviar={async (v) => {
          const r = await criarUnidadeAction(projetoId, { ...v, hachura: v.hachura === "solido" ? null : v.hachura });
          if (r.ok) {
            setAberto(false);
            router.refresh();
          }
          return r;
        }}
      />
    </FormPanel>
  );
}

function EditarUnidade({ projetoId, u }: { projetoId: string; u: UnidadeAdmin }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  return (
    <FormPanel
      title={`Editar unidade — ${u.nome}`}
      ctaLabel="Editar"
      ctaVariant="outline"
      open={aberto}
      onOpenChange={setAberto}
      storageKey={`sondagem-unidade-editar-${u.id}`}
    >
      <FormUnidade
        inicial={{ codigo: u.codigo, nome: u.nome, grupo: u.grupo, cor_hex: u.cor_hex, hachura: u.hachura ?? "solido" }}
        codigoFixo
        rotuloBotao="Salvar"
        onEnviar={async (v) => {
          const r = await atualizarUnidadeAction(projetoId, u.id, {
            nome: v.nome,
            grupo: v.grupo,
            cor_hex: v.cor_hex,
            hachura: v.hachura === "solido" ? null : v.hachura,
          });
          if (r.ok) {
            setAberto(false);
            router.refresh();
          }
          return r;
        }}
      />
    </FormPanel>
  );
}
