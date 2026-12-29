import { describe, it, expect } from "vitest";
import { chaveDoGrupo, montarEstruturas, type CamadaEstrutura, type PontoEstrutura } from "../janela_estrutura";

const cam = (funcao: string, materialCod: string | null, espessuraCm: number | null, materialTexto: string | null = null): CamadaEstrutura => ({
  funcao,
  materialCod,
  materialTexto,
  espessuraCm,
});

const CA_BGS = () => [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15), cam("subleito", "solo_estabilizado", null)];

let seq = 0;
function pt(p: Partial<PontoEstrutura> & { km: number }): PontoEstrutura {
  seq += 1;
  return {
    id: `p${seq}`,
    origem: "janela",
    projetoId: "proj1",
    rodovia: "BR-000",
    via: "principal",
    faixa: "faixa_1",
    lado: "LD",
    tipoPista: "dupla",
    sentido: "crescente",
    conferida: true,
    recenciaEm: "2026-01-01T00:00:00Z",
    camadas: CA_BGS(),
    ...p,
  };
}

const unico = (pontos: PontoEstrutura[]) => {
  const g = montarEstruturas(pontos);
  expect(g).toHaveLength(1);
  return g[0];
};

describe("chave do grupo", () => {
  const base = pt({ km: 1 });
  it.each([
    ["mesma chave: faixa diferente na pista", { faixa: "faixa_2" }, true],
    ["rodovia diferente", { rodovia: "BR-111" }, false],
    ["rodovia com caixa e espaço diferentes", { rodovia: " br-000 " }, true],
    ["concessão diferente", { projetoId: "proj2" }, false],
    ["via diferente", { via: "marginal" }, false],
    ["sentido diferente em pista dupla", { sentido: "decrescente" }, false],
    ["sentido diferente em pista simples", { tipoPista: "simples", sentido: "decrescente" }, "simples"],
    ["acostamento é grupo à parte da pista", { faixa: "acostamento" }, false],
  ] as const)("%s", (_n, mudanca, igual) => {
    if (igual === "simples") {
      const a = pt({ km: 1, tipoPista: "simples", sentido: "crescente" });
      const b = pt({ km: 1, ...mudanca });
      expect(chaveDoGrupo(a)).toBe(chaveDoGrupo(b));
      return;
    }
    const outro = pt({ km: 2, ...mudanca });
    if (igual) expect(chaveDoGrupo(outro)).toBe(chaveDoGrupo(base));
    else expect(chaveDoGrupo(outro)).not.toBe(chaveDoGrupo(base));
  });

  it("acostamento esquerdo e direito são grupos separados", () => {
    const ld = pt({ km: 1, faixa: "acostamento", lado: "LD" });
    const le = pt({ km: 1, faixa: "acostamento", lado: "LE" });
    expect(chaveDoGrupo(ld)).not.toBe(chaveDoGrupo(le));
  });

  it("pista simples: acostamento continua separando o sentido", () => {
    const a = pt({ km: 1, faixa: "acostamento", lado: "LD", tipoPista: "simples", sentido: "crescente" });
    const b = pt({ km: 1, faixa: "acostamento", lado: "LD", tipoPista: "simples", sentido: "decrescente" });
    expect(chaveDoGrupo(a)).not.toBe(chaveDoGrupo(b));
  });

  it("via vazia cai em principal", () => {
    expect(chaveDoGrupo(pt({ km: 1, via: null }))).toBe(chaveDoGrupo(pt({ km: 1, via: "principal" })));
  });
});

