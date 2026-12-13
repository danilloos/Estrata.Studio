/**
 * T-280 (DECISÃO-105, SPECS §Storage-SharePoint): driver SharePoint com `fetch` mockado — nenhuma chamada
 * real à Graph. Cobre escolha por tenant, token, upload pequeno/grande, link, remoção, 401/429/404,
 * fallback do R2 e ausência de token nos logs.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const r2Fetch = vi.fn();
const r2Sign = vi.fn();
vi.mock("aws4fetch", () => ({
  AwsClient: class {
    fetch = r2Fetch;
    sign = r2Sign;
  },
}));

const logs: unknown[][] = [];
vi.mock("@/lib/logger", () => ({
  logger: {
    warn: (...a: unknown[]) => void logs.push(a),
    info: (...a: unknown[]) => void logs.push(a),
    error: (...a: unknown[]) => void logs.push(a),
  },
}));

const banco = { valor: null as string | null };
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => {
    const sql = async (strings: TemplateStringsArray, ...v: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("select valor_cifrado")) return banco.valor ? [{ valor_cifrado: banco.valor }] : [];
      banco.valor = v[0] as string;
      return [];
    };
    return sql;
  },
}));

import { criarStorage } from "../storage";
import { _limparCacheSharePoint, cifrar, decifrar } from "../storage_sharepoint";

const T_SP = "aaaaaaaa-0000-0000-0000-000000000116";
const T_S3 = "bbbbbbbb-0000-0000-0000-000000000002";
const SEGREDO = "segredo-do-cliente-fake";
const REFRESH0 = "refresh-inicial-fake";
const ACCESS = "access-token-fake";
const REFRESH1 = "refresh-novo-fake";

type Chamada = { url: string; init: RequestInit };
let chamadas: Chamada[];
let rotas: ((url: string, init: RequestInit) => Response | undefined)[];

function json(o: unknown, status = 200, h: Record<string, string> = {}) {
  return new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...h } });
}
const tokenOk = () => json({ access_token: ACCESS, refresh_token: REFRESH1, expires_in: 3600 });
const ehToken = (u: string) => u.includes("login.microsoftonline.com");

beforeEach(() => {
  chamadas = [];
  rotas = [];
  logs.length = 0;
  banco.valor = null;
  _limparCacheSharePoint();
  Object.assign(process.env, {
    STORAGE_SHAREPOINT_TENANTS: T_SP,
    SP_TENANT_ID: "tenant-fake",
    SP_CLIENT_ID: "client-fake",
    SP_CLIENT_SECRET: SEGREDO,
    SP_REFRESH_TOKEN: REFRESH0,
    SP_DRIVE_ID: "b!drive",
    SP_ROOT_ITEM_ID: "RAIZ123",
    STORAGE_S3_ENDPOINT: "https://acc.r2.cloudflarestorage.com",
    STORAGE_S3_BUCKET: "pavicycle",
    STORAGE_S3_ACCESS_KEY_ID: "k",
    STORAGE_S3_SECRET_ACCESS_KEY: "s",
  });
  r2Fetch.mockReset();
  r2Sign.mockReset();
  r2Fetch.mockResolvedValue({ ok: true, status: 200 });
  r2Sign.mockImplementation(async (url: string) => ({ url: `${url}&X-Amz-Signature=r2`, headers: {} }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      chamadas.push({ url, init });
      if (ehToken(url)) return tokenOk();
      if (url.includes("r2.cloudflarestorage")) return json({}, 200);
      for (const r of rotas) {
        const res = r(url, init);
        if (res) return res;
      }
      return json({}, 500);
    })
  );
});

const graphCalls = () => chamadas.filter((c) => !ehToken(c.url) && !c.url.includes("r2.cloudflarestorage"));
const admin = () => criarStorage({}).from("campo-fotos");

describe("escolha do driver por tenant", () => {
  it("tenant da lista usa a Graph; outro tenant continua no S3 sem chamar a Graph", async () => {
    rotas.push(() => json({ "@microsoft.graph.downloadUrl": "https://sp.example/dl" }));
    const a = await admin().createSignedUrl(`${T_SP}/x.jpg`, 60);
    expect(a.data?.signedUrl).toBe("https://sp.example/dl");

    const b = await admin().createSignedUrl(`${T_S3}/x.jpg`, 60);
    expect(b.data?.signedUrl).toContain("X-Amz-Signature=r2");
    expect(graphCalls()).toHaveLength(1);
  });

  it("sem a variável, ninguém vai para o SharePoint", async () => {
    delete process.env.STORAGE_SHAREPOINT_TENANTS;
    const r = await admin().createSignedUrl(`${T_SP}/x.jpg`, 60);
    expect(r.data?.signedUrl).toContain("X-Amz-Signature=r2");
    expect(chamadas).toHaveLength(0);
  });

  it("bucket público (tenant-logos) nunca vai para o SharePoint", async () => {
    const r = await criarStorage({}).from("tenant-logos").upload(`${T_SP}/logo.png`, new Uint8Array([1]), { contentType: "image/png", upsert: true });
    expect(graphCalls()).toHaveLength(0);
    expect(r.error).toBeNull();
  });

  it("a trava de tenant vale também no driver SharePoint", async () => {
    const r = await criarStorage({ tenantAtual: async () => T_S3 }).from("campo-fotos").createSignedUrl(`${T_SP}/x.jpg`, 60);
    expect(r.error?.statusCode).toBe("403");
    expect(chamadas).toHaveLength(0);
  });
});

describe("token", () => {
  it("troca o refresh token, guarda o novo cifrado e usa o access token em cache", async () => {
    rotas.push(() => json({ "@microsoft.graph.downloadUrl": "https://sp.example/dl" }));
    await admin().createSignedUrl(`${T_SP}/a.jpg`, 60);
    await admin().createSignedUrl(`${T_SP}/b.jpg`, 60);

    const tokens = chamadas.filter((c) => ehToken(c.url));
    expect(tokens).toHaveLength(1);
    const corpo = String(tokens[0].init.body);
    expect(corpo).toContain("grant_type=refresh_token");
    expect(corpo).toContain(encodeURIComponent(REFRESH0));
    expect(corpo).toContain(encodeURIComponent("https://graph.microsoft.com/Files.ReadWrite.All offline_access").replace(/%20/g, "+"));
    expect(new Headers(graphCalls()[0].init.headers).get("Authorization")).toBe(`Bearer ${ACCESS}`);
    expect(banco.valor).not.toBeNull();
    expect(banco.valor).not.toContain(REFRESH1);
    expect(decifrar(banco.valor!, SEGREDO)).toBe(REFRESH1);
  });

  it("prefere o refresh token do banco ao do ambiente", async () => {
    banco.valor = cifrar("refresh-do-banco", SEGREDO);
    rotas.push(() => json({ "@microsoft.graph.downloadUrl": "u" }));
    await admin().createSignedUrl(`${T_SP}/a.jpg`, 60);
    expect(String(chamadas[0].init.body)).toContain("refresh-do-banco");
  });

  it("401 renova o token uma vez e repete", async () => {
    let n = 0;
    rotas.push(() => (n++ === 0 ? json({}, 401) : json({ "@microsoft.graph.downloadUrl": "https://sp.example/dl" })));
    const r = await admin().createSignedUrl(`${T_SP}/a.jpg`, 60);
    expect(r.data?.signedUrl).toBe("https://sp.example/dl");
    expect(chamadas.filter((c) => ehToken(c.url))).toHaveLength(2);
  });

  it("401 duas vezes vira erro (sem laço)", async () => {
    rotas.push(() => json({}, 401));
    const r = await admin().createSignedUrl(`${T_SP}/a.jpg`, 60);
    expect(r.error?.statusCode).toBe("401");
  });
});

describe("upload", () => {
  it("até 4 MB: PUT simples em items/{raiz}:/bucket/caminho:/content, falhando se existir", async () => {
    rotas.push(() => json({ id: "1" }, 201));
    const r = await admin().upload(`${T_SP}/obra/a b.jpg`, new Uint8Array([1, 2, 3]), { contentType: "image/jpeg" });
    expect(r.data).toEqual({ path: `${T_SP}/obra/a b.jpg` });
    const c = graphCalls()[0];
    expect(c.init.method).toBe("PUT");
    expect(c.url).toBe(
      `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent("b!drive")}/items/RAIZ123:/campo-fotos/${T_SP}/obra/a%20b.jpg:/content?@microsoft.graph.conflictBehavior=fail`
    );
    expect(new Headers(c.init.headers).get("Content-Type")).toBe("image/jpeg");
  });

  it("409 sem upsert vira 'já existe'; com upsert usa replace", async () => {
    rotas.push(() => json({}, 409));
    const r = await admin().upload(`${T_SP}/a.jpg`, new Uint8Array([1]), { contentType: "image/jpeg" });
    expect(r.error?.statusCode).toBe("409");
    rotas.length = 0;
    rotas.push(() => json({ id: "1" }, 200));
    await admin().upload(`${T_SP}/a.jpg`, new Uint8Array([1]), { contentType: "image/jpeg", upsert: true });
    expect(graphCalls().at(-1)!.url).toContain("conflictBehavior=replace");
  });

  it("acima de 4 MB: createUploadSession e partes com Content-Range, sem Authorization nas partes", async () => {
    const total = 4 * 1024 * 1024 + 10;
    rotas.push((url, init) => {
      if (url.endsWith(":/createUploadSession")) return json({ uploadUrl: "https://upload.sp.example/sessao" });
      if (url === "https://upload.sp.example/sessao" && init.method === "PUT") return json({}, 201);
    });
    const r = await admin().upload(`${T_SP}/grande.pdf`, new Uint8Array(total), { contentType: "application/pdf" });
    expect(r.error).toBeNull();
    const partes = graphCalls().filter((c) => c.url === "https://upload.sp.example/sessao");
    expect(partes).toHaveLength(2);
    expect(new Headers(partes[0].init.headers).get("Content-Range")).toBe(`bytes 0-3276799/${total}`);
    expect(new Headers(partes[1].init.headers).get("Content-Range")).toBe(`bytes 3276800-${total - 1}/${total}`);
    expect(new Headers(partes[0].init.headers).has("Authorization")).toBe(false);
  });

  it("429 espera Retry-After e repete (no máximo 2 vezes)", async () => {
    let n = 0;
    rotas.push(() => (n++ < 2 ? json({}, 429, { "Retry-After": "0" }) : json({ id: "1" }, 201)));
    const ok = await admin().upload(`${T_SP}/a.jpg`, new Uint8Array([1]), { contentType: "image/jpeg" });
    expect(ok.error).toBeNull();
    expect(n).toBe(3);

    n = -10;
    const falha = await admin().upload(`${T_SP}/b.jpg`, new Uint8Array([1]), { contentType: "image/jpeg" });
    expect(falha.error?.statusCode).toBe("429");
  });
});

describe("link, remoção e fallback do R2", () => {
  it("remove apaga o item na Graph e a cópia antiga no R2 (LGPD); 404 conta como apagado", async () => {
    rotas.push(() => json({}, 404));
    const r = await admin().remove([`${T_SP}/a.jpg`]);
    expect(r.error).toBeNull();
    expect(graphCalls()[0].init.method).toBe("DELETE");
    expect(r2Fetch).toHaveBeenCalledWith(expect.stringContaining("/campo-fotos/"), { method: "DELETE" });
  });

  it("item inexistente no SharePoint e no R2: 404", async () => {
    rotas.push(() => json({}, 404));
    r2Fetch.mockResolvedValue({ ok: false, status: 404 });
    const r = await admin().createSignedUrl(`${T_SP}/nada.jpg`, 60);
    expect(r.error?.statusCode).toBe("404");
  });

  it("foto antiga só no R2: devolve o link do R2 e copia para o SharePoint em segundo plano", async () => {
    let gravou = false;
    rotas.push((url, init) => {
      if (init.method === "PUT") {
        gravou = true;
        return json({ id: "1" }, 201);
      }
      return json({}, 404);
    });
    r2Fetch.mockImplementation(async (_u: string, init: RequestInit) =>
      init.method === "HEAD"
        ? { ok: true, status: 200 }
        : new Response(new Uint8Array([9, 9]), { status: 200, headers: { "content-type": "image/jpeg" } })
    );
    const r = await admin().createSignedUrl(`${T_SP}/antiga.jpg`, 60);
    expect(r.data?.signedUrl).toContain("X-Amz-Signature=r2");
    await vi.waitFor(() => expect(gravou).toBe(true));
    const put = graphCalls().find((c) => c.init.method === "PUT")!;
    expect(put.url).toContain("conflictBehavior=fail");
    expect(new Headers(put.init.headers).get("Content-Type")).toBe("image/jpeg");
  });
});

describe("logs", () => {
  it("nenhum log contém token, segredo ou URL pré-autenticada", async () => {
    rotas.push((url) => (url.includes("/items/") ? json({}, 500) : undefined));
    await admin().createSignedUrl(`${T_SP}/a.jpg`, 60);
    banco.valor = "lixo-que-nao-decifra";
    _limparCacheSharePoint();
    await admin().createSignedUrl(`${T_SP}/b.jpg`, 60);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "invalid_grant", refresh_token: REFRESH1 }, 400)));
    _limparCacheSharePoint();
    await admin().createSignedUrl(`${T_SP}/c.jpg`, 60);

    expect(logs.length).toBeGreaterThan(0);
    const texto = JSON.stringify(logs);
    for (const segredo of [ACCESS, REFRESH0, REFRESH1, SEGREDO, "lixo-que-nao-decifra"]) {
      expect(texto).not.toContain(segredo);
    }
  });
});
