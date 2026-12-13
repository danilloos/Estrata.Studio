/**
 * Motor do perfil geológico longitudinal — SPECS-Pavicycle.studio.md §Sondagens §6.
 * Puro (sem I/O). Correlação por unidade geotécnica entre furos vizinhos, regras
 * do GEO5 Stratigraphy: presente nos dois → liga; ausente → acunha no meio do vão;
 * vizinho raso → prolonga tracejado; lente/fora de ordem/não classificada → fecha
 * no meio do vão; vão > máximo → vazio.
 *
 * Convenção: y = cota (m); no modo profundidade, y = -prof (superfície em 0).
 */

export interface CamadaPerfil {
  id: string;
  unidadeId: string | null; // null = "não classificada" → nunca correlaciona
  ordem: number | null; // ordem estratigráfica da unidade
  profDe: number; // m, a partir da boca
  profAte: number;
  lente: boolean;
}
export interface FuroPerfil {
  id: string;
  codigo: string;
  km: number;
  cotaBoca: number | null; // null → força modo profundidade
  cotaEstimada: boolean;
  profFinal: number;
  camadas: CamadaPerfil[];
  naProf: number | null; // profundidade do NA (leitura mais recente), null = sem leitura
}
export type Ponto = readonly [km: number, y: number];
export interface Poligono {
  unidadeId: string | null;
  camadaIds: string[];
  pontos: Ponto[];
  tracejado: boolean;
  lente: boolean;
}
export interface Perfil {
  modo: "cota" | "profundidade";
  furos: (FuroPerfil & { topo: number })[]; // topo = cota da boca (ou 0 no modo profundidade)
  poligonos: Poligono[];
  vazios: { kmDe: number; kmAte: number }[];
  na: Ponto[][];
  avisos: string[];
}
export interface OpcoesPerfil {
  vaoMaxM?: number; // default 500
}

const VAO_MAX_PADRAO_M = 500;
const EPS_VAO_M = 1e-6; // tolerância de ponto flutuante: (10.3-10.2)*1000 = 100.00000000000142

/** Camada correlacionável; `ids` lista as camadas fundidas (em ordem de profundidade). */
type CamadaCorrel = CamadaPerfil & { ids: string[] };

/** Marca como lente: flag do usuário, não classificada, repetida ou fora da ordem (topo→base). */
function classificar(camadas: CamadaPerfil[]): { correl: Map<string, CamadaCorrel>; lentes: CamadaPerfil[] } {
  const correl = new Map<string, CamadaCorrel>();
  const lentes: CamadaPerfil[] = [];
  let ordemMax = -Infinity;
  let ultima = null as CamadaCorrel | null; // última camada correlacionável
  for (const c of [...camadas].sort((a, b) => a.profDe - b.profDe)) {
    const marcada = c.lente || c.unidadeId === null || c.ordem === null;
    // Mesma unidade reaparece logo abaixo de uma lente: é a mesma camada que continua.
    if (!marcada && ultima && c.unidadeId === ultima.unidadeId) {
      ultima = { ...ultima, profAte: c.profAte, ids: [...ultima.ids, c.id] };
      correl.set(ultima.unidadeId!, ultima);
      continue;
    }
    if (marcada || correl.has(c.unidadeId!) || c.ordem! < ordemMax) {
      lentes.push(c);
      continue;
    }
    correl.set(c.unidadeId!, { ...c, ids: [c.id] });
    ordemMax = c.ordem!;
    ultima = correl.get(c.unidadeId!)!;
  }
  return { correl, lentes };
}

