// SHA-256 incremental, puro (sem Node, sem WebCrypto): `update` recebe pedaços de qualquer tamanho, `digest` fecha.
// Existe porque a WebCrypto só calcula de uma vez, sobre o conteúdo inteiro, e o arquivo da carga não cabe todo na memória do navegador.
// Paridade com `node:crypto` provada em `__tests__/sha256.test.ts`.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export class Sha256 {
  private h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private bloco = new Uint8Array(64);
  private nBloco = 0;
  private total = 0;
  private w = new Uint32Array(64);
  private fechado = false;

  update(dados: Uint8Array): this {
    if (this.fechado) throw new Error("Sha256: update depois de digest");
    this.total += dados.length;
    let i = 0;
    if (this.nBloco > 0) {
      const n = Math.min(64 - this.nBloco, dados.length);
      this.bloco.set(dados.subarray(0, n), this.nBloco);
      this.nBloco += n;
      i = n;
      if (this.nBloco < 64) return this;
      this.comprimir(this.bloco, 0);
      this.nBloco = 0;
    }
    for (; i + 64 <= dados.length; i += 64) this.comprimir(dados, i);
    if (i < dados.length) {
      this.bloco.set(dados.subarray(i), 0);
      this.nBloco = dados.length - i;
    }
    return this;
  }

  /** Fecha o cálculo e devolve os 32 bytes do resumo. Só pode ser chamado uma vez. */
  digest(): Uint8Array {
    if (this.fechado) throw new Error("Sha256: digest já chamado");
    this.fechado = true;
    const bits = this.total * 8;
    const resto = new Uint8Array(this.nBloco <= 55 ? 64 : 128);
    resto.set(this.bloco.subarray(0, this.nBloco), 0);
    resto[this.nBloco] = 0x80;
    const dv = new DataView(resto.buffer);
    dv.setUint32(resto.length - 8, Math.floor(bits / 0x100000000));
    dv.setUint32(resto.length - 4, bits >>> 0);
    for (let i = 0; i < resto.length; i += 64) this.comprimir(resto, i);
    const saida = new Uint8Array(32);
    const sv = new DataView(saida.buffer);
    for (let i = 0; i < 8; i++) sv.setUint32(4 * i, this.h[i]);
    return saida;
  }

  /** Como `digest`, em hexadecimal minúsculo. */
  digestHex(): string {
    let s = "";
    for (const b of this.digest()) s += (b < 16 ? "0" : "") + b.toString(16);
    return s;
  }

  private comprimir(d: Uint8Array, ini: number): void {
    const w = this.w;
    for (let t = 0; t < 16; t++) {
      const j = ini + 4 * t;
      w[t] = ((d[j] << 24) | (d[j + 1] << 16) | (d[j + 2] << 8) | d[j + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15];
      const b = w[t - 2];
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, dd, e, f, g, h] = this.h;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (dd + t1) >>> 0;
      dd = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    const H = this.h;
    H[0] += a;
    H[1] += b;
    H[2] += c;
    H[3] += dd;
    H[4] += e;
    H[5] += f;
    H[6] += g;
    H[7] += h;
  }
}

/** Resumo SHA-256 (hex minúsculo) de um bloco de bytes de uma vez. */
export function sha256Hex(dados: Uint8Array): string {
  return new Sha256().update(dados).digestHex();
}
