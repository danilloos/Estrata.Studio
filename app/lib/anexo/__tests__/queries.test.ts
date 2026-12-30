import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { listFotosPorEntidade, attachFoto, excluirAnexo } from "../queries";

// --- Mocks ----------------------------------------------------------------

const h = vi.hoisted(() => ({
  supabase: null as unknown,
  requireUser: vi.fn(),
  resolveTenantId: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => h.supabase,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: () => h.requireUser(),
}));
vi.mock("@/lib/tenant", () => ({
  resolveTenantId: (...args: unknown[]) => h.resolveTenantId(...args),
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: (...args: unknown[]) => h.warn(...args) },
}));

type Result = { data: unknown; error: unknown };
type Call = { method: string; args: unknown[] };

interface Builder {
  calls: Call[];
  select: (...args: unknown[]) => Builder;
  eq: (...args: unknown[]) => Builder;
  order: (...args: unknown[]) => Builder;
  delete: (...args: unknown[]) => Builder;
  insert: ReturnType<typeof vi.fn>;
  maybeSingle: () => Promise<Result>;
  then: <R>(onFulfilled: (v: Result) => R | PromiseLike<R>) => Promise<R>;
}

/**
 * Builder thenable que registra a chain; o `await` resolve para `result`.
 * `maybeSingle` (0199, conferir o envio repetido) consome `seq` na ordem; sem `seq`, devolve `result`.
 */
function makeBuilder(result: Result, insertResult?: Result, seq: Result[] = []): Builder {
  const calls: Call[] = [];
  const record =
    (method: string) =>
    (...args: unknown[]): Builder => {
      calls.push({ method, args });
      return builder;
    };
  const builder: Builder = {
    calls,
    select: record("select"),
    eq: record("eq"),
    order: record("order"),
    delete: record("delete"),
    insert: vi.fn(() => ({
      select: () => ({
        single: () => Promise.resolve(insertResult ?? { data: null, error: null }),
      }),
    })),
    maybeSingle: () => Promise.resolve(seq.length ? (seq.shift() as Result) : result),
    then: (onFulfilled) => Promise.resolve(result).then(onFulfilled),
  };
  return builder;
}

interface SupabaseOpts {
  anexo?: Result;
  insertResult?: Result;
  /** Respostas de `select(...).maybeSingle()` em ordem (conferência do envio repetido). */
  conferencias?: Result[];
  upload?: ReturnType<typeof vi.fn>;
  createSignedUrls?: ReturnType<typeof vi.fn>;
  remove?: ReturnType<typeof vi.fn>;
}

function installSupabase(opts: SupabaseOpts = {}) {
  const anexo = makeBuilder(opts.anexo ?? { data: [], error: null }, opts.insertResult, opts.conferencias);
  const fromTables: string[] = [];
  const buckets: string[] = [];
  const storageApi = {
    upload: opts.upload ?? vi.fn().mockResolvedValue({ error: null }),
    createSignedUrls: opts.createSignedUrls ?? vi.fn().mockResolvedValue({ data: [], error: null }),
    remove: opts.remove ?? vi.fn().mockResolvedValue({ error: null }),
  };
  h.supabase = {
    from: (table: string) => {
      fromTables.push(table);
      return anexo;
    },
    storage: {
      from: (bucket: string) => {
        buckets.push(bucket);
        return storageApi;
      },
    },
  };
  return { anexo, storage: storageApi, fromTables, buckets };
}

const NOW = 1_700_000_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  h.requireUser.mockResolvedValue({ id: "user-1" });
  h.resolveTenantId.mockResolvedValue("tenant-1");
});

afterEach(() => {
  vi.restoreAllMocks();
});

// --- listFotosPorEntidade -------------------------------------------------

