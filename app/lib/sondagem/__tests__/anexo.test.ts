import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Anexos da sondagem (SPECS §Sondagens §3.8) — action + lib de ponta a ponta,
 * com o client RLS e o storage mockados na borda de I/O.
 */

type Op = "select" | "insert" | "update" | "delete";
type Resp = { data: unknown; error: unknown };

const h = vi.hoisted(() => ({
  log: [] as string[],
  resp: {} as Record<string, Partial<Record<"select" | "insert" | "update" | "delete", (f: Record<string, unknown>) => Resp>>>,
  inserts: [] as { tabela: string; linha: Record<string, unknown> }[],
  updates: [] as { tabela: string; patch: Record<string, unknown>; filtros: Record<string, unknown> }[],
  uploads: [] as { bucket: string; path: string; contentType?: string }[],
  removidos: [] as { bucket: string; paths: string[] }[],
  uploadErro: null as null | { message: string },
  requireUser: 0,
  info: vi.fn(),
  ctx: { isTenantAdmin: true } as { isTenantAdmin: boolean } | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: h.info } }));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => h.ctx,
  podeAdministrar: (c: { isTenantAdmin?: boolean } | null) => Boolean(c?.isTenantAdmin),
  podeEscrever: async () => true,
  podeEscreverSondagem: async () => true,
  SO_CONSULTA: "so consulta",
  requireUser: async () => {
    h.requireUser += 1;
    return { id: "u1" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function cadeia(tabela: string) {
  let op: Op = "select";
  const filtros: Record<string, unknown> = {};
  let patch: Record<string, unknown> = {};
  const c: Record<string, unknown> = {};
  const volta = () => c;
  for (const m of ["order", "limit", "is", "in"]) c[m] = volta;
  c.select = () => c;
  c.eq = (col: string, val: unknown) => {
    filtros[col] = val;
    return c;
  };
  c.insert = (linha: Record<string, unknown>) => {
    op = "insert";
    h.inserts.push({ tabela, linha });
    h.log.push(`insert:${tabela}`);
    return c;
  };
  c.update = (p: Record<string, unknown>) => {
    op = "update";
    patch = p;
    return c;
  };
  c.delete = () => {
    op = "delete";
    h.log.push(`delete:${tabela}`);
    return c;
  };
  const resp = (): Resp => {
    if (op === "update") h.updates.push({ tabela, patch, filtros: { ...filtros } });
    const fn = h.resp[tabela]?.[op];
    return fn ? fn(filtros) : { data: null, error: null };
  };
  c.maybeSingle = async () => resp();
  c.single = async () => resp();
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resp()).then(ok);
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => cadeia(t),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _f: unknown, o?: { contentType?: string }) => {
          h.uploads.push({ bucket, path, contentType: o?.contentType });
          h.log.push("upload");
          return h.uploadErro ? { data: null, error: h.uploadErro } : { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          h.removidos.push({ bucket, paths });
          h.log.push("remove");
          return { data: paths.map((name) => ({ name })), error: null };
        },
        createSignedUrls: async (paths: string[], expiresIn: number) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://r2.local/${p}?exp=${expiresIn}`, error: null })),
          error: null,
        }),
      }),
    },
  }),
}));

import { anexarFotoTestemunhoAction, anexarSondagemAction, excluirAnexoSondagemAction } from "@/app/(operacao)/sondagens/anexo_actions";
import { assinarAnexosSondagem, tipoPadraoPorMime } from "../anexo";
import { nomeSeguro } from "@/lib/domain/format";
import { ANEXO_MAX_BYTES } from "../schema";

const T1 = "11111111-1111-4111-8111-111111111111";
const SOND = "22222222-2222-4222-8222-222222222222";
const PROJ = "33333333-3333-4333-8333-333333333333";
const ANEXO = "44444444-4444-4444-8444-444444444444";

