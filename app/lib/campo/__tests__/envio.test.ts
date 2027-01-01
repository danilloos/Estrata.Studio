// @vitest-environment node
/** Gravação do aplicativo de campo: o que vira coluna, o que é recusa definitiva e o que o aparelho deve tentar de novo. */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  rpc: {} as Record<string, Resp>,
  rpcChamadas: [] as { nome: string; args: Record<string, unknown> }[],
  /** Respostas por "tabela.operação", consumidas em ordem. */
  fila: {} as Record<string, Resp[]>,
  escritas: [] as { alvo: string; valores: Record<string, unknown> }[],
  uploads: [] as { caminho: string; opcoes: unknown }[],
  uploadErro: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }), autorizar: vi.fn(), podeAdministrar: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, args: Record<string, unknown>) => {
      h.rpcChamadas.push({ nome, args });
      return h.rpc[nome] ?? { data: null, error: null };
    },
    from: (tabela: string) => {
      let op = "select";
      const c: Record<string, unknown> = {};
      for (const k of ["eq", "is", "maybeSingle", "select", "order", "limit"]) c[k] = () => c;
      for (const k of ["insert", "update"]) {
        c[k] = (valores: Record<string, unknown>) => {
          op = k;
          h.escritas.push({ alvo: `${tabela}.${k}`, valores });
          return c;
        };
      }
      c.then = (ok: (r: Resp) => unknown) => Promise.resolve(h.fila[`${tabela}.${op}`]?.shift() ?? { data: null, error: null }).then(ok);
      return c;
    },
    storage: {
      from: () => ({
        upload: async (caminho: string, _f: unknown, opcoes: unknown) => {
          h.uploads.push({ caminho, opcoes });
          return { data: null, error: h.uploadErro };
        },
      }),
    },
  }),
}));

import { aplicarOpCampo, guardarFotoCampo } from "../envio";
import { CAMPO_OP_SCHEMA } from "../protocolo";

const G = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const PONTO = { type: "Point", coordinates: [-39.1, -8.1] };
const camada = (n: number, extra: object = {}) => ({
  id: G(50 + n), ordem: n, funcao: "revestimento", materialCod: "concreto_asfaltico", descricao: `Camada ${n}`, espessuraCm: 5, estados: ["sem_alteracao_visivel"], estadosVisuais: [], ...extra,
});
const local = { projetoId: G(1), rodovia: "BR-000", km: 12.5, lado: "LD", pavPista: "principal", pavTipoPista: "simples", pavFaixa: "faixa_1", pavSentido: "crescente" };
const op = (extra: object) => CAMPO_OP_SCHEMA.parse(extra);
const janela = (extra: object = {}) =>
  op({
    kind: "janela_dados", sondagemId: G(3), registradoEm: "2026-12-26T01:30:00.000Z", codigoProvisorio: "J-7K2M-01", ...local, comprimentoCm: 40, larguraCm: 30,
    defeitos: ["sem_defeito"], camadas: [camada(2, { espessuraCm: 7 }), camada(1, { espessuraCm: 10 })], ...extra,
  });
const testemunho = (extra: object = {}) =>
  op({ kind: "testemunho_dados", sondagemId: G(5), registradoEm: "2026-12-26T12:00:00.000Z", codigoProvisorio: "T-7K2M-01", ...local, camadas: [camada(1)], ...extra });
const concluir = (extra: object = {}) => op({ kind: "testemunho_concluir", sondagemId: G(5), extraidoEm: "2026-12-26T12:00:00.000Z", ...extra });
const envio = () => h.rpcChamadas.find((c) => c.nome === "fn_sync_sondagem_campo")!.args as { p_sondagem: Record<string, unknown>; p_camadas: Record<string, unknown>[]; p_dado: unknown };
const falha = (code: string, message = "x") => ({ data: null, error: { code, message } });

beforeEach(() => {
  h.rpcChamadas.length = h.escritas.length = h.uploads.length = 0;
  h.fila = {};
  h.uploadErro = null;
  h.rpc = {
    malha_ponto_no_km: { data: PONTO, error: null },
    fn_sync_sondagem_campo: { data: { id: G(3), codigo: "J-7K2M-01", inserted: true }, error: null },
    pode_escrever_projeto: { data: true, error: null },
  };
});

