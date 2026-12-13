import { describe, it, expect } from "vitest";
import {
  FILTRO_PADRAO, SEM_TIPO, SITUACOES, contarPorSituacao, contarPorTipoToken, enquadramento,
  filtrarObras, filtroDeParams, filtroParaParams, normalizarSituacao, obrasParaGeoJson,
  pontoMarcador, proximoCaminhoSeguro, temLocalizacao, tokenTipo, type ObraEscolha,
} from "../escolha";

function obra(p: Partial<ObraEscolha> & { id: string }): ObraEscolha {
  return {
    nome: `Obra ${p.id}`, codigo: null, role: "operador", situacao: "ativo",
    projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null, ...p,
  };
}
const faixa = (rodovia: string, a: number, b: number, linha: [number, number][] | null = null) =>
  ({ id: `${rodovia}-${a}`, rodovia, km_inicial: a, km_final: b, sentido: null, linha });
const TODAS = { ...FILTRO_PADRAO, situacoes: ["ativo", "pausado", "encerrado"] as const };

describe("normalizarSituacao", () => {
  it("aceita o vocabulário e trata o resto como encerrado", () => {
    expect(normalizarSituacao("pausado")).toBe("pausado");
    expect(normalizarSituacao(null)).toBe("encerrado");
    expect(normalizarSituacao("arquivado")).toBe("encerrado");
  });
});

describe("filtrarObras", () => {
  const obras = [
    obra({ id: "a", nome: "Restauração Canudos", codigo: "RS-01", faixas: [faixa("BR-116", 100, 150)] }),
    obra({ id: "b", nome: "Acostamento Euclides", situacao: "pausado", projeto_id: "p2", faixas: [faixa("BR-116", 150, 200), faixa("BR-324", 10, 20)] }),
    obra({ id: "c", nome: "Ponte velha", situacao: "encerrado" }),
  ];
  it("padrão esconde encerradas", () => {
    expect(filtrarObras(obras, FILTRO_PADRAO).map((o) => o.id)).toEqual(["a", "b"]);
  });
  it("nenhuma situação marcada = nenhuma obra", () => {
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, situacoes: [] })).toEqual([]);
  });
  it("concessão", () => {
    expect(filtrarObras(obras, { ...TODAS, situacoes: [...TODAS.situacoes], concessao: "p2" }).map((o) => o.id)).toEqual(["b"]);
  });
  it("km: entra se alguma faixa cruza o intervalo, borda incluída", () => {
    const f = { ...FILTRO_PADRAO, rodovia: "BR-116", kmDe: 150, kmAte: 150 };
    expect(filtrarObras(obras, f).map((o) => o.id)).toEqual(["a", "b"]);
  });
  it("km invertido é reordenado", () => {
    const f = { ...FILTRO_PADRAO, rodovia: "BR-116", kmDe: 200, kmAte: 160 };
    expect(filtrarObras(obras, f).map((o) => o.id)).toEqual(["b"]);
  });
  it("rodovia sem km filtra só pela rodovia; km sem rodovia vale para qualquer rodovia", () => {
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, rodovia: "BR-324" }).map((o) => o.id)).toEqual(["b"]);
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, kmDe: 5, kmAte: 15 }).map((o) => o.id)).toEqual(["b"]);
  });
  it("busca ignora acento e caixa, em nome e código", () => {
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, q: "restauracao" }).map((o) => o.id)).toEqual(["a"]);
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, q: "rs-01" }).map((o) => o.id)).toEqual(["a"]);
  });
  it("filtros combinam por E", () => {
    expect(filtrarObras(obras, { ...FILTRO_PADRAO, rodovia: "BR-116", q: "euclides" }).map((o) => o.id)).toEqual(["b"]);
  });
});

describe("contagem, localização e GeoJSON", () => {
  const comLinha = obra({ id: "l", faixas: [faixa("BR-116", 1, 2, [[-39, -10], [-39.1, -10.2]])] });
  const comPonto = obra({ id: "p", situacao: "pausado", ponto: [-40, -11] });
  const semNada = obra({ id: "s", situacao: "encerrado", faixas: [faixa("BR-116", 5, 5)] });
  it("conta as três situações, inclusive zero", () => {
    expect(contarPorSituacao([comLinha, comPonto])).toEqual({ ativo: 1, pausado: 1, encerrado: 0 });
  });
  it("temLocalizacao", () => {
    expect([comLinha, comPonto, semNada].map(temLocalizacao)).toEqual([true, true, false]);
  });
  it("linha por faixa com geometria, um marcador por obra localizada, nada para obra sem localização", () => {
    const fc = obrasParaGeoJson([comLinha, comPonto, semNada]);
    expect(fc.features.map((f) => [f.geometry.type, f.properties?.obraId, f.properties?.situacao])).toEqual([
      ["LineString", "l", "ativo"], ["Point", "l", "ativo"], ["Point", "p", "pausado"],
    ]);
  });
  it("enquadramento cobre linhas e pontos; vazio → null", () => {
    expect(enquadramento([comLinha, comPonto])).toEqual([[-40, -11], [-39, -10]]);
    expect(enquadramento([semNada])).toBeNull();
  });

  it("enquadramento aguenta 200 mil pontos (sem spread de argumentos)", () => {
    const linha = Array.from({ length: 200_000 }, (_, i) => [i / 1000, -i / 1000] as [number, number]);
    const grande = obra({ id: "g", faixas: [faixa("BR-1", 0, 1, linha)] });
    expect(enquadramento([grande])).toEqual([[0, -199.999], [199.999, -0]]);
  });
});

