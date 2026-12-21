"use client";

import type { PontoTerreno } from "@/lib/cadastro/greide/schema";
import {
  ROTULO_BAIXAR_TOPOGRAFIA,
  csvTopografia,
  nomeArquivoTopografia,
  resumoACada100m,
} from "@/lib/cadastro/greide/topografia_resumo";
import { formatDecimal } from "@/lib/domain/format";

const th = "sticky top-0 bg-paper py-1.5 pr-3 text-app-eyebrow font-mono uppercase text-lichen text-right";
const td = "py-1.5 pr-3 text-app-cell font-mono tabular-nums";

/** Baixa o texto como arquivo, gerado no navegador. */
function baixar(nome: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Topografia do trecho aberto em resumo (um ponto a cada 100 m) e botão para baixar a planilha completa.
 * A topografia tem ~50 pontos por km: a tela mostra o resumo, o CSV traz todos.
 */
export function PerfilTopografiaTabela({
  trecho,
  kmIni,
  kmFim,
  topografia,
}: {
  trecho: string;
  kmIni: number;
  kmFim: number;
  topografia: PontoTerreno[];
}) {
  if (topografia.length === 0) return null;
  const resumo = resumoACada100m(topografia, kmIni, kmFim);
  const total = topografia.length;
  return (
    <section className="mt-6" aria-label="Topografia do trecho">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-app-label text-lichen" data-testid="legenda-topografia">
          {`Terreno primitivo, em resumo: um ponto a cada 100 m. O trecho tem ${total} ${total === 1 ? "ponto" : "pontos"} no total; baixe a planilha para ver todos.`}
        </p>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => baixar(nomeArquivoTopografia(trecho), csvTopografia(trecho, topografia))}
        >
          {ROTULO_BAIXAR_TOPOGRAFIA}
        </button>
      </div>
      <div className="mt-3 max-h-64 overflow-auto">
        <table className="w-full border-collapse text-right" aria-label="Topografia do trecho (resumo a cada 100 m)">
          <thead>
            <tr>
              <th scope="col" className={th}>Km</th>
              <th scope="col" className={th}>Cota (m)</th>
            </tr>
          </thead>
          <tbody>
            {resumo.map((p) => (
              <tr key={p.km} className="data-border">
                <td className={td}>{formatDecimal(p.km, 3)}</td>
                <td className={td}>{formatDecimal(p.cota, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
