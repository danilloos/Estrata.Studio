"use client";

import { BotaoLinha, BotaoRemover, ErrosDeLinhas, cabecalhoCls, celulaCls } from "./campos";
import { novaLinhaSpt, nsptAoVivo, type SptLinha } from "./estado";

/** §Sondagens §3.3 — ensaio SPT por metro (AGS4 ISPT, NBR 6484). */

const SEGMENTOS = [1, 2, 3] as const;
const ROTULOS: Record<string, string> = {
  prof_m: "Prof.", golpes_1: "Golpes 1º", golpes_2: "Golpes 2º", golpes_3: "Golpes 3º",
  pen_1_cm: "Pen. 1º", pen_2_cm: "Pen. 2º", pen_3_cm: "Pen. 3º",
};

export interface AbaSptProps {
  linhas: SptLinha[];
  onLinhas: (l: SptLinha[]) => void;
  erros: Record<string, string>;
}

export function AbaSpt({ linhas, onLinhas, erros }: AbaSptProps) {
  const atualizar = (i: number, patch: Partial<SptLinha>) =>
    onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const celula = (i: number, campo: keyof SptLinha, rotulo: string) => {
    const erro = Boolean(erros[`spt.${i}.${campo}`]);
    return (
      <input
        aria-label={`Linha ${i + 1}: ${rotulo}`}
        aria-invalid={erro || undefined}
        value={linhas[i][campo] as string}
        inputMode="decimal"
        onChange={(e) => atualizar(i, { [campo]: e.target.value })}
        className={celulaCls(erro, true)}
      />
    );
  };

  return (
    <div>
      <p className="text-app-label text-lichen mb-3 max-w-2xl">
        Golpes para cravar cada segmento de 15 cm. N-SPT = 2º + 3º segmento; com penetração parcial
        (impenetrável) não há N-SPT comparável.
      </p>
      {linhas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-separate border-spacing-x-1 border-spacing-y-1">
            <thead>
              <tr>
                <th scope="col" className={cabecalhoCls("right")}>Prof. (m)</th>
                {SEGMENTOS.map((s) => (
                  <th key={`g${s}`} scope="col" className={cabecalhoCls("right")}>Golpes {s}º</th>
                ))}
                {SEGMENTOS.map((s) => (
                  <th key={`p${s}`} scope="col" className={cabecalhoCls("right")}>Pen. {s}º (cm)</th>
                ))}
                <th scope="col" className={cabecalhoCls("right")}>N-SPT</th>
                <th scope="col"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const n = nsptAoVivo(l);
                return (
                  <tr key={l.chave}>
                    <td>{celula(i, "prof_m", "profundidade (m)")}</td>
                    {SEGMENTOS.map((s) => (
                      <td key={`g${s}`}>{celula(i, `golpes_${s}`, `golpes do ${s}º segmento`)}</td>
                    ))}
                    {SEGMENTOS.map((s) => (
                      <td key={`p${s}`}>{celula(i, `pen_${s}_cm`, `penetração do ${s}º segmento (cm)`)}</td>
                    ))}
                    <td className="px-2 text-right">
                      {/* span, não <output>: o papel implícito "status" anunciaria a cada tecla. */}
                      <span
                        data-testid={`spt-nspt-${i}`}
                        className="font-mono tnum font-semibold text-app-cell text-saffron"
                      >
                        {n === null ? "—" : n}
                      </span>
                    </td>
                    <td>
                      <BotaoRemover rotulo={`Remover linha ${i + 1}`} onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ErrosDeLinhas erros={erros} prefixo="spt" rotulos={ROTULOS} />
      <BotaoLinha rotulo="+ metro" onClick={() => onLinhas([...linhas, novaLinhaSpt(linhas)])} />
    </div>
  );
}
