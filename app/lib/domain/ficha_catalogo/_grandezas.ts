/**
 * Grandezas dos campos numéricos digitáveis das fichas e seus dois pares de limites:
 *
 *   - `bloqueio`: valor fisicamente impossível ou erro de digitação evidente. O servidor recusa.
 *   - `aviso`: faixa usual. Fora dela o valor GRAVA e a tela pede conferência. Nunca bloqueia.
 *
 * Um mapa único `id → grandeza`; o campo aponta para o grupo (`Campo.grandeza`) e pode
 * sobrescrever o aviso. Quem escolhe o grupo de cada campo do catálogo é `_faixas_campos.ts`.
 *
 * Regras do bloqueio (definidas pela coordenação):
 *   - nunca NaN, Infinity nem módulo >= `LIMITE_ABSOLUTO` (1e9);
 *   - grandeza que não existe negativa (massa, volume, comprimento, tempo, força...): bloqueia < 0;
 *   - fração de um todo (teor, passante, retido): bloqueia fora de 0–100;
 *   - porcentagem que pode passar de 100 (umidade de solo): bloqueia só < 0;
 *   - temperatura: bloqueia abaixo de -273,15 e acima de 1000 °C;
 *   - teto de digitação: o MAIOR entre 10x o máximo usual e o máximo que o código já aceitava
 *     (`codigoMax`). O teto de cada campo é calculado em `limitesDe` com o aviso do próprio campo
 *     e o seu máximo antigo; o `bloqueio` do grupo é o maior teto dentre os campos do grupo.
 *
 * Origem do aviso: `código` (o número já estava no repositório), `física` ou
 * `prática — CONFERIR` (estimativa sem fonte; o dono revisa).
 */

export type Origem = "código" | "física" | "prática — CONFERIR";

export interface Faixa {
  readonly min: number;
  readonly max: number;
}

export interface Grandeza {
  /** Palavra que entra na mensagem: "Valor impossível para <nome>". */
  readonly nome: string;
  /** Descrição para o dono (relatório, revisão). */
  readonly descricao: string;
  readonly unidade: string;
  readonly bloqueio: Faixa;
  /** `true`: o teto do bloqueio é o de digitação (10x o usual) e `limitesDe` o refina por campo. */
  readonly tetoDigitacao: boolean;
  /** Faixa usual. `null` = sem proposta (só bloqueio). */
  readonly aviso: Faixa | null;
  readonly origem: Origem;
}

/** Nenhum campo aceita número com módulo a partir daqui, nem NaN, nem Infinity. */
export const LIMITE_ABSOLUTO = 1e9;

const arred = (x: number) => Math.round(x * 1e6) / 1e6;

type Base = {
  nome: string;
  descricao: string;
  unidade: string;
  aviso: Faixa | null;
  origem: Origem;
};

/** Fator do teto de digitação sobre o máximo usual. */
export const FATOR_TETO = 10;

/** Sem valor negativo: bloqueia < 0; teto = maior entre 10x o usual e o que o código já aceitava. */
function naoNegativa(b: Base, codigoMax = 0): Grandeza {
  const teto = arred(Math.max(FATOR_TETO * (b.aviso?.max ?? 0), codigoMax));
  return { ...b, tetoDigitacao: true, bloqueio: { min: 0, max: teto } };
}

/** Sem valor negativo, com teto PRÓPRIO decidido pelo dono (não é 10x o usual). */
function comTetoProprio(b: Base, teto: number): Grandeza {
  return { ...b, tetoDigitacao: false, bloqueio: { min: 0, max: teto } };
}

/** Fração de um todo: 0–100. */
function fracao(b: Base): Grandeza {
  return { ...b, tetoDigitacao: false, bloqueio: { min: 0, max: 100 } };
}

/** Temperatura: -273,15 a 1000 °C (negativo permitido). */
function temperatura(b: Omit<Base, "unidade">): Grandeza {
  return { ...b, unidade: "°C", tetoDigitacao: false, bloqueio: { min: -273.15, max: 1000 } };
}

/** Pode ser negativa (correção, offset): simétrica, 10x o maior módulo usual. */
function assinada(b: Base, codigoAbs = 0): Grandeza {
  const m = arred(
    Math.max(FATOR_TETO * Math.max(Math.abs(b.aviso?.min ?? 0), Math.abs(b.aviso?.max ?? 0)), codigoAbs)
  );
  return { ...b, tetoDigitacao: false, bloqueio: { min: -m, max: m } };
}

const f = (min: number, max: number): Faixa => ({ min, max });
const COD: Origem = "código";
const FIS: Origem = "física";
const PRA: Origem = "prática — CONFERIR";

