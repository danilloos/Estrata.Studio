"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatDate, formatDecimal, formatKm } from "@/lib/domain/format";
import { textoAlternativoPerfil, textoCbr } from "@/lib/domain/sondagem/resumo";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { TIPO_ROTULO } from "@/lib/sondagem/status";
import type { ResumoFuro } from "@/lib/sondagem/schema";
import { escalaCompacta } from "./escalaCompacta";
import { PerfilIndividual } from "./PerfilIndividual";
import { TentarDeNovoIcon } from "@/components/icons/acao";
import { useResumoFuro } from "./useResumoFuro";

/**
 * Conteúdo do balão do furo nos três mapas (T-281, DECISÃO-127/128): perfil por
 * camadas + resumo + CBR do subleito. Só o conteúdo: a casca é `BalaoFixo`.
 */

const SEM_VALOR = "—";
const LARGURA_PERFIL_PX = 240;
const PREFIXO_CBR = "CBR do subleito: ";

/** Dados leves que o chamador já tem; o cabeçalho aparece antes da leitura terminar. */
export interface PreviaFuro {
  codigo: string;
  tipo?: TipoSondagem;
}

export interface CartaoFuroProps {
  id: string;
  /** Balão fixado: lê na hora e mostra "Fechar". */
  fixado: boolean;
  onFechar?: () => void;
  previa?: PreviaFuro;
  /** Linha extra no pé do cartão (ex.: dica de Shift+clique). */
  rodape?: ReactNode;
}

function rodoviaKm(rodovia: string | null, km: number | null): string {
  if (km === null) return rodovia ? `${rodovia} · fora da malha` : "Fora da malha";
  return `${rodovia ?? ""} · ${formatKm(km)}`.trim();
}

function textoNa(na: ResumoFuro["na"]): string {
  if (!na) return "sem leitura";
  if (na.naoEncontrado || na.profM === null) return "não encontrado";
  return `${formatDecimal(na.profM, 2)} m`;
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-30 shrink-0 text-app-label text-lichen">{rotulo}</dt>
      <dd className="min-w-0 text-app-label text-forest-ink">{children}</dd>
    </div>
  );
}

function Esqueleto() {
  return (
    <div className="mt-2 space-y-2" data-testid="cartao-furo-carregando" aria-busy="true">
      <Skeleton className="h-3 w-3/4 motion-reduce:animate-none" />
      <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
      <Skeleton className="h-3 w-1/2 motion-reduce:animate-none" />
      <Skeleton className="h-32 w-full motion-reduce:animate-none" />
    </div>
  );
}

export function CartaoFuro({ id, fixado, onFechar, previa, rodape }: CartaoFuroProps) {
  const { estado, resumo, tentarDeNovo } = useResumoFuro(id, { imediato: fixado });
  const codigo = resumo?.codigo ?? previa?.codigo;
  const tipo = resumo?.tipo ?? previa?.tipo;

  return (
    <div className="space-y-2">
      <div>
        {codigo ? (
          <div className="font-mono text-app-card font-bold text-forest-ink">{codigo}</div>
        ) : (
          <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
        )}
        {tipo && <div className="text-app-label text-lichen">{TIPO_ROTULO[tipo]}</div>}
      </div>

      {estado === "erro" && (
        <div className="space-y-1">
          <p className="text-app-label text-forest-ink">Não foi possível carregar o perfil.</p>
          <button type="button" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap" onClick={tentarDeNovo}>
            <TentarDeNovoIcon width={20} height={20} />
            Tentar de novo
          </button>
        </div>
      )}

      {(estado === "carregando" || estado === "ocioso") && <Esqueleto />}

      {estado === "ok" && resumo && (
        <>
          <dl className="space-y-0.5">
            <Dado rotulo="Rodovia · km">
              <span className="font-mono">{rodoviaKm(resumo.rodovia, resumo.km)}</span>
            </Dado>
            <Dado rotulo="Profundidade">
              <span className="font-mono">{formatDecimal(resumo.profundidadeM, 2)} m</span>
            </Dado>
            <Dado rotulo="Data">{formatDate(resumo.data) ?? SEM_VALOR}</Dado>
            <Dado rotulo="Executora">{resumo.executora ?? SEM_VALOR}</Dado>
            <Dado rotulo="Camadas">
              <span className="font-mono">{resumo.nCamadas}</span>
            </Dado>
            <Dado rotulo="Nível d'água">{textoNa(resumo.na)}</Dado>
            <Dado rotulo="CBR do subleito">{textoCbr(resumo.cbr).replace(PREFIXO_CBR, "")}</Dado>
          </dl>
          <div
            className="max-h-[260px] overflow-y-auto rounded-sm border border-data bg-paper"
            tabIndex={0}
            aria-label="Perfil do furo (rolável)"
          >
            <PerfilIndividual
              sondagem={resumo.detalhe}
              unidades={resumo.unidades}
              compacto
              larguraPx={LARGURA_PERFIL_PX}
              pxPorMetro={escalaCompacta(resumo.profundidadeM)}
              rotuloAcessivel={textoAlternativoPerfil({
                codigo: resumo.codigo,
                nCamadas: resumo.nCamadas,
                profundidadeM: resumo.profundidadeM,
              })}
            />
          </div>
        </>
      )}

      {/* Preso ao pé do balão rolável: "Fechar" fica sempre à mão (T-281 Z2, D2). */}
      <div className="sticky bottom-0 -mx-3 -mb-3 flex flex-wrap gap-2 bg-paper px-3 pb-3 pt-1">
        <Link href={`/sondagens/${encodeURIComponent(id)}`} className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center">
          Abrir sondagem
        </Link>
        {fixado && onFechar && (
          <button type="button" className="btn btn-outline btn-sm min-h-[44px]" onClick={onFechar}>
            Fechar
          </button>
        )}
      </div>
      {rodape && <div className="text-app-label text-stone">{rodape}</div>}
    </div>
  );
}
