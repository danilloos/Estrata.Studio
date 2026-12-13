"use client";

import { lerNumero } from "@/lib/domain/malha/numeros";
import { formatDecimal } from "@/lib/domain/format";
import { indiceDcp } from "@/lib/domain/sondagem/laboratorio";
import { BotaoLinha, BotaoRemover, ErrosDeLinhas, cabecalhoCls, celulaCls } from "./campos";
import { novaLinhaDcp, type DcpLinha } from "./estado";

/** §Sondagens §11 — leituras do penetrômetro dinâmico de cone (DCP/PDL), T-195. */

const ROTULOS: Record<string, string> = { prof_mm: "Penetração", golpes: "Golpes" };

export interface AbaDcpProps {
  linhas: DcpLinha[];
  onLinhas: (l: DcpLinha[]) => void;
  erros: Record<string, string>;
}

/** DN de conferência por linha (mm/golpe desde a leitura anterior); o servidor não grava DN. */
function dnPorLinha(linhas: DcpLinha[]): Map<number, number> {
  const lidas = linhas.flatMap((l) => {
    const prof = lerNumero(l.prof_mm);
    const golpes = lerNumero(l.golpes);
    return prof === null || golpes === null || golpes <= 0 ? [] : [{ chave: l.chave, prof_mm: prof, golpes }];
  });
  const porProf = new Map(lidas.map((l) => [l.prof_mm, l.chave]));
  return new Map(indiceDcp(lidas).map((i) => [porProf.get(i.ate_mm)!, i.dn_mm_golpe]));
}

export function AbaDcp({ linhas, onLinhas, erros }: AbaDcpProps) {
  const atualizar = (i: number, patch: Partial<DcpLinha>) => onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const temErro = (i: number, campo: string) => Boolean(erros[`dcp.${i}.${campo}`]);
  const dn = dnPorLinha(linhas);
  const celula = (i: number, campo: "prof_mm" | "golpes", rotulo: string) => (
    <input
      aria-label={`Leitura ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo]}
      inputMode="decimal"
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      className={celulaCls(temErro(i, campo), true)}
    />
  );

  return (
    <div>
      <p className="mb-3 text-app-label text-lichen max-w-xl">
        Uma linha por série de golpes: a penetração acumulada (mm) lida na régua depois da série. A primeira leitura é a
        referência (normalmente 0 mm).
      </p>
      {linhas.length > 0 && (
        <table className="w-full max-w-lg border-separate border-spacing-x-1 border-spacing-y-1">
          <thead>
            <tr>
              <th scope="col" className={cabecalhoCls("right")}>Penetração acumulada (mm)</th>
              <th scope="col" className={cabecalhoCls("right")}>Golpes da série</th>
              <th scope="col" className={cabecalhoCls("right")}>DN (mm/golpe)</th>
              <th scope="col"><span className="sr-only">Remover</span></th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={l.chave}>
                <td>{celula(i, "prof_mm", "penetração acumulada (mm)")}</td>
                <td className="w-28">{celula(i, "golpes", "golpes")}</td>
                <td className="w-28 text-right font-mono tnum text-app-cell text-lichen">
                  {dn.has(l.chave) ? formatDecimal(dn.get(l.chave)!, 2) : "—"}
                </td>
                <td>
                  <BotaoRemover rotulo={`Remover leitura ${i + 1}`} onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ErrosDeLinhas erros={erros} prefixo="dcp" rotulos={ROTULOS} />
      <BotaoLinha rotulo="+ leitura" onClick={() => onLinhas([...linhas, novaLinhaDcp(linhas)])} />
    </div>
  );
}
