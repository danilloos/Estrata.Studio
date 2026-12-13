/**
 * §Migracao-Neon §4 (fase M4) — isolamento de arquivo por tenant SEM policy
 * de bucket: no R2 não há RLS, então a trava vive no cliente do usuário
 * (`criarStorage({ tenantAtual })`), que recusa qualquer caminho cujo
 * primeiro segmento não seja o tenant corrente — o mesmo critério das
 * policies antigas em `storage.objects` (migs 0008/0089).
 *
 * Teste obrigatório da spec: tenant B NÃO obtém URL (nem grava, nem apaga)
 * de objeto do tenant A. O cliente admin (sem resolver de tenant) não tem a
 * trava — é o equivalente ao antigo service_role.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
const signMock = vi.fn();

vi.mock("aws4fetch", () => ({
  AwsClient: class {
    fetch = fetchMock;
    sign = signMock;
  },
}));

import { criarStorage } from "../storage";

const TENANT_A = "aaaaaaaa-0000-0000-0000-000000000001";
const TENANT_B = "bbbbbbbb-0000-0000-0000-000000000002";

function clienteDo(tenant: string | null) {
  return criarStorage({ tenantAtual: async () => tenant });
}

beforeEach(() => {
  process.env.STORAGE_S3_ENDPOINT = "https://acc.r2.cloudflarestorage.com";
  process.env.STORAGE_S3_BUCKET = "pavicycle";
  process.env.STORAGE_S3_ACCESS_KEY_ID = "test-key";
  process.env.STORAGE_S3_SECRET_ACCESS_KEY = "test-secret";
  fetchMock.mockReset();
  signMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200 });
  signMock.mockImplementation(async (url: string) => ({ url: `${url}&X-Amz-Signature=assinado` }));
});

describe("storage — trava de tenant (M4)", () => {
  it("tenant B não obtém URL assinada de objeto do tenant A", async () => {
    const r = await clienteDo(TENANT_B).from("nfe-anexos").createSignedUrl(`${TENANT_A}/nfe/1.pdf`, 60);

    expect(r.data).toBeNull();
    expect(r.error?.statusCode).toBe("403");
    expect(signMock).not.toHaveBeenCalled();
  });

  it("tenant B não grava nem apaga no prefixo do tenant A", async () => {
    const b = clienteDo(TENANT_B).from("campo-fotos");

    const up = await b.upload(`${TENANT_A}/foto.jpg`, new Uint8Array([1]), { contentType: "image/jpeg" });
    const rm = await b.remove([`${TENANT_A}/foto.jpg`]);

    expect(up.error?.statusCode).toBe("403");
    expect(rm.error?.statusCode).toBe("403");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tenant A acessa o próprio prefixo: chave = <bucket>/<tenant>/…", async () => {
    const a = clienteDo(TENANT_A).from("nfe-anexos");

    const r = await a.createSignedUrl(`${TENANT_A}/nfe/1.pdf`, 60);

    expect(r.error).toBeNull();
    expect(r.data?.signedUrl).toContain(`/pavicycle/nfe-anexos/${TENANT_A}/nfe/1.pdf`);
    expect(r.data?.signedUrl).toContain("X-Amz-Signature=");
  });

  it("upload PUT sai pelo fetch global como (url, init) com o ArrayBuffer — nunca como Request", async () => {
    // Regressão do 411 no R2 (smoke M7, 2026-10-08): o fetch patchado do Next
    // reconstrói um Request com body-stream e perde o Content-Length.
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 }); // HEAD → não existe
    signMock.mockImplementationOnce(async (url: string, init: { method: string; headers: Record<string, string> }) => ({
      url,
      headers: { ...init.headers, Authorization: "AWS4-HMAC-SHA256 assinado" },
    }));
    const globalFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200 } as Response);
    const bytes = new Uint8Array([1, 2, 3]);

    const r = await clienteDo(TENANT_A).from("nfe-anexos").upload(`${TENANT_A}/x.pdf`, bytes, { contentType: "application/pdf" });

    expect(r.error).toBeNull();
    expect(signMock).toHaveBeenCalledWith(expect.stringContaining(`/pavicycle/nfe-anexos/${TENANT_A}/x.pdf`), expect.objectContaining({ method: "PUT", body: bytes }));
    expect(globalFetch).toHaveBeenCalledTimes(1);
    const [url, init] = globalFetch.mock.calls[0] as [unknown, RequestInit];
    expect(typeof url).toBe("string");
    expect(init).toMatchObject({ method: "PUT", body: bytes, headers: expect.objectContaining({ "Content-Type": "application/pdf", Authorization: expect.any(String) }) });
    expect(fetchMock.mock.calls.every((c) => c[1]?.method !== "PUT")).toBe(true);
    globalFetch.mockRestore();
  });

  it("upload sem upsert faz HEAD antes e recusa objeto existente (409)", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200 }); // HEAD → já existe

    const r = await clienteDo(TENANT_A).from("nfe-anexos").upload(`${TENANT_A}/x.pdf`, new Uint8Array([1]));

    expect(r.error?.statusCode).toBe("409");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "HEAD" });
  });

  it("sem sessão (tenant null) nada é liberado", async () => {
    const r = await clienteDo(null).from("nfe-anexos").createSignedUrl(`${TENANT_A}/nfe/1.pdf`, 60);

    expect(r.error?.statusCode).toBe("403");
  });

  it("cliente admin (sem resolver) não tem a trava — equivalente ao service_role", async () => {
    const admin = criarStorage({}).from("campo-fotos");

    const r = await admin.remove([`${TENANT_A}/foto.jpg`, `${TENANT_B}/foto.jpg`]);

    expect(r.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caminho com `..` é recusado antes de qualquer chamada", async () => {
    const r = await clienteDo(TENANT_A).from("nfe-anexos").createSignedUrl(`${TENANT_A}/../${TENANT_B}/x.pdf`, 60);

    expect(r.error).not.toBeNull();
    expect(signMock).not.toHaveBeenCalled();
  });

  it("getPublicUrl só existe para `tenant-logos` e aponta para a rota própria", () => {
    const pub = criarStorage({}).from("tenant-logos").getPublicUrl(`${TENANT_A}/logo.png`);

    expect(pub.data.publicUrl).toBe(`/api/arquivos/publico/tenant-logos/${TENANT_A}/logo.png`);
    expect(() => criarStorage({}).from("nfe-anexos").getPublicUrl("x")).toThrow();
  });
});