const ok = (data: unknown): Resp => ({ data, error: null });

function arquivo(bytes: Uint8Array<ArrayBuffer> | string, nome: string, type = "application/pdf"): File {
  const corpo = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return new File([corpo], nome, { type });
}
const pdf = () => arquivo("%PDF-1.7".padEnd(64, " "), "Boletim SP-01 (rev.2).pdf");

function form(file: File | null, tipo?: string): FormData {
  const fd = new FormData();
  if (file) fd.set("arquivo", file);
  if (tipo !== undefined) fd.set("tipo", tipo);
  return fd;
}

beforeEach(() => {
  h.log = [];
  h.inserts = [];
  h.updates = [];
  h.uploads = [];
  h.removidos = [];
  h.uploadErro = null;
  h.requireUser = 0;
  h.info.mockReset();
  h.ctx = { isTenantAdmin: true };
  h.resp = {
    app_user: { select: () => ok({ tenant_id: T1 }) },
    sondagem: {
      select: () => ok({ id: SOND, tenant_id: T1, projeto_id: PROJ }),
      update: () => ok({ id: SOND }),
    },
    // a action de exclusão acha o furo dono do anexo antes de julgar a permissão (T-281 J2)
    sondagem_anexo: { insert: () => ok({ id: ANEXO }), select: () => ok({ sondagem_id: SOND }) },
  };
});