describe("listFotosPorEntidade", () => {
  const ROW = {
    id: "a-1",
    storage_key: "t/o/e/a.jpg",
    nome_arquivo: "a.jpg",
    criado_em: "2026-10-01T10:00:00Z",
    mime: "image/jpeg",
    tamanho_bytes: 1234,
    criado_por: "user-9",
  };

  it("filtra por entidade_tipo + entidade_id e ordena por criado_em asc", async () => {
    const { anexo, fromTables } = installSupabase({ anexo: { data: [], error: null } });

    await listFotosPorEntidade("pilha", "pilha-1");

    expect(fromTables).toEqual(["anexo"]);
    expect(anexo.calls).toEqual([
      {
        method: "select",
        args: ["id, storage_key, nome_arquivo, criado_em, mime, tamanho_bytes, criado_por"],
      },
      { method: "eq", args: ["entidade_tipo", "pilha"] },
      { method: "eq", args: ["entidade_id", "pilha-1"] },
      { method: "order", args: ["criado_em", { ascending: true }] },
    ]);
  });

  it("retorna [] sem tocar no storage quando não há anexos", async () => {
    const { storage } = installSupabase({ anexo: { data: [], error: null } });

    expect(await listFotosPorEntidade("pilha", "pilha-1")).toEqual([]);
    expect(storage.createSignedUrls).not.toHaveBeenCalled();
  });

  it("assina em lote (1 chamada, 3600s, bucket campo-fotos) e mapeia a URL por storage_key", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [
        { path: "t/o/e/a.jpg", signedUrl: "https://x/a.jpg", error: null },
        { path: "t/o/e/b.jpg", signedUrl: "https://x/b.jpg", error: null },
      ],
      error: null,
    });
    const { buckets } = installSupabase({
      anexo: {
        data: [ROW, { ...ROW, id: "a-2", storage_key: "t/o/e/b.jpg", nome_arquivo: "b.jpg" }],
        error: null,
      },
      createSignedUrls,
    });

    const rows = await listFotosPorEntidade("pilha", "pilha-1");

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls).toHaveBeenCalledWith(["t/o/e/a.jpg", "t/o/e/b.jpg"], 3600);
    expect(buckets).toEqual(["campo-fotos"]);
    expect(rows.map((r) => [r.id, r.url])).toEqual([
      ["a-1", "https://x/a.jpg"],
      ["a-2", "https://x/b.jpg"],
    ]);
  });

  it("usa o bucket informado", async () => {
    const { buckets } = installSupabase({ anexo: { data: [ROW], error: null } });

    await listFotosPorEntidade("tarefa", "t-1", "tarefa-anexos");

    expect(buckets).toEqual(["tarefa-anexos"]);
  });

  it("devolve todos os campos do anexo (incluindo mime/tamanho/autor)", async () => {
    installSupabase({
      anexo: { data: [ROW], error: null },
      createSignedUrls: vi.fn().mockResolvedValue({
        data: [{ path: ROW.storage_key, signedUrl: "https://x/a.jpg", error: null }],
        error: null,
      }),
    });

    const [row] = await listFotosPorEntidade("pilha", "pilha-1");

    expect(row).toEqual({
      id: "a-1",
      storage_key: "t/o/e/a.jpg",
      nome_arquivo: "a.jpg",
      criado_em: "2026-10-01T10:00:00Z",
      url: "https://x/a.jpg",
      mime: "image/jpeg",
      tamanho_bytes: 1234,
      criado_por: "user-9",
    });
  });

  it("normaliza colunas ausentes para null", async () => {
    installSupabase({
      anexo: {
        data: [{ id: "a-1", storage_key: "k", criado_em: "2026-10-01T10:00:00Z" }],
        error: null,
      },
    });

    const [row] = await listFotosPorEntidade("pilha", "pilha-1");

    expect(row.nome_arquivo).toBeNull();
    expect(row.mime).toBeNull();
    expect(row.tamanho_bytes).toBeNull();
    expect(row.criado_por).toBeNull();
  });

  it("url vira '' (sem lançar) quando createSignedUrls falha, e loga", async () => {
    installSupabase({
      anexo: { data: [ROW], error: null },
      createSignedUrls: vi.fn().mockResolvedValue({ data: null, error: { message: "boom" } }),
    });

    const rows = await listFotosPorEntidade("pilha", "pilha-1");

    expect(rows[0].url).toBe("");
    expect(h.warn).toHaveBeenCalledTimes(1);
  });

  it("url vira '' para a foto que não veio no lote assinado", async () => {
    installSupabase({
      anexo: { data: [ROW], error: null },
      createSignedUrls: vi.fn().mockResolvedValue({
        data: [{ path: ROW.storage_key, signedUrl: null, error: "not found" }],
        error: null,
      }),
    });

    const rows = await listFotosPorEntidade("pilha", "pilha-1");

    expect(rows[0].url).toBe("");
  });

  it("retorna [] e loga quando a query de anexo falha", async () => {
    const { storage } = installSupabase({
      anexo: { data: null, error: { message: "RLS denied" } },
    });

    expect(await listFotosPorEntidade("pilha", "pilha-1")).toEqual([]);
    expect(h.warn).toHaveBeenCalledTimes(1);
    expect(storage.createSignedUrls).not.toHaveBeenCalled();
  });
});

