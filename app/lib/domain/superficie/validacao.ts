// Validação dos pontos da carga e montagem dos blocos (desenho B.1), puras: o comando de terminal e a tela de carga usam o mesmo código.
// Sem Node: o resumo sha256 de cada bloco entra por parâmetro (o comando passa `createHash`; a tela passa `sha256Hex`).
import { agruparEmBlocos, chaveDoBloco, montarBloco, quantizar, type Ponto } from "./bloco";
import { BLOCO_LIMITES } from "./constantes";

const INT32_MAX = 2147483647;

/**
 * Faixa de coordenada (metros) que a leitura do banco aceita (migration 0218, `superficie_cota_no_ponto`): leste de 100 000 a 900 000;
 * norte de 6 000 000 a 10 000 000 no hemisfério sul (SIRGAS 2000, 31978 a 31985) e de 0 a 1 200 000 no norte. Ponto fora dela
 * seria gravado e travado, e nunca lido: a carga recusa antes de gravar (saída 3).
 */
export const FAIXA_UTM = {
  leste: { min: 100_000, max: 900_000 },
  norte: { S: { min: 6_000_000, max: 10_000_000 }, N: { min: 0, max: 1_200_000 } },
} as const;

/** `n` e `e` em 0,1 mm (já quantizados). */
export const foraDaFaixaUtm = (n: number, e: number, hemisferio: "S" | "N") => {
  const faixa = FAIXA_UTM.norte[hemisferio];
  return e < FAIXA_UTM.leste.min * 10000 || e > FAIXA_UTM.leste.max * 10000 || n < faixa.min * 10000 || n > faixa.max * 10000;
};

/** Ponto que o bloco não guarda (fora de 0..200 000 blocos, ou cota fora de int32 em 0,1 mm): inválido (desenho C.15). */
export const foraDoBloco = (n: number, e: number, z: number, bn: number, be: number) =>
  n < 0 || e < 0 || bn > BLOCO_LIMITES.indiceMax || be > BLOCO_LIMITES.indiceMax || Math.abs(z) > INT32_MAX;

/**
 * Junta os pontos válidos de todas as <Surface> do arquivo (o bloco (bn, be) é único por arquivo, então não pode sair um por <Surface>).
 * Ficam em vetor tipado (24 bytes por ponto), não em objetos: só um bloco de cada vez vira objeto, na montagem.
 */
export class AcumuladorDePontos {
  xyz = new Float64Array(3 * 4096);
  n = 0;
  /** Pontos recusados por estar fora dos blocos, com cota fora de int32 ou fora da faixa UTM do hemisfério. */
  invalidosFaixa = 0;

  constructor(private readonly hemisferio: "S" | "N") {}

  /** `pontos`: 3 números por ponto (norte, leste, cota), em metros. */
  adicionar(pontos: Float64Array): void {
    for (let i = 0; i < pontos.length; i += 3) {
      const n = quantizar(pontos[i]);
      const e = quantizar(pontos[i + 1]);
      const z = quantizar(pontos[i + 2]);
      const { bn, be } = chaveDoBloco(n, e);
      if (foraDoBloco(n, e, z, bn, be) || foraDaFaixaUtm(n, e, this.hemisferio)) this.invalidosFaixa++;
      else {
        if (3 * this.n + 3 > this.xyz.length) {
          const maior = new Float64Array(Math.ceil((this.xyz.length * 1.5) / 3) * 3);
          maior.set(this.xyz);
          this.xyz = maior;
        }
        this.xyz.set(pontos.subarray(i, i + 3), 3 * this.n++);
      }
    }
  }
}

export interface BlocoMontado {
  bn: number;
  be: number;
  parte: number;
  dados: Uint8Array;
  /** Resumo sha256 (hex) dos `dados`. */
  sha256: string;
}

/**
 * Blocos na ordem (bn, be, parte), com os bytes e o hash de cada um.
 * Ordena os índices por bloco (empate: ordem do arquivo, como a ordenação estável do codec) e entrega cada bloco ao codec sozinho.
 */
export function montarBlocosDoArquivo(xyz: Float64Array, nPontos: number, sha256Hex: (dados: Uint8Array) => string): BlocoMontado[] {
  const chaves = new Float64Array(nPontos);
  for (let i = 0; i < nPontos; i++) {
    const { bn, be } = chaveDoBloco(quantizar(xyz[3 * i]), quantizar(xyz[3 * i + 1]));
    chaves[i] = bn * (BLOCO_LIMITES.indiceMax + 1) + be;
  }
  const ordem = new Uint32Array(nPontos).map((_, i) => i);
  ordem.sort((a, b) => chaves[a] - chaves[b] || a - b);
  const blocos: BlocoMontado[] = [];
  for (let i = 0; i < nPontos; ) {
    let j = i;
    const grupo: Ponto[] = [];
    while (j < nPontos && chaves[ordem[j]] === chaves[ordem[i]]) {
      const k = 3 * ordem[j++];
      grupo.push({ norte: xyz[k], leste: xyz[k + 1], cota: xyz[k + 2] });
    }
    for (const b of agruparEmBlocos(grupo)) {
      const dados = montarBloco(b.pontos);
      blocos.push({ bn: b.bn, be: b.be, parte: b.parte, dados, sha256: sha256Hex(dados) });
    }
    i = j;
  }
  return blocos;
}
