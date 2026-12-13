/**
 * T-250 — código único da carga (DECISÃO-69): 8 sinais `XXXX-XXXX`,
 * alfabeto de 30 sem sinais ambíguos, 7 sorteados + 1 de conferência Luhn mod 30.
 */
import { describe, it, expect } from "vitest";
import {
  ALFABETO_CARGA,
  conferirCodigoCarga,
  digitoConferencia,
  gerarCodigoCarga,
  normalizarCodigoCarga,
} from "./codigo";

describe("alfabeto", () => {
  it("tem 30 sinais e nenhum ambíguo", () => {
    expect(ALFABETO_CARGA).toHaveLength(30);
    for (const ch of "01OILU") expect(ALFABETO_CARGA).not.toContain(ch);
    expect(new Set(ALFABETO_CARGA).size).toBe(30);
  });
});

describe("gerarCodigoCarga", () => {
  it("formato XXXX-XXXX, só sinais do alfabeto, e confere", () => {
    for (let i = 0; i < 200; i++) {
      const c = gerarCodigoCarga();
      expect(c).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/);
      expect(conferirCodigoCarga(c)).toEqual({ ok: true, codigo: c });
    }
  });

  it("usa a fonte de aleatoriedade recebida (determinístico em teste)", () => {
    const zeros = () => new Uint32Array(7); // índice 0 = "2"
    const c = gerarCodigoCarga(zeros);
    expect(c.slice(0, 8)).toBe("2222-222");
    expect(conferirCodigoCarga(c).ok).toBe(true);
  });

  // 10 mil sorteios em 30^7 ≈ 2,2·10^10: a chance de UMA repetição é ~0,23 % (aniversário:
  // C(10000,2)/30^7), por isso "zero repetições" falhava de vez em quando sem defeito nenhum.
  // Limite estatístico: ≤ 2 repetições (chance de 3 ou mais ≈ 2·10^-9). Um gerador quebrado
  // (pouca entropia, semente fixa) repete muito mais e continua sendo pego. A unicidade de
  // verdade é do banco (índice único + novos candidatos, 40001).
  it("10 mil sorteios: todos no alfabeto, todos conferem e repetição só no limite estatístico", () => {
    const vistos = new Set<string>();
    const N = 10_000;
    for (let i = 0; i < N; i++) {
      const c = gerarCodigoCarga();
      expect(conferirCodigoCarga(c).ok).toBe(true);
      vistos.add(c);
    }
    expect(N - vistos.size).toBeLessThanOrEqual(2);
  });
});

describe("conferirCodigoCarga", () => {
  const corpo = "K7M29QX";
  const valido = `${corpo.slice(0, 4)}-${corpo.slice(4)}${digitoConferencia(corpo)}`;

  it("aceita minúsculas, sem hífen e com espaços, e devolve formatado", () => {
    const cru = valido.replace("-", " ").toLowerCase();
    expect(conferirCodigoCarga(cru)).toEqual({ ok: true, codigo: valido });
    expect(normalizarCodigoCarga(" k7m2 - 9qx ")).toBe("K7M29QX");
  });

  it("recusa tamanho errado", () => {
    expect(conferirCodigoCarga("K7M2-9QX")).toMatchObject({ ok: false, motivo: "tamanho" });
  });

  it("recusa sinal fora do alfabeto e diz qual", () => {
    expect(conferirCodigoCarga("K7M2-0QX4")).toMatchObject({ ok: false, motivo: "sinal", sinal: "0" });
    expect(conferirCodigoCarga("K7M2-IQX4")).toMatchObject({ ok: false, motivo: "sinal", sinal: "I" });
  });

  it("acusa toda troca de um sinal", () => {
    const c = valido.replace("-", "");
    for (let pos = 0; pos < 8; pos++) {
      for (const ch of ALFABETO_CARGA) {
        if (ch === c[pos]) continue;
        const errado = c.slice(0, pos) + ch + c.slice(pos + 1);
        expect(conferirCodigoCarga(errado).ok, `${errado}`).toBe(false);
      }
    }
  });

  it("acusa inversão de dois vizinhos diferentes (quase toda; Luhn mod N)", () => {
    let pegou = 0;
    let total = 0;
    for (let k = 0; k < 300; k++) {
      const c = gerarCodigoCarga().replace("-", "");
      for (let pos = 0; pos < 7; pos++) {
        if (c[pos] === c[pos + 1]) continue;
        total++;
        const trocado = c.slice(0, pos) + c[pos + 1] + c[pos] + c.slice(pos + 2);
        if (!conferirCodigoCarga(trocado).ok) pegou++;
      }
    }
    expect(pegou / total).toBeGreaterThan(0.95);
  });
});
