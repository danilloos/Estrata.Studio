/**
 * Partição da malha em lotes (T-169 f5).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §4. "Cobrir toda a malha" não
 * é constraint do banco (é estado transitório enquanto o wizard roda) — é
 * esta checagem. Sobreposição NÃO aparece aqui: o banco já a impede (EXCLUDE
 * + trigger da mig 0082).
 *
 * Unidade = ponto físico (marco). Coberto se QUALQUER um dos seus endereços
 * cai numa faixa daquela rodovia, contado uma vez.
 *
 * Intervalo semiaberto [km_inicial, km_final) — o mesmo do EXCLUDE: faixas
 * encostadas (0–120 e 120–250) não se sobrepõem. Exceção deliberada: o
 * ÚLTIMO marco de cada rodovia conta como coberto pela faixa que termina
 * exatamente nele — senão "até 428+930" deixaria o 428+930 de fora e o
 * usuário teria de digitar um km que não existe.
 */

export interface MarcoEndereco {
  rodovia: string;
  km: number;
  rodovia_coincidente: string | null;
  km_coincidente: number | null;
}

export interface FaixaLote {
  rodovia: string;
  km_inicial: number;
  km_final: number;
  /** Identificação do lote dono da faixa (código ou id). */
  lote: string;
}

export interface Lacuna {
  rodovia: string;
  kmDe: number;
  kmAte: number;
  marcos: number;
}

export interface ResultadoParticao {
  total: number;
  cobertos: number;
  coberturaPct: number;
  lacunas: Lacuna[];
  /** Lote de cada marco, na ordem de entrada (null = não coberto). */
  lotePorMarco: (string | null)[];
}

export function verificarParticao(marcos: MarcoEndereco[], faixas: FaixaLote[]): ResultadoParticao {
  const ultimoKm = new Map<string, number>();
  const registrar = (rodovia: string, km: number) =>
    ultimoKm.set(rodovia, Math.max(km, ultimoKm.get(rodovia) ?? -Infinity));
  for (const m of marcos) {
    registrar(m.rodovia, m.km);
    if (m.rodovia_coincidente !== null && m.km_coincidente !== null) {
      registrar(m.rodovia_coincidente, m.km_coincidente);
    }
  }

  const faixasPorRodovia = new Map<string, FaixaLote[]>();
  for (const f of faixas) {
    const lista = faixasPorRodovia.get(f.rodovia);
    if (lista) lista.push(f);
    else faixasPorRodovia.set(f.rodovia, [f]);
  }

  const loteDoEndereco = (rodovia: string, km: number): string | null => {
    const fim = ultimoKm.get(rodovia);
    const faixa = faixasPorRodovia
      .get(rodovia)
      ?.find((f) => km >= f.km_inicial && (km < f.km_final || (km === f.km_final && km === fim)));
    return faixa?.lote ?? null;
  };

  const lotePorMarco = marcos.map(
    (m) =>
      loteDoEndereco(m.rodovia, m.km) ??
      (m.rodovia_coincidente !== null && m.km_coincidente !== null
        ? loteDoEndereco(m.rodovia_coincidente, m.km_coincidente)
        : null)
  );

  const cobertos = lotePorMarco.filter((l) => l !== null).length;
  return {
    total: marcos.length,
    cobertos,
    coberturaPct: marcos.length === 0 ? 0 : (cobertos / marcos.length) * 100,
    lacunas: agruparLacunas(marcos, lotePorMarco),
    lotePorMarco,
  };
}

/** Sequências contíguas de marcos descobertos, por rodovia principal, em ordem de km. */
function agruparLacunas(marcos: MarcoEndereco[], lotePorMarco: (string | null)[]): Lacuna[] {
  const porRodovia = new Map<string, { km: number; coberto: boolean }[]>();
  marcos.forEach((m, i) => {
    const item = { km: m.km, coberto: lotePorMarco[i] !== null };
    const lista = porRodovia.get(m.rodovia);
    if (lista) lista.push(item);
    else porRodovia.set(m.rodovia, [item]);
  });

  const lacunas: Lacuna[] = [];
  for (const [rodovia, lista] of porRodovia) {
    let atual: Lacuna | null = null;
    for (const { km, coberto } of [...lista].sort((a, b) => a.km - b.km)) {
      if (coberto) {
        atual = null;
      } else if (atual) {
        atual.kmAte = km;
        atual.marcos += 1;
      } else {
        atual = { rodovia, kmDe: km, kmAte: km, marcos: 1 };
        lacunas.push(atual);
      }
    }
  }
  return lacunas;
}
