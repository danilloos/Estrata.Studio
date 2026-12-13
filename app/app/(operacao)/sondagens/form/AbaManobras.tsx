"use client";

import { BotaoLinha, BotaoRemover, ErrosDeLinhas, cabecalhoCls, celulaCls, type Opcao } from "./campos";
import { novaManobra, type ManobraLinha } from "./estado";

/** §Sondagens §3.5 — manobras de sondagem rotativa (AGS4 CORE, DNER-PRO 102/97). */

const DIAMETROS: Opcao[] = ["NX", "HX", "BX", "HQ", "NQ"].map((v) => ({ valor: v, rotulo: v }));
const ALTERACAO: Opcao[] = ["A1", "A2", "A3", "A4"].map((v) => ({ valor: v, rotulo: v }));
const FRATURAMENTO: Opcao[] = ["F1", "F2", "F3", "F4", "F5"].map((v) => ({ valor: v, rotulo: v }));
const ROTULOS: Record<string, string> = {
  prof_de_m: "De", prof_ate_m: "Até", diametro: "Diâmetro", recuperacao_pct: "Recuperação",
  rqd_pct: "RQD", grau_alteracao: "Alteração", grau_fraturamento: "Fraturamento", observacao: "Observação",
};

type CampoTexto = "prof_de_m" | "prof_ate_m" | "recuperacao_pct" | "rqd_pct" | "observacao";
type CampoSelect = "diametro" | "grau_alteracao" | "grau_fraturamento";

export interface AbaManobrasProps {
  linhas: ManobraLinha[];
  onLinhas: (l: ManobraLinha[]) => void;
  erros: Record<string, string>;
}

export function AbaManobras({ linhas, onLinhas, erros }: AbaManobrasProps) {
  const atualizar = (i: number, patch: Partial<ManobraLinha>) =>
    onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const temErro = (i: number, campo: string) => Boolean(erros[`manobras.${i}.${campo}`]);
  const texto = (i: number, campo: CampoTexto, rotulo: string, numerico = true) => (
    <input
      aria-label={`Manobra ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo]}
      inputMode={numerico ? "decimal" : undefined}
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      className={celulaCls(temErro(i, campo), numerico)}
    />
  );
  const select = (i: number, campo: CampoSelect, rotulo: string, opcoes: Opcao[]) => (
    <select
      aria-label={`Manobra ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo]}
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      className={celulaCls(temErro(i, campo))}
    >
      <option value="">—</option>
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>{o.rotulo}</option>
      ))}
    </select>
  );

  return (
    <div>
      {linhas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-separate border-spacing-x-1 border-spacing-y-1">
            <thead>
              <tr>
                <th scope="col" className={cabecalhoCls("right")}>De (m)</th>
                <th scope="col" className={cabecalhoCls("right")}>Até (m)</th>
                <th scope="col" className={cabecalhoCls()}>Diâmetro</th>
                <th scope="col" className={cabecalhoCls("right")}>Recup. (%)</th>
                <th scope="col" className={cabecalhoCls("right")}>RQD (%)</th>
                <th scope="col" className={cabecalhoCls()}>Alteração</th>
                <th scope="col" className={cabecalhoCls()}>Fraturamento</th>
                <th scope="col" className={cabecalhoCls()}>Observação</th>
                <th scope="col"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave}>
                  <td className="w-20">{texto(i, "prof_de_m", "de (m)")}</td>
                  <td className="w-20">{texto(i, "prof_ate_m", "até (m)")}</td>
                  <td className="w-24">{select(i, "diametro", "diâmetro", DIAMETROS)}</td>
                  <td className="w-20">{texto(i, "recuperacao_pct", "recuperação (%)")}</td>
                  <td className="w-20">{texto(i, "rqd_pct", "RQD (%)")}</td>
                  <td className="w-24">{select(i, "grau_alteracao", "grau de alteração", ALTERACAO)}</td>
                  <td className="w-24">{select(i, "grau_fraturamento", "grau de fraturamento", FRATURAMENTO)}</td>
                  <td className="min-w-[160px]">{texto(i, "observacao", "observação", false)}</td>
                  <td>
                    <BotaoRemover rotulo={`Remover manobra ${i + 1}`} onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrosDeLinhas erros={erros} prefixo="manobras" rotulos={ROTULOS} />
      <BotaoLinha rotulo="+ manobra" onClick={() => onLinhas([...linhas, novaManobra(linhas)])} />
    </div>
  );
}
