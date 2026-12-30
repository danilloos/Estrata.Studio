"use client";

import {
  ROTULO_BAIXAR_TOPOGRAFIA,
  csvTopografia,
  nomeArquivoTopografia,
  resumoACada100m,
} from "@/lib/cadastro/greide/topografia_resumo";
import { TIPO_OBRA_ARTE_ROTULO, type TipoObraArte } from "@/lib/cadastro/status";
import { linhasDaTabela, type ObraIntervalo, type PontoProjetoIntervalo, type PontoTerrenoIntervalo } from "@/lib/domain/cadastro/perfil_intervalo";
import { obraNoKm } from "@/lib/domain/cadastro/perfil_obras";
import { formatDecimal } from "@/lib/domain/format";

const th = "sticky top-0 whitespace-nowrap bg-paper py-1.5 pr-4 text-app-eyebrow font-mono text-lichen text-right";
const td = "py-1.5 pr-4 text-app-cell font-mono tabular-nums";
const LEITURA = { corte: "Corte", aterro: "Aterro", "no greide": "No greide" } as const;

/** Baixa o texto como arquivo, gerado no navegador. */
function baixar(nome: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

/** CSV do intervalo: um bloco por trecho SNV, com o km SNV e a cota como gravados; um só BOM e um só cabeçalho. */
function csvDoIntervalo(terreno: PontoTerrenoIntervalo[]): string {
  const trechos = [...new Set(terreno.map((p) => p.trecho))];
  return trechos
    .map((t, i) => {
      const csv = csvTopografia(
        t,
        terreno.filter((p) => p.trecho === t).map((p) => ({ km: p.kmSnv, cota: p.cota }))
      );
      return i === 0 ? csv : csv.slice(csv.indexOf("\r\n") + 2);
    })
    .join("");
}

/**
 * Terreno primitivo do intervalo em resumo (um ponto a cada 100 m) e botão para baixar a planilha completa. Com projeto a
 * executar na tela, ganha as colunas Projeto, Diferença e a leitura (corte se o terreno está acima do projeto, aterro se abaixo).
 * Cota na tela com 2 casas; o CSV mantém o valor gravado.
 */
export function PerfilTopografiaTabela({
  de,
  ate,
  terreno,
  projeto,
  mostrarProjeto,
  obras = [],
  semPlanilha = false,
}: {
  de: number;
  ate: number;
  terreno: PontoTerrenoIntervalo[];
  projeto: PontoProjetoIntervalo[];
  mostrarProjeto: boolean;
  /** Ponte e viaduto marcam a linha que cai sobre eles (tipo e nome). */
  obras?: ObraIntervalo[];
  /** Terreno da superfície carregada: a planilha por trecho SNV (formato da topografia) não se aplica, então o botão some. */
  semPlanilha?: boolean;
}) {
  if (terreno.length === 0) return null;
  const resumo = resumoACada100m(terreno, de, ate);
  const comProjeto = mostrarProjeto && projeto.length >= 2;
  const linhas = linhasDaTabela(resumo, comProjeto ? projeto : []).map((l) => ({ ...l, obra: obraNoKm(l.km, obras) }));
  const total = terreno.length;
  const trechos = new Set(terreno.map((p) => p.trecho));
  const arquivo = trechos.size === 1 ? nomeArquivoTopografia([...trechos][0]) : nomeArquivoTopografia(`marcos-${de}-a-${ate}`);
  return (
    <section className="mt-6" aria-label="Topografia do intervalo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-app-label text-lichen" data-testid="legenda-topografia">
          {semPlanilha
            ? `Terreno medido, em resumo: um ponto a cada 100 m. O intervalo tem ${total} ${total === 1 ? "ponto" : "pontos"} com medida.`
            : `Terreno primitivo, em resumo: um ponto a cada 100 m. O intervalo tem ${total} ${total === 1 ? "ponto" : "pontos"} no total; baixe a planilha para ver todos.`}
        </p>
        {!semPlanilha && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => baixar(arquivo, csvDoIntervalo(terreno))}>
            {ROTULO_BAIXAR_TOPOGRAFIA}
          </button>
        )}
      </div>
      <div className="mt-3 max-h-64 max-w-full overflow-auto">
        <table className="w-auto border-collapse text-right" aria-label="Topografia do intervalo (resumo a cada 100 m)">
          <thead>
            <tr>
              <th scope="col" className={th}>Km</th>
              <th scope="col" className={th}>Terreno (m)</th>
              {comProjeto && (
                <>
                  <th scope="col" className={th}>Projeto (m)</th>
                  <th scope="col" className={th}>Diferença (m)</th>
                  <th scope="col" className={th}>Leitura</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.km} className="data-border">
                <td className={td}>{formatDecimal(l.km, 3)}</td>
                <td className={td}>
                  {l.obra && (
                    <>
                      <span className="mr-2 font-sans text-app-label font-semibold text-forest-ink">{TIPO_OBRA_ARTE_ROTULO[l.obra.tipo as TipoObraArte]}</span>
                      {l.obra.nome && (
                        <span className="mr-2 inline-block max-w-[16ch] truncate align-bottom font-sans text-app-label text-lichen" title={l.obra.nome}>
                          {l.obra.nome}
                        </span>
                      )}
                    </>
                  )}
                  {formatDecimal(l.terreno, 2)}
                </td>
                {comProjeto && (
                  <>
                    <td className={td}>{l.projeto === null ? "—" : formatDecimal(l.projeto, 2)}</td>
                    <td className={td}>{l.diferenca === null ? "—" : formatDecimal(Math.abs(l.diferenca), 2)}</td>
                    <td className={td}>{l.leitura === null ? "—" : LEITURA[l.leitura]}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
