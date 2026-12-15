"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { MalhaPreviewMapa } from "./MalhaPreviewMapa";
import { COR_UNICA, paletaDosLotes } from "./cores";
import {
  lerArquivoMalha,
  extrairPlacemarks,
  type PlacemarkBruto,
} from "@/lib/domain/malha/kml";
import { normalizarCandidatasObras, type ResultadoCandidatas } from "@/lib/domain/malha/obras";
import { TIPOS_OBRA, tipoObraPorChave, tipoObraPorRotuloArquivo } from "@/lib/domain/malha/tipos_obra";
import type { MarcoParticao } from "@/lib/malha/queries";
import { formatKmRange } from "@/lib/trecho/format";
import { inputClsData } from "@/components/ui/inputCls";

/**
 * Importação das obras do KMZ PER (T-169 f6). Mesmo motor de leitura do KMZ
 * de malha (§8), perfil de campos §6.2: 1 placemark = 1 candidata com 1
 * faixa; o tipo vem do nome do arquivo (`ObrasPER_<Tipo>_…`), pré-selecionado
 * e editável; o usuário marca candidatas e as JUNTA numa obra só (§6.2).
 *
 * Diferente da malha, a gravação NÃO é idempotente — o aviso fica visível
 * na prévia e a rota tem rate limit baixo de propósito.
 */

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text";

type Estado =
  | { fase: "inicial" }
  | { fase: "lendo"; nomeArquivo: string }
  | {
      fase: "previa";
      nomeArquivo: string;
      placemarks: PlacemarkBruto[];
      tipoChave: string;
      resultado: ResultadoCandidatas;
      /** Cada grupo vira UMA obra; os elementos são índices em resultado.candidatas. */
      grupos: number[][];
      lotesPorGrupo: (string | null)[];
    }
  | { fase: "enviando"; enviadas: number; total: number }
  | { fase: "concluido"; gravadas: number; divididas: number; pedacos: number; aviso?: string }
  | { fase: "erro"; mensagem: string };