export const GRANDEZAS: Readonly<Record<string, Grandeza>> = Object.freeze({
  // ---- Massa ----
  "G-MASSA-SOLO": naoNegativa(
    { nome: "massa", descricao: "Massa de cápsula, solo, areia e frasco (umidade, compactação, frasco de areia)", unidade: "g", aviso: f(0, 10000), origem: COD },
    10000
  ),
  "G-MASSA-CP": naoNegativa(
    { nome: "massa", descricao: "Massa de CP, cilindro e pesagens de Rice (seca, imersa, SSD, vácuo)", unidade: "g", aviso: f(0, 20000), origem: COD },
    20000
  ),
  "G-MASSA-AGREG": naoNegativa(
    { nome: "massa", descricao: "Massa de amostra de agregado e retido acumulado por peneira", unidade: "g", aviso: f(0, 100000), origem: PRA }
  ),
  "G-MASSA-RTFOT": naoNegativa(
    { nome: "massa", descricao: "Massa de recipiente do RTFOT (antes e depois)", unidade: "g", aviso: f(0, 10000), origem: COD },
    10000
  ),
  "G-MASSA-TL": naoNegativa(
    { nome: "massa", descricao: "Massa de amostra de teor de ligante (m14 e m16)", unidade: "g", aviso: f(0, 50000), origem: COD },
    50000
  ),
  // ---- Volume e dimensões ----
  "G-VOL": naoNegativa(
    { nome: "volume", descricao: "Volume de molde, cilindro e CP", unidade: "cm³", aviso: f(0, 10000), origem: COD },
    10000
  ),
  // Corpo de prova CILÍNDRICO (Marshall, DUI, CBR, concreto): teto próprio decidido pelo dono,
  // diâmetro 300 mm e altura 400 mm. O aviso é a faixa usual (prática, CONFERIR); o campo pode sobrescrevê-lo.
  "G-DIAM-CP-MM": comTetoProprio(
    { nome: "diâmetro de corpo de prova", descricao: "Diâmetro de corpo de prova cilíndrico", unidade: "mm", aviso: f(50, 200), origem: PRA },
    300
  ),
  "G-ALT-CP-MM": comTetoProprio(
    { nome: "altura de corpo de prova", descricao: "Altura (espessura) de corpo de prova cilíndrico", unidade: "mm", aviso: f(20, 200), origem: PRA },
    400
  ),
  "G-DIAM-CP-CM": comTetoProprio(
    { nome: "diâmetro de corpo de prova", descricao: "Diâmetro de corpo de prova cilíndrico de concreto", unidade: "cm", aviso: f(5, 25), origem: PRA },
    30
  ),
  "G-ALT-CP-CM": comTetoProprio(
    { nome: "altura de corpo de prova", descricao: "Altura de corpo de prova cilíndrico de concreto", unidade: "cm", aviso: f(10, 35), origem: PRA },
    40
  ),
  // Viga (corpo de prova prismático): fora do teto do cilindro, segue a regra de 10x.
  "G-DIM-VIGA-MM": naoNegativa(
    { nome: "dimensão", descricao: "Largura e altura de viga (corpo de prova prismático)", unidade: "mm", aviso: f(10, 400), origem: PRA },
    200
  ),
  "G-ESP-CAMADA": naoNegativa(
    { nome: "espessura", descricao: "Espessura e altura de camada e de testemunho", unidade: "cm", aviso: f(0, 50), origem: COD },
    50
  ),
  "G-DIM-GRAO": naoNegativa(
    { nome: "dimensão do grão", descricao: "Comprimento e espessura de grão (índice de forma)", unidade: "mm", aviso: f(0.1, 300), origem: PRA }
  ),
  "G-DIM-MANCHA": naoNegativa(
    { nome: "diâmetro", descricao: "Diâmetro da mancha de areia", unidade: "mm", aviso: f(10, 1000), origem: PRA }
  ),
  "G-EXPANSAO": naoNegativa(
    { nome: "leitura de expansão", descricao: "Leitura de extensômetro de expansão (CBR)", unidade: "mm", aviso: f(0, 50), origem: COD },
    50
  ),
  "G-ALT-PROVETA": naoNegativa(
    { nome: "altura", descricao: "Altura de floculado e de areia na proveta (equivalente de areia)", unidade: "cm", aviso: f(0, 60), origem: PRA }
  ),
  // ---- Temperatura ----
  "G-T-LAB": temperatura({ nome: "temperatura", descricao: "Temperatura de ensaio de laboratório (banho, água, condicionamento)", aviso: f(0, 100), origem: COD }),
  "G-T-CONGEL": temperatura({ nome: "temperatura", descricao: "Temperatura de congelamento", aviso: f(-40, 10), origem: PRA }),
  "G-T-PA": temperatura({ nome: "temperatura", descricao: "Ponto de amolecimento e separação de fase do ligante", aviso: f(0, 200), origem: COD }),
  "G-T-FULGOR": temperatura({ nome: "temperatura", descricao: "Ponto de fulgor e leitura de termômetro", aviso: f(0, 400), origem: COD }),
  "G-T-PROC": temperatura({ nome: "temperatura", descricao: "Temperatura de usinagem, aplicação e compactação", aviso: f(0, 250), origem: PRA }),
  "G-T-AMB": temperatura({ nome: "temperatura", descricao: "Temperatura ambiente e da superfície da pista", aviso: f(-10, 80), origem: PRA }),
  // ---- Força, pressão e resistência ----
  "G-FORCA-KN": naoNegativa(
    { nome: "carga", descricao: "Carga em kN (CBR, estabilidade Marshall)", unidade: "kN", aviso: f(0, 100), origem: COD },
    100
  ),
  "G-FORCA-N": naoNegativa(
    { nome: "carga", descricao: "Carga de ruptura de CP asfáltico (tração por compressão diametral)", unidade: "N", aviso: f(0, 100000), origem: COD },
    100000
  ),
  "G-FORCA-KGF": naoNegativa(
    { nome: "carga", descricao: "Carga de ruptura de CP de concreto", unidade: "kgf", aviso: f(0, 500000), origem: PRA }
  ),
  "G-FLUXO": naoNegativa(
    { nome: "fluência", descricao: "Fluência Marshall", unidade: "mm", aviso: f(0, 20), origem: PRA }
  ),
  "G-RT": naoNegativa(
    { nome: "resistência", descricao: "Resistência à tração por compressão diametral", unidade: "MPa", aviso: f(0, 20), origem: PRA },
    100
  ),
  "G-RESIST-CONC": naoNegativa(
    { nome: "resistência", descricao: "Resistência de projeto do concreto (fck, fctM,k)", unidade: "MPa", aviso: f(0, 150), origem: PRA }
  ),
  "G-CIMENTO": naoNegativa(
    { nome: "consumo de cimento", descricao: "Consumo de cimento", unidade: "kg/m³", aviso: f(0, 1000), origem: PRA }
  ),
  "G-PRESSAO-BARO": naoNegativa(
    { nome: "pressão", descricao: "Pressão barométrica", unidade: "kPa", aviso: f(80, 110), origem: COD },
    110
  ),
  // ---- Ligante ----
  "G-PEN": naoNegativa(
    { nome: "penetração", descricao: "Penetração", unidade: "0,1 mm", aviso: f(0, 500), origem: COD },
    500
  ),
  "G-VISC": naoNegativa(
    { nome: "viscosidade", descricao: "Viscosidade Brookfield", unidade: "cP", aviso: f(0, 10000), origem: COD },
    10000
  ),
  "G-DUCT": naoNegativa(
    { nome: "ductilidade", descricao: "Ductilidade", unidade: "cm", aviso: f(0, 200), origem: COD },
    200
  ),
  "G-REC-EL": naoNegativa(
    { nome: "comprimento", descricao: "Comprimentos da recuperação elástica", unidade: "cm", aviso: f(0, 50), origem: COD },
    50
  ),
  // ---- Porcentagens ----
  "G-PCT": fracao({
    nome: "porcentagem",
    descricao: "Porcentagem de um todo (retido, passante, faixa de trabalho, fíler, teor de cimento)",
    unidade: "%",
    aviso: f(0, 100),
    origem: FIS,
  }),
  "G-UMIDADE": naoNegativa(
    { nome: "umidade", descricao: "Umidade (massa de água sobre massa seca); pode passar de 100 %", unidade: "%", aviso: f(0, 100), origem: PRA }
  ),
  "G-TEOR-LIGANTE": fracao({
    nome: "teor de ligante",
    descricao: "Teor de ligante de projeto",
    unidade: "%",
    aviso: f(0, 10),
    origem: COD,
  }),
  // ---- Massa específica e densidade ----
  "G-DENS-MIST": naoNegativa(
    { nome: "densidade", descricao: "Gmm, Gmb, bloco de calibração e leituras do densímetro", unidade: "g/cm³", aviso: f(1.5, 3), origem: COD },
    3
  ),
  "G-DENS-SOLO": naoNegativa(
    { nome: "densidade", descricao: "Densidade seca de referência e da areia", unidade: "g/cm³", aviso: f(0.5, 4), origem: COD },
    4
  ),
  // ---- Tempo, idade, contagens e leituras ----
  "G-TEMPO-H": naoNegativa(
    { nome: "tempo", descricao: "Períodos de condicionamento, congelamento e banho", unidade: "h", aviso: f(0, 72), origem: COD },
    72
  ),
  "G-IDADE": naoNegativa(
    { nome: "idade", descricao: "Idade do concreto", unidade: "dias", aviso: f(0, 3650), origem: PRA }
  ),
  "G-ABATIMENTO": naoNegativa(
    { nome: "abatimento", descricao: "Abatimento do concreto (medido e do traço)", unidade: "mm", aviso: f(0, 300), origem: PRA },
    250
  ),
  "G-GOLPES": naoNegativa(
    { nome: "contagem", descricao: "Contagem de golpes e de passadas", unidade: "un", aviso: f(0, 100), origem: PRA }
  ),
  "G-CONT-MERLIN": naoNegativa(
    { nome: "contagem", descricao: "Contagens do histograma Merlin (F, G, I, J)", unidade: "un", aviso: f(0, 200), origem: COD }
  ),
  "G-PENDULO": naoNegativa(
    { nome: "leitura do pêndulo", descricao: "Leitura do pêndulo britânico (escala do aparelho)", unidade: "", aviso: f(0, 150), origem: PRA }
  ),
  // ---- Casos especiais (um campo ou poucos) ----
  "G-CONT-MERLIN-H": naoNegativa(
    { nome: "contagem", descricao: "Colunas consideradas no centro do histograma Merlin (H); sem faixa usual proposta", unidade: "un", aviso: null, origem: PRA },
    2000
  ),
  "G-PROF-COLETA-M": naoNegativa(
    { nome: "profundidade", descricao: "Profundidade da coleta", unidade: "m", aviso: f(0, 50), origem: COD },
    50
  ),
  "G-PROF-FURO-CM": naoNegativa(
    { nome: "profundidade", descricao: "Profundidade do furo do frasco de areia", unidade: "cm", aviso: f(0, 100), origem: PRA }
  ),
  "G-PROF-MEDIDA-MM": naoNegativa(
    { nome: "profundidade", descricao: "Profundidade de medição do densímetro", unidade: "mm", aviso: f(0, 300), origem: COD },
    300
  ),
  "G-GSB": naoNegativa(
    { nome: "densidade relativa", descricao: "Gsb — densidade relativa aparente da mistura de agregados", unidade: "", aviso: f(2, 3.2), origem: COD },
    3.2
  ),
  "G-GB": naoNegativa(
    { nome: "densidade do ligante", descricao: "Gb — densidade do ligante", unidade: "", aviso: f(0.95, 1.1), origem: COD },
    1.1
  ),
  "G-DENS-AGUA": naoNegativa(
    { nome: "densidade da água", descricao: "Densidade da água à temperatura de ensaio", unidade: "g/cm³", aviso: f(0.9, 1.001), origem: COD },
    1.001
  ),
  "G-CORR-TEOR": assinada(
    { nome: "correção do teor", descricao: "Correção do teor de ligante (pode ser negativa)", unidade: "p.p.", aviso: f(-5, 5), origem: COD },
    5
  ),
  "G-FATOR-ROTAREX": naoNegativa(
    { nome: "fator", descricao: "Fator de correção do Rotarex", unidade: "", aviso: f(0.8, 1.2), origem: COD },
    1.2
  ),
  "G-FATOR-F": naoNegativa(
    { nome: "fator", descricao: "Fator f da estabilidade Marshall (tabela da norma não codificada)", unidade: "", aviso: f(0.5, 2), origem: PRA }
  ),
  "G-OFFSET-CAL": assinada(
    { nome: "offset", descricao: "Offset da calibração do densímetro (pode ser negativo)", unidade: "g/cm³", aviso: f(-0.5, 0.5), origem: COD },
    0.5
  ),
  "G-DESVIO-CAL": naoNegativa(
    { nome: "desvio-padrão", descricao: "Desvio-padrão da calibração do densímetro", unidade: "g/cm³", aviso: f(0, 0.2), origem: COD },
    0.2
  ),
  "G-FATOR-MERLIN": naoNegativa(
    { nome: "fator", descricao: "Fator de correção do equipamento Merlin", unidade: "", aviso: f(0, 5), origem: COD },
    5
  ),
  "G-VOL-AREIA-MM3": naoNegativa(
    { nome: "volume", descricao: "Volume de areia da mancha", unidade: "mm³", aviso: f(1000, 100000), origem: COD },
    100000
  ),
  "G-VAO-LIVRE": naoNegativa(
    { nome: "vão", descricao: "Vão livre entre apoios (viga de flexão)", unidade: "mm", aviso: f(100, 2000), origem: PRA }
  ),
  "G-PESO-T": naoNegativa(
    { nome: "peso", descricao: "Peso da carga de caminhão", unidade: "t", aviso: f(0, 100), origem: PRA }
  ),
});