// --- attachFoto -----------------------------------------------------------

describe("attachFoto", () => {
  const FILE = new File(["fake"], "foto.jpg", { type: "image/jpeg" });
  const base = { entidadeTipo: "pilha", entidadeId: "pilha-1", obraId: "obra-1", file: FILE };

  it("tenant não resolvido → erro de sessão, sem upload nem insert", async () => {
    h.resolveTenantId.mockResolvedValue(null);
    const { storage, anexo } = installSupabase();

    const result = await attachFoto(base);

    expect(result.id).toBeUndefined();
    expect(result.error).toMatch(/confirmar sua sessão/);
    expect(storage.upload).not.toHaveBeenCalled();
    expect(anexo.insert).not.toHaveBeenCalled();
  });

  it("resolve o tenant com o usuário autenticado", async () => {
    installSupabase({ insertResult: { data: { id: "x" }, error: null } });

    await attachFoto(base);

    expect(h.resolveTenantId).toHaveBeenCalledWith(h.supabase, "user-1");
  });

  it("monta o path <tenant>/<obra>/<entidade>/<timestamp>-<nome sanitizado>", async () => {
    const { storage } = installSupabase({ insertResult: { data: { id: "x" }, error: null } });
    const file = new File(["fake"], "minha foto (1).jpg", { type: "image/jpeg" });

    await attachFoto({ ...base, file });

    expect(storage.upload).toHaveBeenCalledWith(
      `tenant-1/obra-1/pilha-1/${NOW}-minha_foto__1_.jpg`,
      file,
      { cacheControl: "3600", upsert: false, contentType: "image/jpeg" }
    );
  });

  it("sucesso: sobe no campo-fotos e insere em anexo com o payload completo", async () => {
    const { storage, anexo, buckets } = installSupabase({
      insertResult: { data: { id: "anexo-1" }, error: null },
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ id: "anexo-1" });
    expect(buckets).toEqual(["campo-fotos"]);
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(anexo.insert).toHaveBeenCalledWith({
      tenant_id: "tenant-1",
      obra_id: "obra-1",
      entidade_tipo: "pilha",
      entidade_id: "pilha-1",
      storage_key: `tenant-1/obra-1/pilha-1/${NOW}-foto.jpg`,
      nome_arquivo: "foto.jpg",
      mime: "image/jpeg",
      tamanho_bytes: 4,
      criado_por: "user-1",
    });
  });

  it("usa o bucket informado", async () => {
    const { buckets } = installSupabase({ insertResult: { data: { id: "x" }, error: null } });

    await attachFoto({ ...base, bucket: "tarefa-anexos" });

    expect(buckets).toEqual(["tarefa-anexos"]);
  });

  it("arquivo sem type → mime image/jpeg no upload e no insert", async () => {
    const { storage, anexo } = installSupabase({
      insertResult: { data: { id: "x" }, error: null },
    });
    const file = new File(["fake"], "foto.bin");

    await attachFoto({ ...base, file });

    expect(storage.upload).toHaveBeenCalledWith(
      expect.any(String),
      file,
      expect.objectContaining({ contentType: "image/jpeg" })
    );
    expect(anexo.insert).toHaveBeenCalledWith(expect.objectContaining({ mime: "image/jpeg" }));
  });

  it("mime validado pelo conteúdo prevalece sobre o declarado pelo browser", async () => {
    const { storage, anexo } = installSupabase({
      insertResult: { data: { id: "x" }, error: null },
    });

    await attachFoto({ ...base, mime: "application/pdf" });

    expect(storage.upload).toHaveBeenCalledWith(
      expect.any(String),
      FILE,
      expect.objectContaining({ contentType: "application/pdf" })
    );
    expect(anexo.insert).toHaveBeenCalledWith(expect.objectContaining({ mime: "application/pdf" }));
  });

  it("upload falha → mensagem padrão, sem inserir anexo", async () => {
    const { anexo } = installSupabase({
      upload: vi.fn().mockResolvedValue({ error: { message: "bucket cheio" } }),
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ error: "Falha no upload da foto." });
    expect(anexo.insert).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalledTimes(1);
  });

  it("upload falha → usa translateUploadError do caller com a mensagem original", async () => {
    installSupabase({
      upload: vi.fn().mockResolvedValue({ error: { message: "The resource already exists" } }),
    });
    const translate = vi.fn().mockReturnValue("Já existe uma foto com este nome.");

    const result = await attachFoto({ ...base, translateUploadError: translate });

    expect(translate).toHaveBeenCalledWith("The resource already exists");
    expect(result).toEqual({ error: "Já existe uma foto com este nome." });
  });

  it("insert falha → erro amigável (o objeto já subiu)", async () => {
    const { storage } = installSupabase({
      insertResult: { data: null, error: { message: "boom" } },
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ error: "Foto enviada, mas falhou ao registrar o anexo." });
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(h.warn).toHaveBeenCalledTimes(1);
  });
});