export function ImportarObrasPer({
  projetoId,
  lotes,
  marcos,
}: {
  projetoId: string;
  lotes: { id: string; codigo: string }[];
  marcos: MarcoParticao[];
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });
  const [selecionadas, setSelecionadas] = useState<ReadonlySet<number>>(new Set());

  const tipoChave = estado.fase === "previa" ? estado.tipoChave : "";

  /** Cada candidata nasce sozinha; "juntar" funde as marcadas num grupo novo. */
  function gruposIniciais(n: number): number[][] {
    return Array.from({ length: n }, (_, i) => [i]);
  }

  async function lerArquivo(arquivo: File) {
    setEstado({ fase: "lendo", nomeArquivo: arquivo.name });
    setSelecionadas(new Set());
    try {
      const kml = await lerArquivoMalha(await arquivo.arrayBuffer(), arquivo.name);
      const placemarks = extrairPlacemarks(kml);
      const tipo = tipoObraPorRotuloArquivo(arquivo.name) ?? TIPOS_OBRA[0];
      const resultado = normalizarCandidatasObras(placemarks, tipo);
      setEstado({
        fase: "previa",
        nomeArquivo: arquivo.name,
        placemarks,
        tipoChave: tipo.chave,
        resultado,
        grupos: gruposIniciais(resultado.candidatas.length),
        lotesPorGrupo: Array.from({ length: resultado.candidatas.length }, () => null),
      });
    } catch (err) {
      setEstado({ fase: "erro", mensagem: err instanceof Error ? err.message : "Falha ao ler o arquivo." });
    }
  }

  function trocarTipo(chave: string) {
    if (estado.fase !== "previa") return;
    const tipo = tipoObraPorChave(chave);
    if (!tipo) return;
    const resultado = normalizarCandidatasObras(estado.placemarks, tipo);
    setEstado({
      ...estado,
      tipoChave: chave,
      resultado,
      // Os grupos apontam para índices de candidatas — com o perfil novo o
      // total pode mudar (linhas que passam a errar), então recomeça.
      grupos: gruposIniciais(resultado.candidatas.length),
      lotesPorGrupo: Array.from({ length: resultado.candidatas.length }, () => null),
    });
    setSelecionadas(new Set());
  }

  function juntarSelecionadas() {
    if (estado.fase !== "previa" || selecionadas.size < 2) return;
    const idx = [...selecionadas].sort((a, b) => a - b);
    const outros = estado.grupos
      .map((g) => g.filter((i) => !selecionadas.has(i)))
      .filter((g) => g.length > 0);
    const grupos = [...outros, idx];
    setEstado({
      ...estado,
      grupos,
      lotesPorGrupo: [...estado.lotesPorGrupo.filter((_, i) => i < outros.length), null],
    });
    setSelecionadas(new Set());
  }

  function separar(indice: number) {
    if (estado.fase !== "previa") return;
    const grupoAtual = estado.grupos.findIndex((g) => g.includes(indice));
    if (grupoAtual === -1 || estado.grupos[grupoAtual].length === 1) return;
    const grupos = estado.grupos
      .map((g, i) => (i === grupoAtual ? g.filter((x) => x !== indice) : g))
      .filter((g) => g.length > 0);
    setEstado({
      ...estado,
      grupos: [...grupos, [indice]],
      lotesPorGrupo: [...estado.lotesPorGrupo.filter((_, i) => i < grupos.length), null],
    });
  }

  function definirLote(grupoIdx: number, loteId: string) {
    if (estado.fase !== "previa") return;
    const lotesPorGrupo = [...estado.lotesPorGrupo];
    lotesPorGrupo[grupoIdx] = loteId || null;
    setEstado({ ...estado, lotesPorGrupo });
  }

  async function gravar() {
    if (estado.fase !== "previa") return;
    const tipo = tipoObraPorChave(estado.tipoChave);
    if (!tipo) return;
    const obras = estado.grupos.flatMap((grupo, grupoIdx) =>
      grupo.map((i) => {
        const c = estado.resultado.candidatas[i];
        return {
          linha: c.linha,
          nome: c.nome,
          tipo: tipo.chave,
          rodovia: c.rodovia,
          km_inicial: c.km_inicial,
          km_final: c.km_final,
          sentido: c.sentido,
          ano_concessao: c.ano_concessao,
          origem_per: c.origem_per,
          grupo: grupoIdx,
          lote_id: estado.lotesPorGrupo[grupoIdx],
        };
      })
    );
    setEstado({ fase: "enviando", enviadas: 0, total: obras.length });
    try {
      const res = await fetch(`/api/malha/${projetoId}/importar-obras`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ obras }),
      });
      const corpo = (await res.json().catch(() => ({}))) as {
        gravadas?: number;
        divididas?: number;
        pedacos?: number;
        aviso?: string;
        error?: string;
      };
      if (!res.ok) {
        setEstado({ fase: "erro", mensagem: corpo.error ?? `Falha ao importar (HTTP ${res.status}).` });
        return;
      }
      setEstado({
        fase: "concluido",
        gravadas: corpo.gravadas ?? 0,
        divididas: corpo.divididas ?? 0,
        pedacos: corpo.pedacos ?? 0,
        aviso: corpo.aviso,
      });
      router.refresh();
    } catch (err) {
      if (avisarSeSessaoExpirada(err)) return;
      setEstado({ fase: "erro", mensagem: "Falha de rede ao importar." });
    }
  }

  const paleta = useMemo(
    () =>
      estado.fase === "previa"
        ? paletaDosLotes(estado.grupos.map((_, i) => `g${i}`))
        : {},
    [estado]
  );

  /** Marcos cobertos por alguma candidata, coloridos pelo grupo. */
  const pontos = useMemo(() => {
    if (estado.fase !== "previa") return [];
    const tipo = tipoObraPorChave(estado.tipoChave);
    if (!tipo) return [];
    const faixaPorGrupo = estado.grupos.map((grupo) =>
      grupo.map((i) => estado.resultado.candidatas[i])
    );
    return marcos
      .map((m) => {
        const grupoIdx = faixaPorGrupo.findIndex((candidatas) =>
          candidatas.some(
            (c) =>
              c.rodovia === m.rodovia &&
              m.km >= c.km_inicial &&
              (m.km < c.km_final || m.km === c.km_final)
          )
        );
        return grupoIdx === -1
          ? null
          : { lon: m.lon, lat: m.lat, grupo: `g${grupoIdx}` };
      })
      .filter((p): p is { lon: number; lat: number; grupo: string } => p !== null);
  }, [estado, marcos]);

  return (
    <section className="rounded-card bg-paper elev-lattice p-5" aria-labelledby="importar-obras-titulo">
      <h2 id="importar-obras-titulo" className="font-display text-app-h2 text-forest-ink">
        Importar obras do KMZ PER
      </h2>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Um placemark vira uma obra candidata com sua faixa. Antes de gravar, você marca as
        candidatas que pertencem à mesma obra e confirma. Não usa coordenada: só rodovia e km.
      </p>

      {estado.fase === "inicial" || estado.fase === "erro" || estado.fase === "concluido" ? (
        <div className="mt-3">
          <input
            type="file"
            accept=".kmz,.kml"
            aria-label="Arquivo .kmz ou .kml do PER"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void lerArquivo(f);
              e.target.value = "";
            }}
            data-testid="importar-obras-arquivo"
          />
          {estado.fase === "erro" && (
            <p className={errorCls + " mt-2"} role="alert">
              {estado.mensagem}
            </p>
          )}
          {estado.fase === "concluido" && (
            <p className="mt-2 text-app-body text-status-ok-text" role="status" data-testid="importar-obras-concluido">
              {estado.gravadas === 1 ? "1 obra importada." : `${estado.gravadas} obras importadas.`}
            </p>
          )}
          {estado.fase === "concluido" && estado.divididas > 0 && (
            <p className="mt-1 text-app-body text-lichen" role="status" data-testid="importar-obras-divisao">
              {estado.divididas === 1
                ? `1 obra atravessava trechos homogêneos e foi dividida em ${estado.pedacos}.`
                : `${estado.divididas} obras atravessavam trechos homogêneos e foram divididas em ${estado.pedacos}.`}
            </p>
          )}
          {estado.fase === "concluido" && estado.aviso && (
            <p className={errorCls + " mt-1"} role="alert">
              {estado.aviso}
            </p>
          )}
        </div>
      ) : null}

      {estado.fase === "lendo" && (
        <p className="mt-3 text-app-body text-lichen" role="status">
          Lendo {estado.nomeArquivo}…
        </p>
      )}

      {estado.fase === "enviando" && (
        <p className="mt-3 text-app-body text-lichen" role="status" data-testid="importar-obras-enviando">
          Importando {estado.total} {estado.total === 1 ? "obra" : "obras"}…
        </p>
      )}

      {estado.fase === "previa" && (
        <div className="mt-4" data-testid="importar-obras-previa">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className={labelCls}>Tipo das obras do arquivo</span>
              <select
                className={inputClsData}
                value={tipoChave}
                onChange={(e) => trocarTipo(e.target.value)}
                data-testid="importar-obras-tipo"
              >
                {TIPOS_OBRA.map((t) => (
                  <option key={t.chave} value={t.chave}>
                    {t.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-sm"
              disabled={selecionadas.size < 2}
              onClick={juntarSelecionadas}
              data-testid="importar-obras-juntar"
            >
              Juntar {selecionadas.size || ""} selecionadas em 1 obra
            </button>
          </div>

          <ul className="mt-2 grid gap-2 sm:grid-cols-2" data-testid="importar-obras-grupos">
            {estado.grupos.map((grupo, gi) => {
              const obras = grupo.map((i) => estado.resultado.candidatas[i]);
              return (
                <li key={gi} className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: paleta[`g${gi}`] ?? COR_UNICA }} />
                    <span className="text-app-label font-medium text-forest-ink">
                      {obras[0].nome}
                      {obras.length > 1 && ` (+${obras.length - 1})`}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <select
                      className="rounded-input border border-data px-2 py-1 text-app-label"
                      value={estado.lotesPorGrupo[gi] ?? ""}
                      onChange={(e) => definirLote(gi, e.target.value)}
                      aria-label={`Lote da obra ${obras[0].nome}`}
                    >
                      <option value="">Sem lote</option>
                      {lotes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.codigo}
                        </option>
                      ))}
                    </select>
                    {obras.length > 1 && (
                      <button
                        type="button"
                        className="text-app-label underline text-lichen"
                        onClick={() => separar(grupo[grupo.length - 1])}
                      >
                        separar última
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {estado.resultado.relatorio.length > 0 && (
            <div className="mt-3 text-app-label text-status-warn-text" data-testid="importar-obras-relatorio">
              {estado.resultado.relatorio.filter((i) => i.nivel === "erro").length} linha(s) com erro —
              veja abaixo; as demais estão prontas.
            </div>
          )}

          <div className="mt-3 max-h-[320px] overflow-auto rounded-card border border-data">
            <table className="w-full min-w-[560px] border-collapse" data-testid="importar-obras-tabela">
              <thead className="sticky top-0 bg-paper">
                <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
                  <th className="px-2 py-1.5">ok?</th>
                  <th className="px-2 py-1.5">Linha</th>
                  <th className="px-2 py-1.5">Nome</th>
                  <th className="px-2 py-1.5">Rodovia</th>
                  <th className="px-2 py-1.5">Trecho</th>
                </tr>
              </thead>
              <tbody>
                {estado.resultado.candidatas.map((c, i) => {
                  const marcada = selecionadas.has(i);
                  return (
                    <tr key={c.linha} className={`data-border ${marcada ? "bg-[rgba(0,31,31,0.04)]" : ""}`}>
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          checked={marcada}
                          onChange={(e) => {
                            const next = new Set(selecionadas);
                            if (e.target.checked) next.add(i);
                            else next.delete(i);
                            setSelecionadas(next);
                          }}
                          aria-label={`Selecionar ${c.nome}`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-app-cell tnum">{c.linha}</td>
                      <td className="px-2 py-1.5 text-app-cell">{c.nome}</td>
                      <td className="px-2 py-1.5 text-app-cell">{c.rodovia}</td>
                      <td className="px-2 py-1.5 text-app-cell font-mono">
                        {formatKmRange(c.km_inicial, c.km_final)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {estado.resultado.relatorio.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-app-label">
              {estado.resultado.relatorio.slice(0, 100).map((item, i) => (
                <li key={`${item.linha}-${i}`} className={item.nivel === "erro" ? "text-status-block-text" : "text-status-warn-text"}>
                  linha {item.linha} · {item.nome || "(sem nome)"} — {item.mensagem}
                </li>
              ))}
            </ul>
          )}

          {pontos.length > 0 && <div className="mt-3"><MalhaPreviewMapa pontos={pontos} height={280} /></div>}

          <p className="mt-3 text-app-label text-status-warn-text">
            Gravar cria as {estado.grupos.length} obra(s) acima — reimportar o MESMO arquivo duplica.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="btn btn-fill btn-sm"
              disabled={estado.resultado.candidatas.length === 0}
              onClick={() => void gravar()}
              data-testid="importar-obras-gravar"
            >
              Importar {estado.grupos.length} obra(s)
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setEstado({ fase: "inicial" })}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
