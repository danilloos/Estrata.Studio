"use client";

import { useState } from "react";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import { LIMITE_KM_CONSULTA, intervaloDoTh, type OpcaoTh } from "@/lib/domain/cadastro/perfil_intervalo";

/**
 * Filtros do perfil da rodovia: rodovia (só quando há mais de uma), zona, trecho homogêneo, "Do marco km" e "Até o marco km".
 * Formulário GET: o filtro vai no URL e o link é compartilhável. Escolher um trecho homogêneo preenche os dois km com a faixa
 * dele; escolher a zona só estreita a lista de trechos. Os campos ficam numa grade que aceita mais colunas; o código do trecho
 * SNV, a zona e o trecho homogêneo do intervalo são só texto.
 */
export interface PerfilFiltrosProps {
  concessaoId: string;
  /** Eixos principais em uso; o seletor de rodovia só aparece com mais de um. */
  eixos: { id: string; codigo: string; rodovia: string; uf: string }[];
  eixoId: string;
  de: { texto?: string; valor?: number };
  ate: { texto?: string; valor?: number };
  erro?: string | null;
  /** Trechos SNV que o intervalo toca, só como informação. */
  trechosSnv?: string[];
  /** Zonas que existem nos marcos; sem nenhuma, os dois seletores não aparecem. */
  zonas?: string[];
  /** Trechos homogêneos que existem nos marcos. */
  ths?: OpcaoTh[];
  zonaSel?: string;
  thSel?: string;
  /** Zonas e trechos homogêneos do intervalo mostrado, só como informação. */
  zonasNoIntervalo?: string[];
  thsNoIntervalo?: string[];
}

const campo =
  "mt-1 w-full min-h-11 rounded-input border border-data px-3 py-2 text-app-body font-mono tabular-nums transition-colors duration-state ease-lattice motion-reduce:transition-none";
const rotulo = "block text-app-label font-medium text-lichen";

const km3 = (v: number) => formatDecimal(v, 3);

export function PerfilFiltros({
  concessaoId,
  eixos,
  eixoId,
  de,
  ate,
  erro,
  trechosSnv,
  zonas = [],
  ths = [],
  zonaSel = "",
  thSel = "",
  zonasNoIntervalo = [],
  thsNoIntervalo = [],
}: PerfilFiltrosProps) {
  const mostrar = (c: { texto?: string; valor?: number }) => c.texto ?? (c.valor === undefined ? "" : formatDecimalAte(c.valor, 3));
  const [zona, setZona] = useState(zonaSel);
  const [th, setTh] = useState(thSel);
  const [kmDe, setKmDe] = useState(mostrar(de));
  const [kmAte, setKmAte] = useState(mostrar(ate));
  const [cortado, setCortado] = useState(false);

  const thsVisiveis = zona === "" ? ths : ths.filter((t) => t.zona === zona);
  const temZonaTh = zonas.length > 0 || ths.length > 0;

  const aoMudarZona = (nova: string) => {
    setZona(nova);
    if (th !== "" && nova !== "" && ths.find((t) => t.codigo === th)?.zona !== nova) {
      setTh("");
      setCortado(false);
    }
  };
  const aoMudarTh = (codigo: string) => {
    setTh(codigo);
    const o = ths.find((t) => t.codigo === codigo);
    if (!o) {
      setCortado(false);
      return;
    }
    const r = intervaloDoTh(o);
    setKmDe(formatDecimalAte(r.de, 3));
    setKmAte(formatDecimalAte(r.ate, 3));
    setCortado(r.cortado);
  };

  return (
    <form method="get" action="/cadastro/perfil" data-testid="perfil-filtros" className="mb-4" noValidate>
      <input type="hidden" name="concessao" value={concessaoId} />
      {eixos.length <= 1 && <input type="hidden" name="eixo" value={eixoId} />}
      <div data-testid="perfil-filtros-grade" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {eixos.length > 1 && (
          <label className="block">
            <span className={rotulo}>Rodovia</span>
            <select name="eixo" defaultValue={eixoId} className={`${campo} font-sans`}>
              {eixos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.rodovia}/{e.uf} · {e.codigo}
                </option>
              ))}
            </select>
          </label>
        )}
        {temZonaTh && (
          <>
            <label className="block">
              <span className={rotulo}>Zona</span>
              <select name="zona" value={zona} onChange={(e) => aoMudarZona(e.target.value)} className={`${campo} font-sans`}>
                <option value="">Todas</option>
                {zonas.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className={rotulo}>Trecho homogêneo</span>
              <select name="th" value={th} onChange={(e) => aoMudarTh(e.target.value)} className={`${campo} font-sans`}>
                <option value="">Todos</option>
                {thsVisiveis.map((t) => (
                  <option key={t.codigo} value={t.codigo}>
                    {t.codigo} · km {km3(t.kmIni)} a {km3(t.kmFim)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="block">
          <span className={rotulo}>Do marco km</span>
          <input
            name="de"
            inputMode="decimal"
            autoComplete="off"
            value={kmDe}
            onChange={(e) => {
              setKmDe(e.target.value);
              setCortado(false);
            }}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? "perfil-filtros-erro" : undefined}
            className={campo}
          />
        </label>
        <label className="block">
          <span className={rotulo}>Até o marco km</span>
          <input
            name="ate"
            inputMode="decimal"
            autoComplete="off"
            value={kmAte}
            onChange={(e) => {
              setKmAte(e.target.value);
              setCortado(false);
            }}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? "perfil-filtros-erro" : undefined}
            className={campo}
          />
        </label>
        <div className="flex items-end">
          <button type="submit" className="btn btn-fill btn-sm min-h-11 w-full sm:w-auto">
            Mostrar perfil
          </button>
        </div>
      </div>
      {erro && (
        <p id="perfil-filtros-erro" role="alert" className="mt-2 text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      {cortado && (
        <p data-testid="perfil-th-cortado" className="mt-2 text-app-label text-lichen">
          Este trecho homogêneo passa de {LIMITE_KM_CONSULTA} km. Foram preenchidos os primeiros {LIMITE_KM_CONSULTA} km.
        </p>
      )}
      <p className="mt-2 text-app-label text-lichen">
        Até {LIMITE_KM_CONSULTA} km por consulta.
        {trechosSnv && trechosSnv.length > 0 && (
          <span data-testid="perfil-trechos-snv" className="ml-2">
            {trechosSnv.length === 1 ? "Trecho SNV" : "Trechos SNV"}: <span className="font-mono">{trechosSnv.join(", ")}</span>
          </span>
        )}
        {zonasNoIntervalo.length > 0 && (
          <span data-testid="perfil-zonas" className="ml-2">
            Zona: <span className="font-mono">{zonasNoIntervalo.join(", ")}</span>
          </span>
        )}
        {thsNoIntervalo.length > 0 && (
          <span data-testid="perfil-ths" className="ml-2">
            Trecho homogêneo: <span className="font-mono">{thsNoIntervalo.join(", ")}</span>
          </span>
        )}
      </p>
    </form>
  );
}
