/**
 * Faixa da estrutura do pavimento no perfil da rodovia: o que entra num intervalo de km. Função pura.
 * A janela liga com a próxima sem limite de distância (DECISÃO-354); por isso as vizinhas de fora do intervalo também contam.
 */
import { chaveDoGrupo, type GrupoEstrutura, type Intervalo, type PontoEstrutura } from "./janela_estrutura";

/** Ponto ainda sem as camadas lidas. */
export type PontoLeve = Omit<PontoEstrutura, "camadas">;

const EPS = 1e-6;
const dentro = (km: number, de: number, ate: number) => km >= de - EPS && km <= ate + EPS;
const mesmoKm = (a: number, b: number) => Math.round(a * 1000) === Math.round(b * 1000);

/** Pontos do intervalo e, em cada grupo, as `vizinhos` janelas mais próximas de cada lado (com o testemunho do mesmo km). */
export function selecionarPontos<T extends PontoLeve>(pontos: readonly T[], de: number, ate: number, vizinhos = 1): T[] {
  const grupos = new Map<string, T[]>();
  for (const p of pontos) {
    const k = chaveDoGrupo(p);
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  return [...grupos.values()].flatMap((g) => {
    const kms = [...new Set(g.filter((p) => p.origem === "janela").map((p) => p.km))].sort((a, b) => a - b);
    const perto = [...kms.filter((k) => k < de).slice(-vizinhos), ...kms.filter((k) => k > ate).slice(0, vizinhos)];
    return g.filter((p) => dentro(p.km, de, ate) || perto.some((k) => mesmoKm(k, p.km)));
  });
}

/** Parte do intervalo entre janelas que cai em [de, ate], com a espessura interpolada na borda; null se só encosta. */
export function recortarIntervalo(iv: Intervalo, de: number, ate: number): Intervalo | null {
  const ini = Math.max(iv.deKm, de);
  const fim = Math.min(iv.ateKm, ate);
  if (fim - ini < EPS) return null;
  const em = (a: number | null, b: number | null, km: number) =>
    a == null || b == null ? null : a + ((km - iv.deKm) / (iv.ateKm - iv.deKm)) * (b - a);
  return {
    ...iv,
    deKm: ini,
    ateKm: fim,
    camadas: iv.camadas?.map((c) => ({ ...c, de: em(c.de, c.ate, ini), ate: em(c.de, c.ate, fim) })) ?? null,
  };
}

/** Grupos com algo a mostrar no intervalo: um ponto, ou só a transição que o cruza. */
export function gruposNoIntervalo(grupos: readonly GrupoEstrutura[], de: number, ate: number): GrupoEstrutura[] {
  return grupos
    .map((g) => ({
      ...g,
      pontos: g.pontos.filter((p) => dentro(p.km, de, ate)),
      intervalos: g.intervalos.flatMap((iv) => recortarIntervalo(iv, de, ate) ?? []),
      avisos: g.avisos.filter((a) => dentro(a.km, de, ate)),
    }))
    .filter((g) => g.pontos.length > 0 || g.intervalos.length > 0);
}
