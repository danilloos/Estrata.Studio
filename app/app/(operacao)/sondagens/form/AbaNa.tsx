"use client";

import { BotaoLinha, BotaoRemover, ErrosDeLinhas, cabecalhoCls, celulaCls } from "./campos";
import { novaLinhaNa, type NaLinha } from "./estado";

/** §Sondagens §3.4 — nível d'água (AGS4 WSTG/WSTD): inicial, 24 h, outras leituras. */

const TIPOS = [
  { valor: "inicial", rotulo: "Inicial" },
  { valor: "24h", rotulo: "24 h" },
  { valor: "outro", rotulo: "Outra leitura" },
];
const ROTULOS: Record<string, string> = {
  tipo: "Leitura", data: "Data", hora: "Hora", prof_na_m: "Prof. NA", prof_furo_m: "Prof. do furo",
};

export interface AbaNaProps {
  linhas: NaLinha[];
  onLinhas: (l: NaLinha[]) => void;
  erros: Record<string, string>;
}

export function AbaNa({ linhas, onLinhas, erros }: AbaNaProps) {
  const atualizar = (i: number, patch: Partial<NaLinha>) =>
    onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const temErro = (i: number, campo: string) => Boolean(erros[`na.${i}.${campo}`]);
  const celula = (i: number, campo: "data" | "hora" | "prof_na_m" | "prof_furo_m", rotulo: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      aria-label={`Leitura ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo]}
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      className={celulaCls(temErro(i, campo), campo.startsWith("prof"))}
      {...extra}
    />
  );

  return (
    <div>
      {linhas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-x-1 border-spacing-y-1">
            <thead>
              <tr>
                <th scope="col" className={cabecalhoCls()}>Leitura</th>
                <th scope="col" className={cabecalhoCls()}>Data</th>
                <th scope="col" className={cabecalhoCls()}>Hora</th>
                <th scope="col" className={cabecalhoCls()}>Não encontrado</th>
                <th scope="col" className={cabecalhoCls("right")}>Prof. NA (m)</th>
                <th scope="col" className={cabecalhoCls("right")}>Prof. do furo (m)</th>
                <th scope="col"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave}>
                  <td className="w-36">
                    <select
                      aria-label={`Leitura ${i + 1}: tipo`}
                      value={l.tipo}
                      onChange={(e) => atualizar(i, { tipo: e.target.value })}
                      className={celulaCls(temErro(i, "tipo"))}
                    >
                      {TIPOS.map((t) => (
                        <option key={t.valor} value={t.valor}>{t.rotulo}</option>
                      ))}
                    </select>
                  </td>
                  <td className="w-40">{celula(i, "data", "data", { type: "date" })}</td>
                  <td className="w-28">{celula(i, "hora", "hora", { type: "time" })}</td>
                  <td className="w-28 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Leitura ${i + 1}: NA não encontrado`}
                      checked={l.nao_encontrado}
                      onChange={(e) =>
                        atualizar(i, { nao_encontrado: e.target.checked, prof_na_m: e.target.checked ? "" : l.prof_na_m })
                      }
                      className="h-5 w-5 accent-forest-ink"
                    />
                  </td>
                  <td>{celula(i, "prof_na_m", "profundidade do NA (m)", { inputMode: "decimal", disabled: l.nao_encontrado })}</td>
                  <td>{celula(i, "prof_furo_m", "profundidade do furo (m)", { inputMode: "decimal" })}</td>
                  <td>
                    <BotaoRemover rotulo={`Remover leitura ${i + 1}`} onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrosDeLinhas erros={erros} prefixo="na" rotulos={ROTULOS} />
      <BotaoLinha rotulo="+ leitura de NA" onClick={() => onLinhas([...linhas, novaLinhaNa(linhas)])} />
    </div>
  );
}
