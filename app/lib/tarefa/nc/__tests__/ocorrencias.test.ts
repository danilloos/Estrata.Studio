import { describe, it, expect } from "vitest";
import { aberturaDaOrigem, codigoCargaNoTexto, montarOcorrencias, PREFIXO_OCORRENCIA_LOCALIZACAO } from "../ocorrencias";

describe("codigoCargaNoTexto", () => {
  it("acha o código XXXX-XXXX do alfabeto da carga", () => {
    expect(codigoCargaNoTexto("Ocorrência de localização: carga GPSA-AA5K emitida sem a localização")).toBe("GPSA-AA5K");
    expect(codigoCargaNoTexto("sem código aqui")).toBeNull();
    expect(codigoCargaNoTexto("ABCD-01IL")).toBeNull(); // 0, 1, I, L fora do alfabeto
  });
});

describe("aberturaDaOrigem (origem_id da NC de localização = 'localizacao:<saída>')", () => {
  it("devolve o id da saída que abriu a NC", () => {
    expect(aberturaDaOrigem("localizacao:s1")).toBe("s1");
    expect(aberturaDaOrigem("s1")).toBeNull();
    expect(aberturaDaOrigem(null)).toBeNull();
  });
});

describe("montarOcorrencias (DECISÃO-82: ocorrências com código e link do ticket)", () => {
  const P = PREFIXO_OCORRENCIA_LOCALIZACAO;
  const saidas = [
    { id: "s1", codigo: "GPSA-AA4N", data_hora: "2026-12-01T10:00:00Z" },
    { id: "s2", codigo: "GPSA-AA5K", data_hora: "2026-12-01T11:00:00Z" },
    { id: "s3", codigo: "GPSA-AA7F", data_hora: "2026-12-01T11:30:00Z" },
  ];
  const comentarios = [
    { id: "c1", conteudo: `${P}carga GPSA-AA5K emitida sem a localização do celular.`, criado_em: "2026-12-01T11:00:01Z" },
    { id: "c2", conteudo: `${P}carga GPSA-AA6H emitida sem a localização do celular.`, criado_em: "2026-12-01T12:00:00Z" },
    // chat comum, mesmo citando um código: NÃO é ocorrência
    { id: "c3", conteudo: "Conferido com a usina a carga GPSA-AA4N.", criado_em: "2026-12-01T13:00:00Z" },
  ];

  it("abertura pela saída da origem + só os comentários gerados pelo banco; link do ticket com login se a saída é visível", () => {
    const o = montarOcorrencias(comentarios, saidas, "s1");
    expect(o.map((x) => [x.codigo, x.href, x.abertura])).toEqual([
      ["GPSA-AA4N", "/saidas?ticket=s1", true],
      ["GPSA-AA5K", "/saidas?ticket=s2", false],
      // saída que a RLS não mostra: link do ticket público
      ["GPSA-AA6H", "/c/GPSA-AA6H", false],
    ]);
    expect(o[1].texto).toContain("GPSA-AA5K");
  });

  it("nenhuma abertura deduzida: saída ligada sem ser a da origem não vira 'abriu a NC'", () => {
    const o = montarOcorrencias([], saidas, null);
    expect(o).toEqual([]);
  });

  it("a saída da origem invisível (RLS) não inventa abertura", () => {
    expect(montarOcorrencias([], saidas, "s9")).toEqual([]);
  });
});
