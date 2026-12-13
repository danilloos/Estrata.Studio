"use client";

import { SEM_ANALISE, type FiltroPontos, type ValoresPermitidos } from "@/lib/domain/obra/pontos";
import { TIPOS_SONDAGEM } from "@/lib/domain/sondagem/nbr6484";
import { ORIGEM_DADO_ROTULO, STATUS_ROTULO, TIPO_ROTULO } from "@/lib/sondagem/status";
import { JAZIDA_CONFIANCAS, JAZIDA_CONFIANCA_LABEL } from "@/lib/jazida/schema";
import { STATUS_TECNICO_LABEL } from "@/lib/domain/jazida_catalogo/nota";
import { ListaMarcar, SecaoFiltro } from "./SecaoFiltro";

export const JAZIDA_STATUS_ROTULO: Record<string, string> = { ...STATUS_TECNICO_LABEL, [SEM_ANALISE]: "Sem análise" };

export const VALORES_PERMITIDOS: ValoresPermitidos = {
  furoTipos: [...TIPOS_SONDAGEM],
  furoStatus: Object.keys(STATUS_ROTULO),
  furoOrigens: Object.keys(ORIGEM_DADO_ROTULO),
  jazidaStatus: Object.keys(JAZIDA_STATUS_ROTULO),
  jazidaConf: [...JAZIDA_CONFIANCAS],
};

const opcoes = (valores: readonly string[], rotulos: Record<string, string>) =>
  valores.map((valor) => ({ valor, rotulo: rotulos[valor] ?? valor }));

export interface FiltrosMateriaisProps {
  filtro: FiltroPontos;
  onChange: (f: FiltroPontos) => void;
}

/** Filtros próprios dos furos e das jazidas/pedreiras (vista de investigação e materiais). */
export function FiltrosMateriais({ filtro, onChange }: FiltrosMateriaisProps) {
  const v = VALORES_PERMITIDOS;
  return (
    <>
      <SecaoFiltro titulo="Furos">
        <ListaMarcar legenda="Tipo de furo" opcoes={opcoes(v.furoTipos, TIPO_ROTULO)} marcados={filtro.furoTipos}
          onChange={(furoTipos) => onChange({ ...filtro, furoTipos })} />
        <ListaMarcar legenda="Estado do registro" opcoes={opcoes(v.furoStatus, STATUS_ROTULO)} marcados={filtro.furoStatus}
          onChange={(furoStatus) => onChange({ ...filtro, furoStatus })} />
        <ListaMarcar legenda="Origem do dado" opcoes={opcoes(v.furoOrigens, ORIGEM_DADO_ROTULO)} marcados={filtro.furoOrigens}
          onChange={(furoOrigens) => onChange({ ...filtro, furoOrigens })} />
      </SecaoFiltro>
      <SecaoFiltro titulo="Jazidas e pedreiras">
        <ListaMarcar legenda="Situação técnica" opcoes={opcoes(v.jazidaStatus, JAZIDA_STATUS_ROTULO)} marcados={filtro.jazidaStatus}
          onChange={(jazidaStatus) => onChange({ ...filtro, jazidaStatus })} />
        <ListaMarcar legenda="Confiança da localização" opcoes={opcoes(v.jazidaConf, JAZIDA_CONFIANCA_LABEL)} marcados={filtro.jazidaConf}
          onChange={(jazidaConf) => onChange({ ...filtro, jazidaConf })} />
      </SecaoFiltro>
      <p className="text-[11.5px] text-lichen">Nenhum marcado = todos.</p>
    </>
  );
}