export function montarPerfil(entrada: FuroPerfil[], opcoes: OpcoesPerfil = {}): Perfil {
  const vaoMax = opcoes.vaoMaxM ?? VAO_MAX_PADRAO_M;
  const avisos: string[] = [];
  const ordenados = [...entrada].sort((a, b) => a.km - b.km || a.codigo.localeCompare(b.codigo));
  const modo = ordenados.some((f) => f.cotaBoca === null) ? "profundidade" : "cota";
  if (modo === "profundidade" && ordenados.length > 0)
    avisos.push("Há furo sem cota da boca: perfil desenhado em profundidade.");
  if (modo === "cota" && ordenados.some((f) => f.cotaEstimada))
    avisos.push("Cota da boca estimada (MDT/topografia) em parte dos furos: boca tracejada.");
  for (let i = 1; i < ordenados.length; i++)
    if (ordenados[i].km === ordenados[i - 1].km)
      avisos.push(`Furos ${ordenados[i - 1].codigo} e ${ordenados[i].codigo} no mesmo km: não interpolados entre si.`);

  const furos = ordenados.map((f) => ({ ...f, topo: modo === "cota" ? (f.cotaBoca as number) : 0 }));
  const y = (f: { topo: number }, prof: number) => f.topo - prof;
  const poligonos: Poligono[] = [];
  const vazios: Perfil["vazios"] = [];
  const na: Ponto[][] = [];
  const cls = furos.map((f) => classificar(f.camadas));

  // Lente: fecha no meio do vão com o vizinho (vizinho à esquerda: [meio, topo, base]; à direita: [topo, meio, base]).
  const fecharLente = (f: (typeof furos)[number], c: CamadaPerfil, kmMeio: number): Poligono => ({
    unidadeId: c.unidadeId,
    camadaIds: [c.id],
    tracejado: false,
    lente: true,
    pontos:
      kmMeio < f.km
        ? [[kmMeio, y(f, (c.profDe + c.profAte) / 2)], [f.km, y(f, c.profDe)], [f.km, y(f, c.profAte)]]
        : [[f.km, y(f, c.profDe)], [kmMeio, y(f, (c.profDe + c.profAte) / 2)], [f.km, y(f, c.profAte)]],
  });

  for (let i = 0; i + 1 < furos.length; i++) {
    const A = furos[i],
      B = furos[i + 1];
    if (A.km === B.km) continue;
    if ((B.km - A.km) * 1000 > vaoMax + EPS_VAO_M) {
      vazios.push({ kmDe: A.km, kmAte: B.km });
      continue;
    }
    const meio = (A.km + B.km) / 2;
    const { correl: ca, lentes: la } = cls[i];
    const { correl: cb, lentes: lb } = cls[i + 1];

    for (const u of new Set([...ca.keys(), ...cb.keys()])) {
      const a = ca.get(u),
        b = cb.get(u);
      if (a && b) {
        poligonos.push({
          unidadeId: u,
          camadaIds: [...a.ids, ...b.ids],
          tracejado: false,
          lente: false,
          pontos: [[A.km, y(A, a.profDe)], [B.km, y(B, b.profDe)], [B.km, y(B, b.profAte)], [A.km, y(A, a.profAte)]],
        });
        continue;
      }
      const [F, c, G] = a ? [A, a, B] : [B, b!, A]; // F tem a unidade, G não
      if (G.profFinal <= c.profDe) {
        // Regra 3: G não chegou à profundidade da unidade → prolonga paralelo à superfície, tracejado.
        const pts: Ponto[] = [
          [F.km, y(F, c.profDe)],
          [G.km, y(G, c.profDe)],
          [G.km, y(G, c.profAte)],
          [F.km, y(F, c.profAte)],
        ];
        poligonos.push({
          unidadeId: u,
          camadaIds: c.ids,
          tracejado: true,
          lente: false,
          pontos: F === A ? pts : [pts[1], pts[0], pts[3], pts[2]],
        });
      } else {
        // Regra 2: acunhamento no meio do vão.
        poligonos.push({
          unidadeId: u,
          camadaIds: c.ids,
          tracejado: false,
          lente: false,
          pontos:
            F === A
              ? [[F.km, y(F, c.profDe)], [meio, y(F, (c.profDe + c.profAte) / 2)], [F.km, y(F, c.profAte)]]
              : [[meio, y(F, (c.profDe + c.profAte) / 2)], [F.km, y(F, c.profDe)], [F.km, y(F, c.profAte)]],
        });
      }
    }
    for (const c of la) poligonos.push(fecharLente(A, c, meio));
    for (const c of lb) poligonos.push(fecharLente(B, c, meio));
    if (A.naProf !== null && B.naProf !== null) na.push([[A.km, y(A, A.naProf)], [B.km, y(B, B.naProf)]]);
  }
  return { modo, furos, poligonos, vazios, na, avisos };
}
