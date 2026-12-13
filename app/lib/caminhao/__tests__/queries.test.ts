import { describe, it, expect, vi, beforeEach } from "vitest";

type Result = { data: unknown; error: unknown };
interface Chamada { tabela: string; op: string; args: unknown[] }

const chamadas: Chamada[] = [];
const rpcChamadas: { nome: string; args: unknown }[] = [];
const uploads: { path: string; opts: unknown }[] = [];
const removidos: string[][] = [];
let rpcResposta: Result = { data: null, error: null };
let respostas: Record<string, Result[]> = {};
let uploadResposta: { error: unknown } = { error: null };

function proximo(tabela: string): Result {
  const fila = respostas[tabela] ?? [];
  return fila.length > 1 ? fila.shift()! : (fila[0] ?? { data: null, error: null });
}

function chain(tabela: string): PromiseLike<Result> & Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update", "eq", "is", "order", "single", "maybeSingle"]) {
    c[op] = (...args: unknown[]) => {
      chamadas.push({ tabela, op, args });
      return c;
    };
  }
  c.then = (resolve: (v: Result) => void) => Promise.resolve(proximo(tabela)).then(resolve);
  return c as PromiseLike<Result> & Record<string, unknown>;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => chain(t),
    rpc: async (nome: string, args: unknown) => {
      rpcChamadas.push({ nome, args });
      return rpcResposta;
    },
    storage: {
      from: () => ({
        upload: async (path: string, _f: unknown, opts: unknown) => {
          uploads.push({ path, opts });
          return uploadResposta;
        },
        remove: async (paths: string[]) => {
          removidos.push(paths);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));

import { criarCaminhao, enviarFotoCaminhao, listCaminhoes, listEmpreiteirasHabilitadas, trocarMotorista } from "../queries";

const VALORES = {
  empreiteira_id: "emp-1",
  placa: "ABC1D23",
  capacidade_t: 20,
  capacidade_m3: 12,
  observacao: undefined,
  motorista_nome: "José Motorista",
  motorista_whatsapp: "5571999998888",
};
const FOTO = new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "f.jpg", { type: "image/jpeg" });

beforeEach(() => {
  chamadas.length = 0;
  rpcChamadas.length = 0;
  uploads.length = 0;
  removidos.length = 0;
  rpcResposta = { data: null, error: null };
  respostas = {};
  uploadResposta = { error: null };
});

describe("criarCaminhao", () => {
  it("chama criar_caminhao (atômica) e devolve o id", async () => {
    rpcResposta = { data: "c-1", error: null };
    expect(await criarCaminhao(VALORES)).toEqual({ id: "c-1" });
    expect(rpcChamadas[0]).toEqual({
      nome: "criar_caminhao",
      args: {
        p_empreiteira: "emp-1", p_placa: "ABC1D23", p_capacidade_t: 20, p_capacidade_m3: 12, p_observacao: null,
        p_motorista_nome: "José Motorista", p_motorista_whatsapp: "5571999998888",
      },
    });
    expect(chamadas).toHaveLength(0);
  });

  it("classifica o erro pelo SQLSTATE: placa repetida, acesso negado, formato", async () => {
    rpcResposta = { data: null, error: { code: "23505", message: "x" } };
    expect(await criarCaminhao(VALORES)).toEqual({ error: "Já existe um caminhão com esta placa neste cliente." });
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect((await criarCaminhao(VALORES)).error).toMatch(/permiss|acesso/i);
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    expect((await criarCaminhao(VALORES)).error).toMatch(/placa|capacidade/i);
  });
});

describe("criarCaminhao — empreiteira não habilitada (DECISÃO-75)", () => {
  it("42501 vira frase de habilitação ou permissão, sem vazar o texto do banco", async () => {
    rpcResposta = { data: null, error: { code: "42501", message: "Empreiteira não habilitada" } };
    const r = await criarCaminhao(VALORES);
    expect(r.error).toMatch(/habilita|permiss/i);
  });
});

describe("listEmpreiteirasHabilitadas", () => {
  it("chama empreiteiras_habilitadas com a obra e devolve id/nome", async () => {
    rpcResposta = { data: [{ id: "e-1", nome: "Alfa" }], error: null };
    expect(await listEmpreiteirasHabilitadas("obra-1")).toEqual([{ id: "e-1", nome: "Alfa" }]);
    expect(rpcChamadas[0]).toEqual({ nome: "empreiteiras_habilitadas", args: { p_obra: "obra-1" } });
  });
  it("sem obra ativa passa null: a função lista pelas obras em que o usuário cadastra", async () => {
    rpcResposta = { data: [{ id: "e-2", nome: "Beta" }], error: null };
    expect(await listEmpreiteirasHabilitadas(null)).toEqual([{ id: "e-2", nome: "Beta" }]);
    expect(rpcChamadas[0]).toEqual({ nome: "empreiteiras_habilitadas", args: { p_obra: null } });
  });
  it("erro ou nulo vira lista vazia", async () => {
    rpcResposta = { data: null, error: { message: "x" } };
    expect(await listEmpreiteirasHabilitadas("obra-1")).toEqual([]);
    rpcResposta = { data: null, error: null };
    expect(await listEmpreiteirasHabilitadas("obra-1")).toEqual([]);
  });
});

describe("enviarFotoCaminhao", () => {
  it("caminhão inexistente (RLS): não sobe nada", async () => {
    respostas = { caminhao: [{ data: null, error: null }] };
    const r = await enviarFotoCaminhao({ caminhaoId: "c-1", angulo: "frontal", file: FOTO, mime: "image/jpeg" });
    expect(r.error).toMatch(/caminh/i);
    expect(uploads).toHaveLength(0);
  });

  it("primeira foto do ângulo: sobe em <tenant>/caminhao/<id>/<angulo>-<ts>.jpg e insere a linha", async () => {
    respostas = {
      caminhao: [{ data: { id: "c-1" }, error: null }],
      caminhao_foto: [{ data: null, error: null }, { data: { id: "f-1" }, error: null }],
    };
    const r = await enviarFotoCaminhao({ caminhaoId: "c-1", angulo: "frontal", file: FOTO, mime: "image/jpeg" });
    expect(r).toEqual({ ok: true });
    expect(uploads[0].path).toMatch(/^tenant-1\/caminhao\/c-1\/frontal-\d+\.jpg$/);
    const insert = chamadas.find((c) => c.tabela === "caminhao_foto" && c.op === "insert");
    expect(insert?.args[0]).toMatchObject({
      caminhao_id: "c-1",
      tenant_id: "tenant-1",
      angulo: "frontal",
      mime: "image/jpeg",
      tamanho_bytes: FOTO.size,
      criado_por: "user-1",
    });
    expect(removidos).toHaveLength(0);
  });

  it("troca a foto do ângulo: grava a nova e só DEPOIS apaga o arquivo antigo", async () => {
    respostas = {
      caminhao: [{ data: { id: "c-1" }, error: null }],
      caminhao_foto: [
        { data: { id: "f-1", storage_key: "tenant-1/caminhao/c-1/frontal-1.jpg" }, error: null },
        { data: [{ id: "f-1" }], error: null },
      ],
    };
    const r = await enviarFotoCaminhao({ caminhaoId: "c-1", angulo: "frontal", file: FOTO, mime: "image/jpeg" });
    expect(r).toEqual({ ok: true });
    expect(chamadas.some((c) => c.tabela === "caminhao_foto" && c.op === "update")).toBe(true);
    expect(chamadas.some((c) => c.tabela === "caminhao_foto" && c.op === "insert")).toBe(false);
    expect(removidos).toEqual([["tenant-1/caminhao/c-1/frontal-1.jpg"]]);
  });

  it("falha ao gravar a linha: apaga o arquivo novo e não toca no antigo", async () => {
    respostas = {
      caminhao: [{ data: { id: "c-1" }, error: null }],
      caminhao_foto: [
        { data: { id: "f-1", storage_key: "tenant-1/caminhao/c-1/frontal-1.jpg" }, error: null },
        { data: null, error: { code: "42501", message: "rls" } },
      ],
    };
    const r = await enviarFotoCaminhao({ caminhaoId: "c-1", angulo: "frontal", file: FOTO, mime: "image/jpeg" });
    expect(r.error).toBeTruthy();
    expect(removidos).toHaveLength(1);
    expect(removidos[0][0]).toBe(uploads[0].path);
  });

  it("falha no upload: nada é gravado", async () => {
    respostas = { caminhao: [{ data: { id: "c-1" }, error: null }], caminhao_foto: [{ data: null, error: null }] };
    uploadResposta = { error: { message: "boom" } };
    const r = await enviarFotoCaminhao({ caminhaoId: "c-1", angulo: "lateral", file: FOTO, mime: "image/jpeg" });
    expect(r.error).toBeTruthy();
    expect(chamadas.some((c) => c.op === "insert" || c.op === "update")).toBe(false);
  });
});

describe("listCaminhoes", () => {
  it("monta a linha com empreiteira, capacidade e resumo das fotos", async () => {
    respostas = {
      caminhao: [
        {
          data: [
            {
              id: "c-1", placa: "ABC1D23", capacidade_t: 20, capacidade_m3: 12, ativo: true,
              empreiteira: { id: "e-1", nome: "Rápida" },
              caminhao_foto: [{ angulo: "frontal" }, { angulo: "lateral" }],
              caminhao_motorista: { nome: "Zé", whatsapp: "5571999998888" },
            },
            {
              id: "c-2", placa: "DEF1234", capacidade_t: 10, capacidade_m3: 6, ativo: true,
              empreiteira: { id: "e-1", nome: "Rápida" },
              caminhao_foto: [],
              caminhao_motorista: null,
            },
          ],
          error: null,
        },
      ],
    };
    const rows = await listCaminhoes();
    expect(rows).toEqual([
      {
        id: "c-1", placa: "ABC1D23", capacidade_t: 20, capacidade_m3: 12, ativo: true,
        empreiteira_id: "e-1", empreiteira_nome: "Rápida",
        angulos: ["frontal", "lateral"],
        motorista: { nome: "Zé", whatsapp: "5571999998888" },
      },
      {
        id: "c-2", placa: "DEF1234", capacidade_t: 10, capacidade_m3: 6, ativo: true,
        empreiteira_id: "e-1", empreiteira_nome: "Rápida",
        angulos: [],
        motorista: null,
      },
    ]);
  });

  it("motorista vem da tabela própria (RLS: leitor recebe nulo)", async () => {
    respostas = { caminhao: [{ data: [], error: null }] };
    await listCaminhoes();
    const sel = chamadas.find((c) => c.tabela === "caminhao" && c.op === "select");
    expect(String(sel?.args[0])).toContain("caminhao_motorista(nome, whatsapp)");
  });
});

describe("trocarMotorista (DECISÃO-79)", () => {
  it("chama a função do banco; erro vira frase pelo SQLSTATE", async () => {
    rpcResposta = { data: null, error: null };
    expect(await trocarMotorista("c-1", "Novo", "5571999998888")).toEqual({ ok: true });
    expect(rpcChamadas.at(-1)).toEqual({
      nome: "trocar_motorista_caminhao",
      args: { p_caminhao: "c-1", p_nome: "Novo", p_whatsapp: "5571999998888" },
    });
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect((await trocarMotorista("c-1", "Novo", "5571999998888")).error).toMatch(/permiss/i);
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    expect((await trocarMotorista("c-1", "Novo", "5571999998888")).error).toMatch(/WhatsApp|nome/i);
  });
  it("erro de leitura vira lista vazia", async () => {
    respostas = { caminhao: [{ data: null, error: { message: "x" } }] };
    expect(await listCaminhoes()).toEqual([]);
  });
});