describe("intervalos entre janelas do mesmo grupo", () => {
  it("assinatura igual: transição linear marcada como estimada", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15)] }),
      pt({ km: 12, camadas: [cam("revestimento", "concreto_asfaltico", 9), cam("base", "brita_graduada", 25)] }),
    ]);
    expect(g.intervalos).toHaveLength(1);
    const i = g.intervalos[0];
    expect(i.tipo).toBe("transicao");
    expect(i.estimado).toBe(true);
    expect(i.deKm).toBe(10);
    expect(i.ateKm).toBe(12);
    expect(i.camadas).toMatchObject([
      { funcao: "revestimento", materialCod: "concreto_asfaltico", de: 5, ate: 9 },
      { funcao: "base", materialCod: "brita_graduada", de: 15, ate: 25 },
    ]);
  });

  it("subleito não entra na assinatura", () => {
    const g = unico([
      pt({ km: 1, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("subleito", "solo_estabilizado", null)] }),
      pt({ km: 2, camadas: [cam("revestimento", "concreto_asfaltico", 6), cam("subleito", "outro", null, "argila X")] }),
    ]);
    expect(g.intervalos[0].tipo).toBe("transicao");
  });

  it("material diferente: mudança de estrutura com motivo", () => {
    const g = unico([
      pt({ km: 1, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15)] }),
      pt({ km: 2, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "solo_cimento", 15)] }),
    ]);
    const i = g.intervalos[0];
    expect(i.tipo).toBe("mudanca_estrutura");
    expect(i.estimado).toBe(false);
    expect(i.motivo).toBe('O material muda na camada Base: de "Brita graduada" para "Solo-cimento".');
    expect(i.camadas).toBeNull();
  });

  it("funções diferentes: mudança de estrutura com motivo", () => {
    const g = unico([
      pt({ km: 1, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15)] }),
      pt({ km: 2, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15), cam("sub_base", "macadame", 20)] }),
    ]);
    expect(g.intervalos[0].tipo).toBe("mudanca_estrutura");
    expect(g.intervalos[0].motivo).toBe('As camadas mudam: de "Revestimento, Base" para "Revestimento, Base, Sub-base".');
  });

  it("texto de Outro compara sem diferenciar caixa nem espaços", () => {
    const g = unico([
      pt({ km: 1, camadas: [cam("base", "outro", 15, "Brita  Corrida")] }),
      pt({ km: 2, camadas: [cam("base", "outro", 17, " brita corrida ")] }),
    ]);
    expect(g.intervalos[0].tipo).toBe("transicao");
  });

  it("Outro com textos diferentes é mudança", () => {
    const g = unico([
      pt({ km: 1, camadas: [cam("base", "outro", 15, "brita corrida")] }),
      pt({ km: 2, camadas: [cam("base", "outro", 15, "bica corrida")] }),
    ]);
    expect(g.intervalos[0].tipo).toBe("mudanca_estrutura");
  });

  it("três janelas: dois intervalos em ordem de km", () => {
    const g = unico([pt({ km: 3 }), pt({ km: 1 }), pt({ km: 2 })]);
    expect(g.pontos.map((p) => p.km)).toEqual([1, 2, 3]);
    expect(g.intervalos.map((i) => [i.deKm, i.ateKm])).toEqual([[1, 2], [2, 3]]);
  });

  it("grupos diferentes não geram intervalo entre si", () => {
    const g = montarEstruturas([pt({ km: 1 }), pt({ km: 2, via: "marginal" })]);
    expect(g).toHaveLength(2);
    for (const x of g) expect(x.intervalos).toHaveLength(0);
  });
});

describe("rascunho e janela antiga", () => {
  it("rascunho entra, marcado, e marca o intervalo", () => {
    const g = unico([pt({ km: 1 }), pt({ km: 2, conferida: false })]);
    expect(g.pontos.map((p) => p.rascunho)).toEqual([false, true]);
    expect(g.intervalos[0].rascunho).toBe(true);
  });

  it("janela antiga sem faixa, sentido e via entra como pista, incompleta", () => {
    const g = unico([pt({ km: 1, via: null, faixa: null, sentido: null, tipoPista: null, lado: null })]);
    expect(g.plataforma).toBe("pista");
    expect(g.pontos[0].incompleto).toBe(true);
    expect(g.pontos[0].rascunho).toBe(false);
  });

  it("janela antiga e janela nova só ficam juntas quando a chave bate", () => {
    const g = montarEstruturas([
      pt({ km: 1, via: null, faixa: null, sentido: null, tipoPista: null, lado: null }),
      pt({ km: 2 }),
    ]);
    expect(g).toHaveLength(2);
  });

  it("camada sem espessura deixa o ponto incompleto", () => {
    const g = unico([pt({ km: 1, camadas: [cam("revestimento", "concreto_asfaltico", null)] })]);
    expect(g.pontos[0].incompleto).toBe(true);
  });

  it("espessura total soma revestimento, base, sub-base e reforço", () => {
    const g = unico([
      pt({
        km: 1,
        camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15), cam("sub_base", "macadame", 20), cam("reforco", "solo_estabilizado", 10), cam("subleito", "solo_estabilizado", 100)],
      }),
    ]);
    expect(g.pontos[0].espessuraTotalCm).toBe(50);
  });
});

describe("mesmo km no mesmo grupo", () => {
  it("avisa e vale a mais recente", () => {
    const velha = pt({ km: 5, recenciaEm: "2026-01-01T00:00:00Z", camadas: [cam("revestimento", "concreto_asfaltico", 4)] });
    const nova = pt({ km: 5, recenciaEm: "2026-02-01T00:00:00Z", camadas: [cam("revestimento", "concreto_asfaltico", 6)] });
    const g = unico([nova, velha]);
    expect(g.pontos).toHaveLength(1);
    expect(g.pontos[0].id).toBe(nova.id);
    expect(g.pontos[0].camadas[0].espessuraCm).toBe(6);
    const a = g.avisos.filter((x) => x.tipo === "km_duplicado");
    expect(a).toHaveLength(1);
    expect(a[0].ids.sort()).toEqual([nova.id, velha.id].sort());
  });

  it("empate de data: desempata pelo id, sempre o mesmo resultado", () => {
    const a = pt({ km: 5, id: "a" });
    const b = pt({ km: 5, id: "b" });
    expect(unico([a, b]).pontos[0].id).toBe("b");
    expect(unico([b, a]).pontos[0].id).toBe("b");
  });

  it("km muito próximo (diferença de arredondamento) conta como o mesmo", () => {
    const g = unico([pt({ km: 5.0001 }), pt({ km: 5.0004 })]);
    expect(g.pontos).toHaveLength(1);
  });

  it("km diferente não avisa", () => {
    expect(unico([pt({ km: 5 }), pt({ km: 5.1 })]).avisos).toEqual([]);
  });
});