describe("URL", () => {
  it("vai e volta", () => {
    const f = { situacoes: ["encerrado" as const], concessao: "p2", rodovia: "BR-116", kmDe: 10.5, kmAte: 20, q: "ponte", tipos: ["oae"] };
    expect(filtroDeParams(filtroParaParams(f))).toEqual(f);
  });
  it("padrão não escreve nada; params vazios leem o padrão", () => {
    expect(filtroParaParams(FILTRO_PADRAO).toString()).toBe("");
    expect(filtroDeParams(new URLSearchParams())).toEqual(FILTRO_PADRAO);
  });
  it("km com vírgula é aceito; lixo vira null; situação desconhecida é descartada", () => {
    const f = filtroDeParams(new URLSearchParams("km_de=12,5&km_ate=abc&situacao=ativo,xyz"));
    expect([f.kmDe, f.kmAte, f.situacoes]).toEqual([12.5, null, ["ativo"]]);
  });
  it("situacao= (vazio explícito) significa nenhuma", () => {
    expect(filtroDeParams(new URLSearchParams("situacao=")).situacoes).toEqual([]);
  });
});

describe("tipo de obra (T-212)", () => {
  const dup = obra({ id: "a", tipo_chave: "duplicacao", tipo_rotulo: "Duplicação" });
  const cli = obra({ id: "b", tipo_chave: null, tipo_rotulo: "Drenagem" });
  const sem = obra({ id: "c", tipo_chave: null, tipo_rotulo: null });
  it("tokenTipo", () => {
    expect([dup, cli, sem].map(tokenTipo)).toEqual(["duplicacao", "cliente:Drenagem", SEM_TIPO]);
  });
  it("filtra por tipos; lista vazia não restringe", () => {
    const f = { ...FILTRO_PADRAO, situacoes: [...SITUACOES] };
    expect(filtrarObras([dup, cli, sem], f)).toHaveLength(3);
    expect(filtrarObras([dup, cli, sem], { ...f, tipos: ["duplicacao", SEM_TIPO] }).map((o) => o.id)).toEqual(["a", "c"]);
  });
  it("URL: ida e volta e valor vazio", () => {
    const p = filtroParaParams({ ...FILTRO_PADRAO, tipos: ["duplicacao", "cliente:Drenagem"] });
    expect(p.get("tipo")).toBe("duplicacao,cliente:Drenagem");
    expect(filtroDeParams(p).tipos).toEqual(["duplicacao", "cliente:Drenagem"]);
    expect(filtroDeParams(new URLSearchParams("tipo=")).tipos).toEqual([]);
    expect(filtroParaParams(FILTRO_PADRAO).has("tipo")).toBe(false);
  });
  it("contarPorTipoToken ordena por contagem", () => {
    expect(contarPorTipoToken([dup, dup, sem])).toEqual([
      { token: "duplicacao", rotulo: "Duplicação", n: 2 },
      { token: SEM_TIPO, rotulo: "Sem tipo", n: 1 },
    ]);
  });
  it("pontoMarcador: meio da 1ª linha, senão o ponto, senão null", () => {
    const linha: [number, number][] = [[0, 0], [1, 1], [2, 2]];
    expect(pontoMarcador({ ponto: [9, 9], faixas: [faixa("BR-116", 0, 1, linha)] })).toEqual([1, 1]);
    expect(pontoMarcador({ ponto: [9, 9], faixas: [faixa("BR-116", 0, 1, null)] })).toEqual([9, 9]);
    expect(pontoMarcador({ ponto: null, faixas: [] })).toBeNull();
  });
  it("GeoJSON: linha + marcador com ícone", () => {
    const fc = obrasParaGeoJson([{ ...dup, faixas: [faixa("BR-116", 0, 1, [[0, 0], [2, 2]])] }]);
    // T-281: duplicação vira 2 linhas (pista existente + pista nova) por faixa; antes era 1.
    expect(fc.features.map((f) => f.geometry.type)).toEqual(["LineString", "LineString", "Point"]);
    expect(fc.features[2].properties).toEqual({ obraId: "a", situacao: dup.situacao, icone: "duplicacao", marcador: true });
  });
  it("T-282: acesso leva provisoria true|false em linhas e marcador; outros tipos não levam a propriedade", () => {
    const linha = [faixa("BR-116", 0, 1, [[0, 0], [2, 2]])];
    const props = (o: ObraEscolha) => obrasParaGeoJson([o]).features.map((f) => f.properties!.provisoria);
    expect(props({ ...dup, tipo_chave: "acessos", localizacao: "provisoria", faixas: linha })).toEqual([true, true]);
    expect(props({ ...dup, tipo_chave: "acessos", localizacao: "confirmada", faixas: linha })).toEqual([false, false]);
    expect(props({ ...dup, tipo_chave: "acessos", localizacao: null, faixas: linha })).toEqual([false, false]);
    expect(props({ ...dup, faixas: linha })).toEqual([undefined, undefined, undefined]);
  });
});

