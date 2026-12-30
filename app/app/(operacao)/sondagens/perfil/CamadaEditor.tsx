"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { formatKm } from "@/lib/trecho/format";
import { inputCls } from "@/components/ui/inputCls";
import type { Perfil } from "@/lib/domain/sondagem/perfil";
import type { SondagemDetalhe, SondagemUnidadeRow } from "@/lib/sondagem/schema";
import { ajustarCamadaAction } from "../actions";
import { metros } from "./escala";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * Ajuste manual da correlação (SPECS §Sondagens §6): unidade geotécnica e
 * flag de lente por camada. Mesmo formulário no popover do polígono e na
 * tabela abaixo do desenho (quem não aponta formas no SVG usa a tabela).
 * Salvar manda só as camadas alteradas e atualiza a página: o servidor
 * recalcula o perfil. O formulário NÃO remonta no refresh: o valor exibido é
 * a tentativa do usuário (quando há) por cima do valor do servidor, então a
 * camada que falhou continua com o valor tentado ao lado do erro. Erros e
 * avisos do último salvamento ficam no componente pai (`resultado`), que
 * sobrevive ao refresh.
 */

export interface CamadaInfo {
  id: string;
  furoId: string;
  codigo: string;
  km: number;
  profDe: number;
  profAte: number;
  descricao: string | null;
  unidadeId: string | null;
  lente: boolean;
}

/** Camadas do perfil com furo e descrição, por id (editor do polígono e tabela). */
export function camadasDoPerfil(furos: Perfil["furos"], detalhes: Record<string, SondagemDetalhe>): Map<string, CamadaInfo> {
  const m = new Map<string, CamadaInfo>();
  for (const f of furos) {
    const descr = new Map((detalhes[f.id]?.camadas ?? []).map((c) => [c.id as string, (c.descricao as string | null) ?? null]));
    for (const c of f.camadas) {
      m.set(c.id, {
        id: c.id, furoId: f.id, codigo: f.codigo, km: f.km, profDe: c.profDe, profAte: c.profAte,
        descricao: descr.get(c.id) ?? null, unidadeId: c.unidadeId, lente: c.lente,
      });
    }
  }
  return m;
}

type Valor = { unidadeId: string | null; lente: boolean };

/** Erros e avisos do último salvamento (por camada, já com código e intervalo). */
export interface ResultadoAjuste {
  erros: string[];
  avisos: string[];
}

const igual = (v: Valor, c: CamadaInfo) => v.unidadeId === c.unidadeId && v.lente === c.lente;

const intervalo = (c: CamadaInfo) => `${metros(c.profDe)}–${metros(c.profAte)} m`;