// --- attachFoto: envio único (0199) ---------------------------------------
// O identificador do envio é o `anexo.id` (chave primária). O arquivo do envio tem caminho fixo: <envio>-<nome>.

describe("attachFoto — envio único", () => {
  const FILE = new File(["fake"], "foto.jpg", { type: "image/jpeg" });
  const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
  const base = { entidadeTipo: "aplicacao", entidadeId: "ap-1", obraId: "obra-1", file: FILE, envioId: ENVIO };
  const CAMINHO = `tenant-1/obra-1/ap-1/${ENVIO}-foto.jpg`;

  it("primeiro envio: o caminho e o id do anexo levam o identificador do envio", async () => {
    const { storage, anexo } = installSupabase({
      conferencias: [{ data: null, error: null }],
      insertResult: { data: { id: ENVIO }, error: null },
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ id: ENVIO });
    expect(storage.upload).toHaveBeenCalledWith(CAMINHO, FILE, expect.objectContaining({ upsert: false }));
    expect(anexo.insert).toHaveBeenCalledWith(expect.objectContaining({ id: ENVIO, storage_key: CAMINHO }));
  });

  it("segundo envio do mesmo identificador: devolve o mesmo anexo, sem subir arquivo nem inserir", async () => {
    const { storage, anexo } = installSupabase({ conferencias: [{ data: { id: ENVIO }, error: null }] });

    const result = await attachFoto(base);

    expect(result).toEqual({ id: ENVIO });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(anexo.insert).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("o arquivo já estava lá (envio anterior morreu antes de gravar o anexo): segue e grava, sem arquivo órfão", async () => {
    const { storage, anexo } = installSupabase({
      conferencias: [{ data: null, error: null }],
      upload: vi.fn().mockResolvedValue({ error: { message: "The resource already exists", statusCode: "409" } }),
      insertResult: { data: { id: ENVIO }, error: null },
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ id: ENVIO });
    expect(anexo.insert).toHaveBeenCalledTimes(1);
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("dois envios ao mesmo tempo (o banco recusa o segundo com 23505): devolve o anexo do primeiro e NÃO apaga o arquivo", async () => {
    const { storage } = installSupabase({
      conferencias: [
        { data: null, error: null },
        { data: { id: ENVIO }, error: null },
      ],
      insertResult: { data: null, error: { code: "23505", message: "duplicate key" } },
    });

    const result = await attachFoto(base);

    expect(result).toEqual({ id: ENVIO });
    expect(storage.remove).not.toHaveBeenCalled();
    expect(h.warn).not.toHaveBeenCalled();
  });

  it("identificador que pertence a outro registro (23505 e nada visível): apaga o arquivo que subiu e pede novo envio", async () => {
    const { storage } = installSupabase({
      conferencias: [
        { data: null, error: null },
        { data: null, error: null },
      ],
      insertResult: { data: null, error: { code: "23505", message: "duplicate key" } },
    });

    const result = await attachFoto(base);

    expect(result.id).toBeUndefined();
    expect(result.error).toMatch(/enviar de novo/i);
    expect(storage.remove).toHaveBeenCalledWith([CAMINHO]);
  });

  it("sem identificador (pilha de RAP e telas antigas): comportamento de sempre, sem conferência", async () => {
    const { storage, anexo } = installSupabase({ insertResult: { data: { id: "x" }, error: null } });

    await attachFoto({ ...base, envioId: undefined });

    expect(storage.upload).toHaveBeenCalledWith(`tenant-1/obra-1/ap-1/${NOW}-foto.jpg`, FILE, expect.any(Object));
    expect(anexo.insert).toHaveBeenCalledWith(expect.not.objectContaining({ id: expect.anything() }));
  });
});

// --- excluirAnexo ---------------------------------------------------------

describe("excluirAnexo", () => {
  it("deleta o anexo por id e remove o objeto do bucket informado", async () => {
    const { anexo, storage, buckets } = installSupabase({
      anexo: { data: [{ storage_key: "t/o/e/a.jpg" }], error: null },
    });

    const result = await excluirAnexo({ anexoId: "a-1", bucket: "tarefa-anexos" });

    expect(result).toEqual({ ok: true });
    expect(anexo.calls).toEqual([
      { method: "delete", args: [] },
      { method: "eq", args: ["id", "a-1"] },
      { method: "select", args: ["storage_key"] },
    ]);
    expect(buckets).toEqual(["tarefa-anexos"]);
    expect(storage.remove).toHaveBeenCalledWith(["t/o/e/a.jpg"]);
  });

  it("erro no delete → falha genérica, sem mexer no storage", async () => {
    const { storage } = installSupabase({ anexo: { data: null, error: { message: "boom" } } });

    const result = await excluirAnexo({ anexoId: "a-1", bucket: "campo-fotos" });

    expect(result).toEqual({ ok: false, error: "Falha ao excluir o anexo." });
    expect(storage.remove).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalledTimes(1);
  });

  it("RLS não deixou deletar nenhuma linha → mensagem de permissão, sem mexer no storage", async () => {
    const { storage } = installSupabase({ anexo: { data: [], error: null } });

    const result = await excluirAnexo({ anexoId: "a-1", bucket: "campo-fotos" });

    expect(result).toEqual({
      ok: false,
      error: "Só quem enviou o arquivo, um gestor da obra ou o admin pode excluí-lo.",
    });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("data null sem erro também é tratado como sem permissão", async () => {
    installSupabase({ anexo: { data: null, error: null } });

    const result = await excluirAnexo({ anexoId: "a-1", bucket: "campo-fotos" });

    expect(result.ok).toBe(false);
  });

  it("falha ao remover o objeto não desfaz a exclusão: ok + loga órfão", async () => {
    installSupabase({
      anexo: { data: [{ storage_key: "t/o/e/a.jpg" }], error: null },
      remove: vi.fn().mockResolvedValue({ error: { message: "storage down" } }),
    });

    const result = await excluirAnexo({ anexoId: "a-1", bucket: "campo-fotos" });

    expect(result).toEqual({ ok: true });
    expect(h.warn).toHaveBeenCalledTimes(1);
  });
});