describe("anexarSondagemAction", () => {
  it("grava no bucket sondagem-anexos com chave tenant/sondagem/uuid-nome e registra a linha", async () => {
    const r = await anexarSondagemAction(SOND, form(pdf()));

    expect(r).toEqual({ ok: true, id: ANEXO });
    expect(h.requireUser).toBeGreaterThan(0);
    expect(h.uploads).toHaveLength(1);
    const { bucket, path, contentType } = h.uploads[0];
    expect(bucket).toBe("sondagem-anexos");
    expect(contentType).toBe("application/pdf");
    expect(path).toMatch(new RegExp(`^${T1}/${SOND}/[0-9a-f-]{36}-Boletim_SP-01__rev\\.2_\\.pdf$`));
    expect(h.inserts[0]).toEqual({
      tabela: "sondagem_anexo",
      linha: expect.objectContaining({
        tenant_id: T1,
        projeto_id: PROJ,
        sondagem_id: SOND,
        tipo: "boletim_pdf",
        storage_key: path,
        nome_arquivo: "Boletim SP-01 (rev.2).pdf",
        mime: "application/pdf",
        criado_por: "u1",
      }),
    });
  });

  it("recusa executável renomeado para .pdf (cabeçalho MZ) sem tocar no storage", async () => {
    const exe = arquivo(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]), "boletim.pdf");

    const r = await anexarSondagemAction(SOND, form(exe));

    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^Tipo de arquivo não aceito/);
    expect(h.uploads).toHaveLength(0);
    expect(h.inserts).toHaveLength(0);
  });

  it("recusa DOCX (o bucket de sondagem não aceita) mesmo sendo ZIP válido", async () => {
    const docx = arquivo(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]), "memorial.docx");
    const r = await anexarSondagemAction(SOND, form(docx));
    expect(r.error).toMatch(/^Tipo de arquivo não aceito/);
    expect(h.uploads).toHaveLength(0);
  });

  it("recusa arquivo acima de 9,5 MB (folga para o multipart no limite de 10 MB do Next) antes do storage", async () => {
    expect(ANEXO_MAX_BYTES).toBe(9_961_472);
    const r = await anexarSondagemAction(SOND, form(arquivo(new Uint8Array(ANEXO_MAX_BYTES + 1), "boletim.pdf")));
    expect(r).toEqual({ ok: false, error: "Arquivo acima de 9,5 MB." });
    expect(h.uploads).toHaveLength(0);
  });

  it("boletim_pdf exige PDF pelo conteúdo: foto marcada como boletim é recusada", async () => {
    const png = arquivo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]), "foto.png", "image/png");
    const r = await anexarSondagemAction(SOND, form(png, "boletim_pdf"));
    expect(r).toEqual({ ok: false, error: "O boletim precisa ser um arquivo PDF." });
    expect(h.uploads).toHaveLength(0);
    // a mesma foto como "foto" passa; o PDF como boletim passa
    expect((await anexarSondagemAction(SOND, form(png, "foto"))).ok).toBe(true);
    expect((await anexarSondagemAction(SOND, form(pdf(), "boletim_pdf"))).ok).toBe(true);
  });

  it("sondagem invisível pela RLS não chega ao storage", async () => {
    h.resp.sondagem.select = () => ok(null);
    const r = await anexarSondagemAction(SOND, form(pdf()));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/não encontrada/);
    expect(h.uploads).toHaveLength(0);
  });

  it("tenant da sessão diferente do tenant da sondagem não chega ao storage", async () => {
    h.resp.app_user.select = () => ok({ tenant_id: "99999999-9999-4999-8999-999999999999" });
    const r = await anexarSondagemAction(SOND, form(pdf()));
    expect(r.ok).toBe(false);
    expect(h.uploads).toHaveLength(0);
  });

  it("valida id, tipo e arquivo com zod", async () => {
    expect((await anexarSondagemAction("x", form(pdf()))).error).toBe("Sondagem não identificada.");
    expect((await anexarSondagemAction(SOND, form(pdf(), "dwg"))).error).toBe("Tipo de anexo inválido.");
    expect((await anexarSondagemAction(SOND, form(null))).error).toBe("Escolha um arquivo.");
    expect(h.uploads).toHaveLength(0);
  });

  it("tipo escolhido pelo usuário prevalece sobre o padrão do mime", async () => {
    await anexarSondagemAction(SOND, form(pdf(), "croqui"));
    expect(h.inserts[0].linha.tipo).toBe("croqui");
  });

  it("falha no upload devolve erro e não registra linha", async () => {
    h.uploadErro = { message: "upload falhou (500)" };
    const r = await anexarSondagemAction(SOND, form(pdf()));
    expect(r).toEqual({ ok: false, error: "Falha no upload do arquivo. Tente novamente." });
    expect(h.inserts).toHaveLength(0);
  });

  it("falha ao registrar a linha remove o objeto recém-enviado", async () => {
    h.resp.sondagem_anexo.insert = () => ({ data: null, error: { message: "boom" } });
    const r = await anexarSondagemAction(SOND, form(pdf()));
    expect(r.ok).toBe(false);
    expect(h.removidos).toEqual([{ bucket: "sondagem-anexos", paths: [h.uploads[0].path] }]);
  });
});