export function CamadaAjusteForm({
  camadas,
  unidades,
  resultado,
  onResultado,
  onSalvo,
  legenda,
}: {
  camadas: CamadaInfo[];
  unidades: SondagemUnidadeRow[];
  /** Resultado do último salvamento, guardado pelo pai (sobrevive ao refresh). */
  resultado: ResultadoAjuste | null;
  onResultado: (r: ResultadoAjuste | null) => void;
  /** Chamado quando tudo foi gravado sem erro nem aviso a ler. */
  onSalvo?: () => void;
  legenda?: string;
}) {
  const router = useRouter();
  // Só as tentativas do usuário; o resto vem do servidor a cada render.
  const [edicoes, setEdicoes] = useState<Record<string, Valor>>({});
  const [salvando, setSalvando] = useState(false);

  // Servidor alcançou a tentativa (refresh depois de gravar): a edição deixa de existir.
  useEffect(() => {
    setEdicoes((atual) => {
      const restantes = Object.entries(atual).filter(([id, v]) => {
        const c = camadas.find((x) => x.id === id);
        return c !== undefined && !igual(v, c);
      });
      return restantes.length === Object.keys(atual).length ? atual : Object.fromEntries(restantes);
    });
  }, [camadas]);

  const valor = (c: CamadaInfo): Valor => edicoes[c.id] ?? { unidadeId: c.unidadeId, lente: c.lente };
  const alteradas = camadas.filter((c) => !igual(valor(c), c));

  const mudar = (c: CamadaInfo, patch: Partial<Valor>) =>
    setEdicoes((atual) => ({ ...atual, [c.id]: { ...(atual[c.id] ?? { unidadeId: c.unidadeId, lente: c.lente }), ...patch } }));

  async function salvar() {
    setSalvando(true);
    onResultado(null);
    const erros: string[] = [];
    const avisos = new Set<string>();
    let gravou = false;
    for (const c of alteradas) {
      const v = valor(c);
      try {
        const r = await ajustarCamadaAction(c.id, { unidade_id: v.unidadeId, lente: v.lente });
        if (r.ok) {
          gravou = true;
          r.avisos?.forEach((a) => avisos.add(`${c.codigo}: ${a}`));
        } else erros.push(`${c.codigo} ${intervalo(c)}: ${r.error ?? "falha ao salvar."}`);
      } catch {
        erros.push(`${c.codigo} ${intervalo(c)}: falha de conexão. Tente de novo.`);
      }
    }
    setSalvando(false);
    const r = { erros, avisos: Array.from(avisos) };
    onResultado(r.erros.length || r.avisos.length ? r : null);
    if (gravou) router.refresh();
    if (gravou && !r.erros.length && !r.avisos.length) onSalvo?.();
  }

  const ordenadas = [...unidades].sort((a, b) => a.ordem - b.ordem);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-app-label">
          {legenda && <caption className="sr-only">{legenda}</caption>}
          <thead>
            <tr className="border-b border-data text-left text-lichen">
              <th scope="col" className="py-1.5 pr-3 font-medium">Furo</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Profundidade</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Descrição</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Unidade geotécnica</th>
              <th scope="col" className="py-1.5 font-medium">Lente</th>
            </tr>
          </thead>
          <tbody>
            {camadas.map((c) => {
              const v = valor(c);
              const nome = `camada ${c.codigo} ${intervalo(c)}`;
              const mudou = !igual(v, c);
              return (
                <tr key={c.id} className="border-b border-data align-middle" data-alterada={mudou || undefined}>
                  <td className="py-1.5 pr-3 font-mono tnum text-forest-ink whitespace-nowrap">
                    {c.codigo}
                    <span className="block text-lichen">{formatKm(c.km)}</span>
                  </td>
                  <td className="py-1.5 pr-3 font-mono tnum text-forest-ink whitespace-nowrap">{intervalo(c)}</td>
                  <td className="py-1.5 pr-3 text-forest-ink max-w-[220px]">
                    <span className="line-clamp-2">{c.descricao ?? "—"}</span>
                  </td>
                  <td className="py-1.5 pr-3">
                    <select
                      aria-label={`Unidade da ${nome}`}
                      value={v.unidadeId ?? ""}
                      onChange={(e) => mudar(c, { unidadeId: e.target.value || null })}
                      disabled={salvando}
                      className={`${inputCls(false)} min-h-[44px] min-w-[170px] disabled:opacity-60`}
                    >
                      <option value="">Não classificada</option>
                      {ordenadas.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5">
                    <label className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center">
                      <input
                        type="checkbox"
                        aria-label={`Lente — ${nome}`}
                        checked={v.lente}
                        onChange={(e) => mudar(c, { lente: e.target.checked })}
                        disabled={salvando}
                        className="h-4 w-4 accent-forest-ink"
                      />
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {resultado && resultado.erros.length > 0 && (
        <ul role="alert" className="rounded-input border border-status-block-text/30 bg-status-block-bg px-3 py-2 text-app-label text-status-block-text list-disc pl-6">
          {resultado.erros.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {resultado && resultado.avisos.length > 0 && (
        <ul role="status" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text list-disc pl-6">
          {resultado.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-end gap-3">
        <span className="text-app-label text-lichen" aria-live="polite">
          {alteradas.length > 0 && !salvando
            ? `${alteradas.length} camada${alteradas.length === 1 ? "" : "s"} alterada${alteradas.length === 1 ? "" : "s"}`
            : ""}
        </span>
        <button
          type="button"
          onClick={salvar}
          disabled={alteradas.length === 0 || salvando}
          aria-busy={salvando}
          className="btn btn-fill btn-sm min-h-[44px] disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
        >
          <SalvarIcon width={20} height={20} />
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </div>
  );
}

/** Popover ancorado no ponto clicado do polígono (coordenadas do quadro do desenho). */
export function CamadaEditor({
  aberto,
  ancora,
  titulo,
  camadas,
  unidades,
  resultado,
  onResultado,
  onFechar,
}: {
  aberto: boolean;
  ancora: { x: number; y: number };
  titulo: string;
  camadas: CamadaInfo[];
  unidades: SondagemUnidadeRow[];
  resultado: ResultadoAjuste | null;
  onResultado: (r: ResultadoAjuste | null) => void;
  onFechar: () => void;
}) {
  return (
    <Popover.Root open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <Popover.Anchor asChild>
        <span aria-hidden className="pointer-events-none absolute h-px w-px" style={{ left: ancora.x, top: ancora.y }} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          aria-label={`Ajustar correlação — ${titulo}`}
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="w-[min(640px,calc(100vw-24px))] rounded-card bg-paper p-4 elev-lattice focus-visible:outline-hidden"
        >
          <div className="mb-2 flex items-start justify-between gap-3">
            <div>
              <p className="font-display text-app-card text-forest-ink">{titulo}</p>
              <p className="text-app-label text-lichen">
                Corrija a unidade ou marque como lente; o perfil se recalcula ao salvar.
              </p>
            </div>
            <Popover.Close className="btn btn-outline btn-sm min-h-[44px]">Fechar</Popover.Close>
          </div>
          <CamadaAjusteForm
            camadas={camadas}
            unidades={unidades}
            resultado={resultado}
            onResultado={onResultado}
            onSalvo={onFechar}
            legenda={titulo}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
