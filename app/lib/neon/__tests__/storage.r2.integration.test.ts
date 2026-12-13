import { afterAll, describe, expect, it } from "vitest";
import { criarStorage } from "../storage";

/**
 * M4 da migração (SPECS §Migracao-Neon §4): o cliente S3 contra um bucket R2
 * REAL — upload, URL pré-assinada que de fato serve o objeto, remoção, e a
 * trava de tenant valendo com credencial verdadeira.
 *
 * Opt-in: exportar `STORAGE_S3_ENDPOINT/BUCKET/ACCESS_KEY_ID/SECRET_ACCESS_KEY`
 * (vitest não carrega `.env.local`). Escreve só em `_integracao/<run>/…` e
 * apaga no fim.
 */
const ATIVO = Boolean(process.env.STORAGE_S3_ENDPOINT && process.env.STORAGE_S3_ACCESS_KEY_ID);
const d = ATIVO ? describe : describe.skip;

const TENANT_A = "_integracao";
const TENANT_B = "_outro-tenant";
const RUN = `${Date.now()}`;
const PATH_A = `${TENANT_A}/${RUN}/arquivo.txt`;

d("M4 storage contra o R2 real", () => {
  const comoA = criarStorage({ tenantAtual: async () => TENANT_A }).from("nfe-anexos");
  const comoB = criarStorage({ tenantAtual: async () => TENANT_B }).from("nfe-anexos");
  const admin = criarStorage({}).from("nfe-anexos");

  afterAll(async () => {
    await admin.remove([PATH_A]);
  });

  it("upload + URL pré-assinada serve o conteúdo", async () => {
    const corpo = new Blob([`pavicycle r2 ${RUN}`], { type: "text/plain" });
    const up = await comoA.upload(PATH_A, corpo, { contentType: "text/plain" });
    expect(up.error).toBeNull();

    const url = await comoA.createSignedUrl(PATH_A, 60);
    expect(url.error).toBeNull();
    const res = await fetch(url.data!.signedUrl);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(`pavicycle r2 ${RUN}`);
  });

  it("upload repetido sem upsert devolve 409", async () => {
    const r = await comoA.upload(PATH_A, new Uint8Array([1]));
    expect(r.error?.statusCode).toBe("409");
  });

  it("tenant B não obtém URL nem apaga o objeto do tenant A", async () => {
    const url = await comoB.createSignedUrl(PATH_A, 60);
    const rm = await comoB.remove([PATH_A]);
    expect(url.error?.statusCode).toBe("403");
    expect(rm.error?.statusCode).toBe("403");

    const aindaLa = await comoA.createSignedUrl(PATH_A, 60);
    const res = await fetch(aindaLa.data!.signedUrl);
    expect(res.status).toBe(200);
  });

  it("remoção pelo dono apaga de verdade (URL assinada passa a 404)", async () => {
    const rm = await comoA.remove([PATH_A]);
    expect(rm.error).toBeNull();

    const url = await comoA.createSignedUrl(PATH_A, 60);
    const res = await fetch(url.data!.signedUrl);
    expect(res.status).toBe(404);
  });
});