describe("anexarFotoTestemunhoAction — foto da pista e do fechamento do furo", () => {
  const jpeg = () => arquivo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]), "pista.jpg", "image/jpeg");

  beforeEach(() => {
    h.resp.sondagem.select = () => ok({ id: SOND, tenant_id: T1, projeto_id: PROJ, tipo: "testemunho" });
  });

  it("sondagem de outro tipo não recebe foto de testemunho: nada vai para o storage", async () => {
    h.resp.sondagem.select = () => ok({ id: SOND, tenant_id: T1, projeto_id: PROJ, tipo: "spt" });
    const r = await anexarFotoTestemunhoAction(SOND, form(jpeg(), "foto_pista_testemunho"));
    expect(r).toEqual({ ok: false, error: "Esta foto só vale para sondagem do tipo testemunho." });
    expect(h.uploads).toHaveLength(0);
  });

  it("grava a foto da pista com o tipo próprio", async () => {
    const r = await anexarFotoTestemunhoAction(SOND, form(jpeg(), "foto_pista_testemunho"));
    expect(r).toEqual({ ok: true, id: ANEXO });
    expect(h.inserts[0].linha).toMatchObject({ tipo: "foto_pista_testemunho", mime: "image/jpeg", sondagem_id: SOND });
  });

  it("grava a foto do fechamento com o tipo próprio", async () => {
    await anexarFotoTestemunhoAction(SOND, form(jpeg(), "foto_tapamento"));
    expect(h.inserts[0].linha).toMatchObject({ tipo: "foto_tapamento" });
  });

  it("só aceita esses dois tipos: boletim e tipo inventado são recusados sem tocar no storage", async () => {
    for (const tipo of ["boletim_pdf", "foto", "xyz", ""]) {
      const r = await anexarFotoTestemunhoAction(SOND, form(jpeg(), tipo));
      expect(r.ok).toBe(false);
    }
    expect(h.uploads).toHaveLength(0);
  });

  it("foto precisa ser imagem pelo conteúdo: PDF no lugar da foto é recusado", async () => {
    const r = await anexarFotoTestemunhoAction(SOND, form(pdf(), "foto_pista_testemunho"));
    expect(r).toEqual({ ok: false, error: "A foto precisa ser uma imagem (PNG, JPEG ou WEBP)." });
    expect(h.uploads).toHaveLength(0);
    expect(h.inserts).toHaveLength(0);
  });
});