describe("registro de janela e testemunho", () => {
  it("janela: código do aparelho, dia de Brasília e profundidade somada na ordem das camadas", async () => {
    const r = await aplicarOpCampo(janela({ latitude: -8.1, longitude: -39.1 }));
    expect(r).toMatchObject({ status: 200, corpo: { ok: true, sondagemId: G(3), codigo: "J-7K2M-01", inserted: true, replay: false } });
    const { p_sondagem: s, p_camadas: c, p_dado } = envio();
    expect(s).toMatchObject({
      id: G(3), projeto_id: G(1), tipo: "pavimento", codigo: "J-7K2M-01", codigo_provisorio: "J-7K2M-01", data_inicio: "2026-12-25", data_fim: "2026-12-25",
      prof_final_m: 0.17, coord_origem: "latlng", janela_comprimento_cm: 40, janela_largura_cm: 30, pav_faixa: "faixa_1",
    });
    expect(c.map((l) => [l.descricao, l.prof_de_m, l.prof_ate_m])).toEqual([["Camada 1", 0, 0.1], ["Camada 2", 0.1, 0.17]]);
    expect(p_dado).toBeNull();
  });

  it("fora da malha, o local informado na pista fica na observação", async () => {
    await aplicarOpCampo(janela({ latitude: -8.1, longitude: -39.1, observacao: "Chuva fraca" }));
    expect(envio().p_sondagem).toMatchObject({ rodovia: null, km: null });
    expect(envio().p_sondagem.observacao).toMatch(/^Chuva fraca\nLocal informado em campo: BR-000, km 12/);
  });

  it("testemunho sem etiqueta não manda código: o banco gera; com etiqueta, manda o reservado", async () => {
    await aplicarOpCampo(testemunho({ latitude: -8.1, longitude: -39.1, tracoDosagem: "T-1" }));
    expect(envio().p_sondagem).not.toHaveProperty("codigo");
    expect(envio().p_sondagem.codigo_provisorio).toBe("T-7K2M-01");
    expect(envio().p_dado).toEqual({ data_camada: null, carga_nota_fiscal: null, traco_dosagem: "T-1" });
    h.rpcChamadas.length = 0;
    await aplicarOpCampo(testemunho({ latitude: -8.1, longitude: -39.1, codigoReservado: "CPA-0012" }));
    expect(envio().p_sondagem.codigo).toBe("CPA-0012");
  });

  it("repetição devolve o código já gravado", async () => {
    h.rpc.fn_sync_sondagem_campo = { data: { id: G(5), codigo: "CPA-0009", inserted: false }, error: null };
    expect((await aplicarOpCampo(testemunho({ latitude: -8.1, longitude: -39.1 }))).corpo).toMatchObject({ ok: true, codigo: "CPA-0009", inserted: false, replay: true });
  });

  it("hora no futuro é recusada antes do banco", async () => {
    expect(await aplicarOpCampo(janela({ registradoEm: "2999-01-01T00:00:00.000Z" }))).toMatchObject({ status: 400, corpo: { code: "validation" } });
    expect(h.rpcChamadas).toEqual([]);
  });

  it.each([
    ["42501", 403, "forbidden"],
    ["23505", 409, "stale"],
    ["23514", 400, "validation"],
    ["OB001", 400, "validation"],
    ["28000", 503, "server_error"],
    ["57014", 503, "server_error"],
  ])("erro %s do banco vira %i %s", async (codigo, status, code) => {
    h.rpc.fn_sync_sondagem_campo = falha(codigo);
    expect(await aplicarOpCampo(janela({ latitude: -8.1, longitude: -39.1 }))).toMatchObject({ status, corpo: { ok: false, code } });
  });
});

describe("falha passageira ao achar a posição", () => {
  it.each([
    ["só com km", {}, "sondagem_ponto_por_km"],
    ["com coordenada, ao achar a rodovia", { latitude: -8.1, longitude: -39.1 }, "sondagem_km_por_ponto"],
    ["com coordenada, ao conferir o km", { latitude: -8.1, longitude: -39.1 }, "sondagem_ponto_por_km"],
  ])("%s: não recusa nem grava pela metade", async (_n, extra, rpc) => {
    h.rpc[rpc] = falha("57014");
    expect(await aplicarOpCampo(janela(extra))).toMatchObject({ status: 503, corpo: { code: "server_error" } });
    expect(h.rpcChamadas.some((c) => c.nome === "fn_sync_sondagem_campo")).toBe(false);
  });

  it("sem coordenada e sem malha no km: recusa, porque não há onde pôr o ponto", async () => {
    expect(await aplicarOpCampo(janela())).toMatchObject({ status: 400, corpo: { code: "validation" } });
  });
});

