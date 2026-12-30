// Tipos do leitor de LandXML 1.2 (Civil 3D). Coordenadas em metros, ordem Norte/Leste.

export interface Ponto {
  norte: number;
  leste: number;
}

export interface ElementoReta {
  tipo: "reta";
  inicio: Ponto;
  fim: Ponto;
  comprimento: number;
  /** Estaca (m) do início do elemento, acumulada a partir de `estacaInicial` do alinhamento. */
  estacaInicial: number;
}

export interface ElementoArco {
  tipo: "arco";
  inicio: Ponto;
  fim: Ponto;
  centro: Ponto;
  raio: number;
  /** cw = horário, ccw = anti-horário (vendo Norte para cima e Leste para a direita). */
  sentido: "cw" | "ccw";
  comprimento: number;
  estacaInicial: number;
}

export type Elemento = ElementoReta | ElementoArco;

export interface PontoPerfil {
  estaca: number;
  cota: number;
}

export interface PerfilTerreno {
  nome: string;
  /** Em ordem crescente de estaca (como o Civil 3D exporta). */
  pontos: PontoPerfil[];
}

export interface CurvaVertical {
  tipo: "parabolica" | "circular";
  comprimento: number;
}

export interface Piv {
  estaca: number;
  cota: number;
  curva: CurvaVertical | null;
}

export interface Greide {
  nome: string;
  pivs: Piv[];
}

export interface Alinhamento {
  nome: string;
  /** Atributo `length` do alinhamento. */
  comprimento: number;
  estacaInicial: number;
  /** Vazio quando `erro` está preenchido. */
  elementos: Elemento[];
  perfisTerreno: PerfilTerreno[];
  greides: Greide[];
  /** Não nulo: o alinhamento não pôde ser lido (ex.: espiral). Os outros seguem válidos. */
  erro: string | null;
  avisos: string[];
}

export interface SistemaCoordenadas {
  texto: string;
  fuso: number | null;
  hemisferio: "N" | "S" | null;
}

export interface DadosLandXml {
  versao: string;
  unidadeLinear: "meter";
  sistemaCoordenadas: SistemaCoordenadas | null;
  alinhamentos: Alinhamento[];
  /** Avisos do arquivo como um todo (versão diferente de 1.2 etc.). */
  avisos: string[];
}

export type ResultadoLandXml = { ok: true; dados: DadosLandXml } | { ok: false; erro: string };

export interface PontoEixo extends Ponto {
  estaca: number;
}