describe("tipoPadraoPorMime", () => {
  it("pdf → boletim, imagem → foto, xlsx → planilha", () => {
    expect(tipoPadraoPorMime("application/pdf")).toBe("boletim_pdf");
    expect(tipoPadraoPorMime("image/webp")).toBe("foto");
    expect(tipoPadraoPorMime("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("planilha");
    expect(tipoPadraoPorMime("application/octet-stream")).toBe("outro");
  });
});

describe("assinarAnexosSondagem", () => {
  it("devolve URL assinada de curta duração por anexo, sem expor a chave", async () => {
    const r = await assinarAnexosSondagem([
      {
        id: ANEXO,
        tipo: "foto",
        storage_key: `${T1}/${SOND}/a-foto.jpg`,
        nome_arquivo: "foto.jpg",
        mime: "image/jpeg",
        tamanho_bytes: 10,
        criado_em: "2026-11-11T10:00:00Z",
      },
    ]);
    expect(r).toEqual([
      expect.objectContaining({ id: ANEXO, nome_arquivo: "foto.jpg", url: `https://r2.local/${T1}/${SOND}/a-foto.jpg?exp=600` }),
    ]);
    expect(r[0]).not.toHaveProperty("storage_key");
  });

  it("lista vazia não chama o storage", async () => {
    expect(await assinarAnexosSondagem([])).toEqual([]);
  });
});

describe("nomeSeguro", () => {
  it("colapsa pontos repetidos e não devolve nome vazio", () => {
    expect(nomeSeguro("Boletim..pdf")).toBe("Boletim.pdf");
    expect(nomeSeguro("rev..2.pdf")).toBe("rev.2.pdf");
    expect(nomeSeguro("a...b....pdf")).toBe("a.b.pdf");
    expect(nomeSeguro("...")).toBe("arquivo");
  });
});

describe("excluirAnexoSondagemAction", () => {
  const KEY = `${T1}/${SOND}/x-boletim.pdf`;
  const linha = (tipo: string) => ok([{ storage_key: KEY, sondagem_id: SOND, tipo }]);
  /** select de sondagem devolve os status em sequência (antes, depois). */
  const statusSeq = (...seq: string[]) => {
    let i = 0;
    h.resp.sondagem.select = () => ok({ status: seq[Math.min(i++, seq.length - 1)] });
  };

  it("apaga a linha antes do objeto", async () => {
    h.resp.sondagem_anexo.select = () => ok({ sondagem_id: SOND, tipo: "foto" });
    h.resp.sondagem_anexo.delete = () => linha("foto");

    const r = await excluirAnexoSondagemAction(ANEXO);

    expect(r).toEqual({ ok: true, id: ANEXO, avisos: [] });
    expect(h.log).toEqual(["delete:sondagem_anexo", "remove"]);
    expect(h.removidos).toEqual([{ bucket: "sondagem-anexos", paths: [KEY] }]);
  });

  it("foto da pista de testemunho extraído: repassa o motivo do banco; outra recusa fica genérica", async () => {
    const motivo = "Este testemunho já foi extraído: a foto da pista não pode ser apagada.";
    h.resp.sondagem_anexo.select = () => ok({ sondagem_id: SOND, tipo: "foto_pista_testemunho" });
    h.resp.sondagem_anexo.delete = () => ({ data: null, error: { code: "23514", message: motivo } as never });
    expect(await excluirAnexoSondagemAction(ANEXO)).toEqual({ ok: false, error: motivo });
    expect(h.removidos).toHaveLength(0);
    h.resp.sondagem_anexo.delete = () => ({ data: null, error: { code: "23514", message: "detalhe interno" } as never });
    expect((await excluirAnexoSondagemAction(ANEXO)).error).toBe("Falha ao excluir o anexo. Tente novamente.");
  });

  it("não-admin recebe mensagem clara e nada é lido nem apagado", async () => {
    h.ctx = { isTenantAdmin: false };
    const r = await excluirAnexoSondagemAction(ANEXO);
    expect(r).toEqual({ ok: false, error: "Só o administrador pode remover anexos." });
    expect(h.log).toEqual([]);
    expect(h.removidos).toHaveLength(0);
  });

  it("sem sessão resolvida também é recusado", async () => {
    h.ctx = null;
    expect((await excluirAnexoSondagemAction(ANEXO)).error).toBe("Só o administrador pode remover anexos.");
  });

  it("sem linha apagada não toca no storage", async () => {
    h.resp.sondagem_anexo.delete = () => ok([]);
    const r = await excluirAnexoSondagemAction(ANEXO);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/não encontrado/);
    expect(h.removidos).toHaveLength(0);
  });

  it("último PDF de sondagem conferida: o trigger a devolve a rascunho e a action só avisa (sem update próprio)", async () => {
    h.resp.sondagem_anexo.select = () => ok({ sondagem_id: SOND, tipo: "boletim_pdf" });
    h.resp.sondagem_anexo.delete = () => linha("boletim_pdf");
    statusSeq("conferida", "rascunho");

    const r = await excluirAnexoSondagemAction(ANEXO, "arquivo errado");

    expect(r.avisos).toEqual(["Sondagem voltou a rascunho: o PDF do boletim foi removido."]);
    expect(h.updates).toHaveLength(0);
    expect(h.info).toHaveBeenCalledWith(
      expect.objectContaining({ anexoId: ANEXO, sondagemId: SOND, justificativa: "arquivo errado" }),
      expect.any(String)
    );
  });

  it("restando outro PDF a sondagem segue conferida: sem aviso", async () => {
    h.resp.sondagem_anexo.select = () => ok({ sondagem_id: SOND, tipo: "boletim_pdf" });
    h.resp.sondagem_anexo.delete = () => linha("boletim_pdf");
    statusSeq("conferida", "conferida");
    expect((await excluirAnexoSondagemAction(ANEXO)).avisos).toEqual([]);
  });

  it("já era rascunho: sem aviso", async () => {
    h.resp.sondagem_anexo.select = () => ok({ sondagem_id: SOND, tipo: "boletim_pdf" });
    h.resp.sondagem_anexo.delete = () => linha("boletim_pdf");
    statusSeq("rascunho", "rascunho");
    expect((await excluirAnexoSondagemAction(ANEXO)).avisos).toEqual([]);
  });

  it("id inválido", async () => {
    expect((await excluirAnexoSondagemAction("nope")).error).toBe("Anexo não identificado.");
  });
});