describe("conclusão do testemunho", () => {
  it("marca a extração e o fechamento do furo num passo", async () => {
    h.fila["testemunho_dado.update"] = [{ data: [{ id: "d" }], error: null }];
    const r = await aplicarOpCampo(concluir({ tapadoEm: "2026-12-26T12:30:00.000Z", tapamentoMaterial: "cbuq" }));
    expect(r).toMatchObject({ status: 200, corpo: { ok: true, applied: true } });
    expect(h.escritas).toEqual([
      { alvo: "testemunho_dado.update", valores: { extraido_em: "2026-12-26T12:00:00.000Z", extraido_por: "u1", tapado_em: "2026-12-26T12:30:00.000Z", tapado_por: "u1", tapamento_material: "cbuq" } },
    ]);
  });

  it("sem a foto da pista, espera: não é recusa definitiva", async () => {
    h.fila["testemunho_dado.update"] = [falha("23514", "Para marcar como extraído, anexe a foto da pista.")];
    expect(await aplicarOpCampo(concluir())).toMatchObject({ status: 409, corpo: { code: "aguardando" } });
  });

  it("já extraído: não troca a hora e só completa o furo que faltava", async () => {
    h.fila["testemunho_dado.update"] = [{ data: [], error: null }, { data: [{ id: "d" }], error: null }];
    h.fila["testemunho_dado.select"] = [{ data: { extraido_em: "2026-12-26T11:00:00Z", tapado_em: null }, error: null }];
    const r = await aplicarOpCampo(concluir({ tapadoEm: "2026-12-26T12:30:00.000Z", tapamentoMaterial: "cbuq" }));
    expect(r.corpo).toMatchObject({ ok: true, replay: true });
    expect(h.escritas[1]!.valores).not.toHaveProperty("extraido_em");
  });

  it("registro que ainda não chegou: espera; visível sem poder gravar: 403; leitura falhou: 503", async () => {
    expect((await aplicarOpCampo(concluir())).corpo).toMatchObject({ code: "aguardando" });
    h.fila["testemunho_dado.select"] = [{ data: { extraido_em: null, tapado_em: null }, error: null }, falha("57014")];
    expect((await aplicarOpCampo(concluir())).status).toBe(403);
    expect((await aplicarOpCampo(concluir())).status).toBe(503);
  });
});

describe("foto do campo", () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0])], "foto.png", { type: "image/png" });
  const foto = { id: G(9), sondagemId: G(5), tipo: "foto_pista_testemunho" as const };
  const alvo = (tipo = "testemunho") => (h.fila["sondagem.select"] = [{ data: { tenant_id: "t1", projeto_id: G(1), tipo }, error: null }]);

  it("grava em caminho fixo pelo id e registra a linha com o mesmo id", async () => {
    alvo();
    expect(await guardarFotoCampo(foto, png())).toMatchObject({ status: 200, corpo: { ok: true, inserted: true, replay: false } });
    expect(h.uploads).toEqual([{ caminho: `t1/${G(5)}/${G(9)}-foto`, opcoes: expect.objectContaining({ upsert: true, contentType: "image/png" }) }]);
    expect(h.escritas[0]).toMatchObject({ alvo: "sondagem_anexo.insert", valores: { id: G(9), tipo: "foto_pista_testemunho", criado_por: "u1" } });
  });

  it("foto já registrada não sobe outra vez", async () => {
    alvo();
    h.fila["sondagem_anexo.select"] = [{ data: { id: G(9) }, error: null }];
    expect((await guardarFotoCampo(foto, png())).corpo).toMatchObject({ ok: true, replay: true });
    expect(h.uploads).toEqual([]);
  });

  it("dois envios ao mesmo tempo: o segundo encontra a linha e responde ok", async () => {
    alvo();
    h.fila["sondagem_anexo.insert"] = [falha("23505")];
    expect((await guardarFotoCampo(foto, png())).corpo).toMatchObject({ ok: true, inserted: false, replay: true });
  });

  it("sem permissão, tipo errado e arquivo que não é imagem não gastam armazenamento", async () => {
    alvo();
    h.rpc.pode_escrever_projeto = { data: false, error: null };
    expect((await guardarFotoCampo(foto, png())).status).toBe(403);
    alvo("pavimento");
    expect((await guardarFotoCampo(foto, png())).status).toBe(400);
    expect((await guardarFotoCampo(foto, new File(["%PDF-1.7 texto longo"], "a.pdf"))).status).toBe(400);
    expect((await guardarFotoCampo(foto, png())).corpo).toMatchObject({ code: "aguardando" });
    expect(h.uploads).toEqual([]);
  });

  it("falha de leitura da permissão ou do armazenamento é passageira", async () => {
    alvo();
    h.rpc.pode_escrever_projeto = falha("57014");
    expect((await guardarFotoCampo(foto, png())).status).toBe(503);
    alvo();
    h.rpc.pode_escrever_projeto = { data: true, error: null };
    h.uploadErro = { message: "fora" };
    expect((await guardarFotoCampo(foto, png())).status).toBe(503);
    expect(h.escritas).toEqual([]);
  });
});