describe("proximoCaminhoSeguro", () => {
  it("só caminho interno", () => {
    expect(proximoCaminhoSeguro("/fichas/1")).toBe("/fichas/1");
    for (const ruim of [null, "", "https://evil.example", "//evil.example", "/\\evil", "home", "/obras", "/login"]) {
      expect(proximoCaminhoSeguro(ruim)).toBe("/home");
    }
  });

  it("rejeita caracteres de controle que o parser de URL remove (tab/LF/CR)", () => {
    for (const ruim of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\\/evil.example"]) {
      expect(proximoCaminhoSeguro(ruim)).toBe("/home");
    }
  });

  it("/obras e /login com fragmento também voltam para /home", () => {
    expect(proximoCaminhoSeguro("/obras#x")).toBe("/home");
    expect(proximoCaminhoSeguro("/login#x")).toBe("/home");
  });

  it("mantém caminhos internos legítimos (%2F codificado, query e hash)", () => {
    expect(proximoCaminhoSeguro("/%2F/evil.example")).toBe("/%2F/evil.example");
    expect(proximoCaminhoSeguro("/fichas/1?aba=2#x")).toBe("/fichas/1?aba=2#x");
  });
});

describe("T-281 obrasParaGeoJson: traçado por tipo", () => {
  const linhaN: [number, number][] = [[-40, -12], [-40, -11]];
  const fx = (sentido: string | null) => ({ ...faixa("BR-116", 1, 2, linhaN), sentido });
  const linhas = (fc: GeoJSON.FeatureCollection) => fc.features.filter((f) => f.geometry.type === "LineString");
  it("obra sem estilo especial: 1 feature com lado 0, largura 5, sem tracejado (propriedades antigas mantidas)", () => {
    const [f] = linhas(obrasParaGeoJson([obra({ id: "a", faixas: [fx(null)] })]));
    expect(f.properties).toMatchObject({ obraId: "a", situacao: "ativo", lado: 0, largura: 5, tracejada: false });
  });
  it("duplicação com lado da pista nova: 2 features por faixa, uma tracejada", () => {
    const fs = linhas(obrasParaGeoJson([obra({ id: "d", tipo_chave: "duplicacao", lado_pista_nova: "direito", faixas: [fx(null)] })]));
    expect(fs).toHaveLength(2);
    expect(fs.filter((f) => f.properties?.tracejada).map((f) => f.properties?.lado)).toEqual([1]);
    expect(fs.every((f) => f.properties?.obraId === "d" && f.properties?.largura === 3)).toBe(true);
  });
  it("duplicação sem lado: 2 features centradas (±0,75, T-282), ladoInformado false", () => {
    const fs = linhas(obrasParaGeoJson([obra({ id: "d", tipo_chave: "duplicacao", faixas: [fx(null)] })]));
    expect(fs.map((f) => f.properties?.lado).sort()).toEqual([-0.75, 0.75]);
    expect(fs.every((f) => f.properties?.ladoInformado === false)).toBe(true);
  });
  it("vias marginais usa o sentido da faixa; marcador continua 1 por obra", () => {
    const fc = obrasParaGeoJson([obra({ id: "m", tipo_chave: "vias_marginais", faixas: [fx("Norte")] })]);
    expect(linhas(fc).map((f) => f.properties?.lado)).toEqual([1.8]);
    expect(fc.features.filter((f) => f.geometry.type === "Point")).toHaveLength(1);
  });
});
