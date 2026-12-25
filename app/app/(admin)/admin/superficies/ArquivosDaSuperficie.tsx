"use client";

import { useId, useState } from "react";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import { FUSO_PADRAO, formatDate, formatDecimal, formatTimestamp } from "@/lib/domain/format";
import type { SuperficieFase } from "@/lib/cadastro/superficie/schema";
import { ROTULO_FASE, type ArquivoLinha, type SuperficieLinha } from "@/lib/admin/superficie/schema";
import { AvisoDescarteLocal } from "./AvisoDescarte";
import { DescartarArquivo } from "./DescartarArquivo";

/** Títulos da tabela de arquivos: podem quebrar linha (em 1280 px a tabela cabia mal com tudo em uma linha). */
const TH_ARQ = "text-left px-3 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]";
/** A coluna Ações fica colada à direita no computador: o botão aparece mesmo se a tabela passar da largura. */
const FIXA = "sm:sticky sm:right-0 sm:bg-paper";
const N = (n: number) => formatDecimal(n, 0);
/** Número de colunas da tabela de superfícies: a lista de arquivos ocupa a linha inteira. */
export const COLUNAS_SUPERFICIE = 10;

const STATUS_FASE: Record<SuperficieFase, StatusBadgeStatus> = {
  blocos: "em_andamento",
  ladrilhos: "atencao",
  completo: "concluida",
};

/**
 * Duas linhas no corpo da tabela, logo sob a linha da superfície: o botão que abre e a linha aberta com a lista dos arquivos,
 * que ocupa todas as colunas. Fechada por padrão.
 */
export function ArquivosDaSuperficie({ s, podeDescartar }: { s: SuperficieLinha; podeDescartar: boolean }) {
  const [aberto, setAberto] = useState(false);
  const idLista = `arquivos-${useId()}`;
  const colunas = ["Arquivo", "Data do levantamento", "Fase", "Pontos gravados", "Blocos", "Aberto por", "Aberto em", "Original", ...(podeDescartar ? ["Ações"] : [])];
  return (
    <>
      <tr>
        <td colSpan={COLUNAS_SUPERFICIE} className="p-0">
          <button
            type="button"
            aria-expanded={aberto}
            aria-controls={idLista}
            onClick={() => setAberto((v) => !v)}
            data-testid={`superficie-arquivos-botao-${s.id}`}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-app-cell text-forest-ink hover:bg-hover-row sm:min-h-0"
          >
            <span aria-hidden="true" className="inline-block w-3 text-lichen">{aberto ? "▾" : "▸"}</span>
            Arquivos de {s.nome} (v{s.versao}): {s.arquivos.length}
          </button>
        </td>
      </tr>
      {aberto && (
        <tr id={idLista}>
          <td colSpan={COLUNAS_SUPERFICIE} className="p-0">
            <div data-testid={`superficie-arquivos-${s.id}`} className="border-t border-[rgba(0,31,31,0.08)] sm:overflow-x-auto sm:[contain:inline-size]">
              <AvisoDescarteLocal superficieId={s.id}>
                {s.arquivos.length === 0 ? (
                  <p className="px-4 pb-3 text-app-cell text-lichen">Nenhum arquivo carregado nesta superfície.</p>
                ) : (
                  <table className="w-full border-collapse max-sm:block">
                    <thead className="max-sm:hidden">
                      <tr className="text-lichen">
                        {colunas.map((h) => (
                          <th key={h} className={h === "Ações" ? `${TH_ARQ} ${FIXA}` : TH_ARQ}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="max-sm:block">
                      {s.arquivos.map((a) => (
                        <LinhaArquivo key={a.id} a={a} podeDescartar={podeDescartar} />
                      ))}
                    </tbody>
                  </table>
                )}
              </AvisoDescarteLocal>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Abaixo de `sm` a linha vira cartão: cada célula mostra o rótulo da coluna (`data-label`) ao lado do valor. */
const CEL = "px-3 py-2.5 text-app-cell max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:px-0 max-sm:py-1 max-sm:before:content-[attr(data-label)] max-sm:before:shrink-0 max-sm:before:text-app-label max-sm:before:text-lichen";

function LinhaArquivo({ a, podeDescartar }: { a: ArquivoLinha; podeDescartar: boolean }) {
  return (
    <tr className="data-border border-t-0 max-sm:block max-sm:border-t max-sm:border-[rgba(0,31,31,0.08)] max-sm:px-4 max-sm:py-3">
      <td data-label="Arquivo" className={`${CEL} font-mono text-forest-ink break-all sm:min-w-[11rem] max-sm:text-right`}>{a.nome}</td>
      <td data-label="Data do levantamento" className={`${CEL} tnum sm:whitespace-nowrap`}>{formatDate(a.dtLevantamento) ?? "—"}</td>
      <td data-label="Fase" className={CEL}>
        <StatusBadge status={STATUS_FASE[a.fase]} label={ROTULO_FASE[a.fase]} className="whitespace-normal" />
      </td>
      <td data-label="Pontos gravados" className={`${CEL} tnum sm:whitespace-nowrap`}>
        {N(a.pontosGravados)} de {N(a.pontosEsperados)}
      </td>
      <td data-label="Blocos" className={`${CEL} sm:text-right tnum`}>{N(a.blocosGravados)}</td>
      <td data-label="Aberto por" className={CEL}>{a.abertoPor ?? "—"}</td>
      <td data-label="Aberto em" className={`${CEL} tnum sm:whitespace-nowrap`}>{formatTimestamp(a.criadoEm, FUSO_PADRAO) ?? "—"}</td>
      <td data-label="Original" className={`${CEL} max-sm:text-right`}>
        {a.objetoConferidoEm ? `Conferido em ${formatTimestamp(a.objetoConferidoEm, FUSO_PADRAO)}` : "Não conferido"}
      </td>
      {podeDescartar && (
        <td data-label="Ações" className={`${CEL} ${FIXA} max-sm:justify-end max-sm:pt-2 max-sm:before:hidden`}>
          {a.fase !== "completo" && <DescartarArquivo arquivoId={a.id} nome={a.nome} />}
        </td>
      )}
    </tr>
  );
}
