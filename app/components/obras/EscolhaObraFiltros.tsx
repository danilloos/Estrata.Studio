"use client";

import { useId, useState, type ReactNode } from "react";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import {
  FILTRO_PADRAO,
  SITUACAO_LABEL,
  SITUACOES,
  type FiltroEscolha,
  type SituacaoObra,
} from "@/lib/domain/obra/escolha";
import { FAMILIAS_OBRA, tipoObraPorChave } from "@/lib/domain/malha/tipos_obra";
import { IconeUi } from "./IconeUi";
import type { TipoLegenda } from "./LegendaMapa";
import { ListaMarcar, ROTULO_FILTRO as ROTULO, SecaoFiltro, type OpcaoMarcar } from "./SecaoFiltro";

export interface EscolhaObraFiltrosProps {
  filtro: FiltroEscolha;
  onChange: (f: FiltroEscolha) => void;
  concessoes: { id: string; nome: string }[];
  rodovias: string[];
  contagem: Record<SituacaoObra, number>;
  /** Tipos presentes nas obras (T-212); o filtro só oferece estes. */
  tipos: TipoLegenda[];
  /** Vista de materiais: a situação da obra não se aplica. */
  esconderSituacao?: boolean;
  /** Seções extras (filtros de materiais), antes de "Limpar filtros". */
  children?: ReactNode;
  /** Quando presente, substitui o `onChange(FILTRO_PADRAO)` do "Limpar filtros". */
  onLimpar?: () => void;
}

/** Tipos agrupados por família do catálogo; tipos do cliente e "sem tipo" vão para "Outros". */
function gruposDeTipo(tipos: TipoLegenda[]): { legenda: string; opcoes: OpcaoMarcar[] }[] {
  const opcao = (t: TipoLegenda): OpcaoMarcar => ({ valor: t.token, rotulo: `${t.rotulo} (${t.n})`, icone: t.icone });
  const grupos = FAMILIAS_OBRA.map((f) => ({
    legenda: f.rotulo,
    opcoes: tipos.filter((t) => tipoObraPorChave(t.token)?.familia === f.chave).map(opcao),
  }));
  grupos.push({ legenda: "Outros", opcoes: tipos.filter((t) => !tipoObraPorChave(t.token)).map(opcao) });
  return grupos.filter((g) => g.opcoes.length > 0);
}

const CAMPO = "box-border w-full min-h-[44px] px-2.5 border border-data rounded-lg text-[13px] text-forest-ink bg-white";

interface KmInputProps {
  label: string;
  value: number | null;
  onCommit: (n: number | null) => void;
}

/** Campo de km com rascunho local: só confirma no blur, texto inválido não propaga. */
function KmInput({ label, value, onCommit }: KmInputProps) {
  const id = useId();
  const [draft, setDraft] = useState(value === null ? "" : String(value).replace(".", ","));
  const invalido = Number.isNaN(parseNumeroPtBr(draft));

  function handleBlur() {
    const n = parseNumeroPtBr(draft);
    if (n === null || !Number.isNaN(n)) onCommit(n);
  }

  return (
    <div className="flex-1 min-w-0">
      <label htmlFor={id} className={ROTULO}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={draft}
        aria-invalid={invalido}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleBlur}
        className={`${CAMPO} ${invalido ? "border-status-block-dot" : ""}`}
      />
    </div>
  );
}

interface SelectProps {
  label: string;
  value: string | null;
  opcoes: { value: string; label: string }[];
  onChange: (v: string | null) => void;
}

function Seletor({ label, value, opcoes, onChange }: SelectProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={ROTULO}>{label}</label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className={CAMPO}
      >
        <option value="">Todas</option>
        {opcoes.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

export function EscolhaObraFiltros({
  filtro, onChange, concessoes, rodovias, contagem, tipos, esconderSituacao = false, children, onLimpar,
}: EscolhaObraFiltrosProps) {
  // Bumped por "Limpar filtros": remonta os campos de km e descarta rascunho inválido.
  const [reinicios, setReinicios] = useState(0);

  return (
    <aside aria-label="Filtros de obras" className="flex flex-col gap-4">
      <div>
        <label htmlFor="escolha-obra-busca" className={ROTULO}>Buscar</label>
        <input
          id="escolha-obra-busca"
          type="search"
          aria-label="Buscar por nome ou código"
          value={filtro.q}
          onChange={(e) => onChange({ ...filtro, q: e.target.value })}
          className={CAMPO}
        />
      </div>

      <SecaoFiltro titulo="Geral">
      {concessoes.length > 1 && (
        <Seletor
          label="Concessão"
          value={filtro.concessao}
          opcoes={concessoes.map((c) => ({ value: c.id, label: c.nome }))}
          onChange={(concessao) => onChange({ ...filtro, concessao })}
        />
      )}

      <Seletor
        label="Rodovia"
        value={filtro.rodovia}
        opcoes={rodovias.map((r) => ({ value: r, label: r }))}
        onChange={(rodovia) => onChange({ ...filtro, rodovia })}
      />

      <div className="flex gap-2">
        <KmInput key={`de-${filtro.kmDe}-${reinicios}`} label="Km de" value={filtro.kmDe} onCommit={(kmDe) => onChange({ ...filtro, kmDe })} />
        <KmInput key={`ate-${filtro.kmAte}-${reinicios}`} label="Km até" value={filtro.kmAte} onCommit={(kmAte) => onChange({ ...filtro, kmAte })} />
      </div>
      </SecaoFiltro>

      <SecaoFiltro titulo="Obras">
      {!esconderSituacao && (
        <ListaMarcar legenda="Situação" marcados={filtro.situacoes}
          opcoes={SITUACOES.map((s) => ({ valor: s, rotulo: `${SITUACAO_LABEL[s]} (${contagem[s]})` }))}
          onChange={(m) => onChange({ ...filtro, situacoes: m as SituacaoObra[] })} />
      )}
        {gruposDeTipo(tipos).map((g) => (
          <ListaMarcar key={g.legenda} legenda={g.legenda} opcoes={g.opcoes} marcados={filtro.tipos}
            onChange={(t) => onChange({ ...filtro, tipos: [...filtro.tipos.filter((x) => !g.opcoes.some((o) => o.valor === x)), ...t] })} />
        ))}
        {tipos.length > 0 && <p className="text-[11.5px] text-lichen">Tipo de obra: nenhum marcado = todos.</p>}
      </SecaoFiltro>

      {children}

      <button
        type="button"
        onClick={() => {
          setReinicios((n) => n + 1);
          if (onLimpar) onLimpar();
          else onChange(FILTRO_PADRAO);
        }}
        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 border border-data rounded-lg text-[13px] text-forest-ink transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]"
      >
        <IconeUi nome="limpar" />
        Limpar filtros
      </button>
    </aside>
  );
}