describe("testemunho sobre a janela", () => {
  const core = (km: number, camadas: CamadaEstrutura[], extra: Partial<PontoEstrutura> = {}) =>
    pt({ km, origem: "testemunho", camadas, ...extra });

  it("no mesmo km sobrescreve só a espessura das camadas que mostra; material fica da janela", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15)] }),
      core(10, [cam("revestimento", "tratamento_superficial", 5.5)]),
    ]);
    const p = g.pontos[0];
    expect(p.origem).toBe("janela+testemunho");
    expect(p.camadas[0]).toMatchObject({ funcao: "revestimento", materialCod: "concreto_asfaltico", espessuraCm: 5.5, fonte: "testemunho" });
    expect(p.camadas[1]).toMatchObject({ funcao: "base", espessuraCm: 15, fonte: "janela" });
  });

  it("camada que a janela não tem é acrescentada, na ordem do pavimento", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "brita_graduada", 15)] }),
      core(10, [cam("sub_base", "macadame", 20)]),
    ]);
    expect(g.pontos[0].camadas.map((c) => c.funcao)).toEqual(["revestimento", "base", "sub_base"]);
    expect(g.pontos[0].camadas[2].fonte).toBe("testemunho");
  });

  it("avisa quando janela e testemunho diferem em mais de 1 cm", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 5)] }),
      core(10, [cam("revestimento", "concreto_asfaltico", 6.5)]),
    ]);
    const a = g.avisos.filter((x) => x.tipo === "divergencia_janela_testemunho");
    expect(a).toHaveLength(1);
    expect(a[0].mensagem).toBe("No km 10,000, Revestimento: a janela mede 5 cm e o testemunho mede 6,5 cm. Vale o testemunho.");
  });

  it("exatamente 1 cm de diferença não avisa", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 5)] }),
      core(10, [cam("revestimento", "concreto_asfaltico", 6)]),
    ]);
    expect(g.avisos).toEqual([]);
  });

  it("testemunho sem janela no km não vira nó do intervalo", () => {
    const g = unico([
      pt({ km: 10 }),
      pt({ km: 20 }),
      core(15, [cam("revestimento", "concreto_asfaltico", 7)]),
    ]);
    expect(g.intervalos).toHaveLength(1);
    expect(g.intervalos[0]).toMatchObject({ deKm: 10, ateKm: 20 });
    expect(g.pontos.find((p) => p.km === 15)?.origem).toBe("testemunho");
  });

  it("testemunho dentro de uma transição completa as camadas que não mostra, como estimadas", () => {
    const g = unico([
      pt({ km: 10, camadas: [cam("revestimento", "concreto_asfaltico", 4), cam("base", "brita_graduada", 10)] }),
      pt({ km: 20, camadas: [cam("revestimento", "concreto_asfaltico", 8), cam("base", "brita_graduada", 20)] }),
      core(15, [cam("revestimento", "concreto_asfaltico", 7)]),
    ]);
    const p = g.pontos.find((x) => x.km === 15)!;
    expect(p.camadas[0]).toMatchObject({ funcao: "revestimento", espessuraCm: 7, fonte: "testemunho" });
    expect(p.camadas[1]).toMatchObject({ funcao: "base", espessuraCm: 15, fonte: "estimada" });
    expect(p.incompleto).toBe(false);
  });

  it("testemunho fora de transição (mudança ou sem janela) fica incompleto", () => {
    const sem = unico([core(15, [cam("revestimento", "concreto_asfaltico", 7)])]);
    expect(sem.pontos[0].incompleto).toBe(true);
    const mudanca = unico([
      pt({ km: 10, camadas: [cam("base", "brita_graduada", 10)] }),
      pt({ km: 20, camadas: [cam("base", "solo_cimento", 10)] }),
      core(15, [cam("revestimento", "concreto_asfaltico", 7)]),
    ]);
    expect(mudanca.pontos.find((x) => x.km === 15)?.incompleto).toBe(true);
  });

  it("testemunho em rascunho no mesmo km: janela e testemunho conferidos mantêm o rascunho da janela", () => {
    const g = unico([pt({ km: 10, conferida: true }), core(10, [cam("revestimento", "concreto_asfaltico", 5)], { conferida: false })]);
    expect(g.pontos[0].rascunho).toBe(false);
  });

  it("testemunho de outro grupo não toca a janela", () => {
    const g = montarEstruturas([pt({ km: 10 }), core(10, [cam("revestimento", "concreto_asfaltico", 9)], { via: "marginal" })]);
    expect(g).toHaveLength(2);
    const principal = g.find((x) => x.via === "principal")!;
    expect(principal.pontos[0].camadas[0].espessuraCm).toBe(5);
  });
});
