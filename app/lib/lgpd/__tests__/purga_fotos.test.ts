import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const h = vi.hoisted(() => ({
  fila: [] as string[],
  removidas: [] as string[],
  falhar: new Set<string>(),
  bucket: "",
  avisos: [] as unknown[],
  infos: [] as unknown[],
  sqlErro: null as Error | null,
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: (...a: unknown[]) => h.avisos.push(a), info: (...a: unknown[]) => h.infos.push(a) },
}));

vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => (partes: TemplateStringsArray, ...vals: unknown[]) => {
    if (h.sqlErro) return Promise.reject(h.sqlErro);
    const sql = partes.join("?");
    if (sql.startsWith("select chave from public.foto_original_purga")) {
      const limite = vals[0] as number;
      return Promise.resolve(h.fila.slice(0, limite).map((chave) => ({ chave })));
    }
    if (sql.startsWith("delete from public.foto_original_purga")) {
      h.fila = h.fila.filter((k) => k !== vals[0]);
      return Promise.resolve([]);
    }
    return Promise.reject(new Error(`sql inesperado: ${sql}`));
  },
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => {
        h.bucket = bucket;
        return {
          remove: async (paths: string[]) => {
            const k = paths[0];
            if (h.falhar.has(k)) return { data: null, error: { message: "remoção falhou (500)" } };
            h.removidas.push(k);
            return { data: [{ name: k }], error: null };
          },
        };
      },
    },
  }),
}));

import {
  deveRodarPurga,
  purgarFotosOriginais,
  purgarFotosOriginaisNoArranque,
  INTERVALO_TENTATIVA_MS,
  JANELA_TENTATIVAS_MS,
} from "../purga_fotos";

const T = "00000000-0000-0000-0000-0000000000a1";
const original = (n: number, pasta = "11111111-2222-3333-4444-555555555555") =>
  `${T}/saida/${pasta}/caminhao-original-${n}.jpg`;
const ENV_OK = {
  STORAGE_S3_ENDPOINT: "https://r2", STORAGE_S3_BUCKET: "b", STORAGE_S3_ACCESS_KEY_ID: "k",
  STORAGE_S3_SECRET_ACCESS_KEY: "s", DATABASE_URL_ADMIN: "postgres://x",
};

beforeEach(() => {
  h.fila = [];
  h.removidas = [];
  h.falhar = new Set();
  h.avisos = [];
  h.infos = [];
  h.sqlErro = null;
  vi.useRealTimers();
});

describe("purgarFotosOriginais (T-260, DECISÃO-94)", () => {
  it("apaga no bucket campo-fotos cada chave da fila, tira a linha e conta", async () => {
    h.fila = [original(1), original(2, "aaaaaaaa-2222-3333-4444-555555555555")];
    const r = await purgarFotosOriginais(1);
    expect(r).toEqual({ apagadas: 2, falhas: 0 });
    expect(h.bucket).toBe("campo-fotos");
    expect(h.removidas).toEqual([original(1), original(2, "aaaaaaaa-2222-3333-4444-555555555555")]);
    expect(h.fila).toEqual([]);
  });

  it("idempotente: fila vazia não apaga nada", async () => {
    expect(await purgarFotosOriginais()).toEqual({ apagadas: 0, falhas: 0 });
    expect(h.removidas).toEqual([]);
  });

  it("falha no armazenamento: a chave fica na fila para a próxima vez e o laço termina", async () => {
    h.fila = [original(1)];
    h.falhar.add(original(1));
    expect(await purgarFotosOriginais()).toEqual({ apagadas: 0, falhas: 1 });
    expect(h.fila).toEqual([original(1)]);
  });

  it("só apaga chave com o nome exato da original (T260b): foto de destino, descarga e logo ficam", async () => {
    h.fila = [
      "tenant-logos/x.png",
      `${T}/descarga/11111111-2222-3333-4444-555555555555/descarga-estampa-1.jpg`,
      `${T}/saida/11111111-2222-3333-4444-555555555555/retencao-1.jpg`,
      `${T}/saida/a/caminhao-original-1.jpg`,
    ];
    expect(await purgarFotosOriginais()).toEqual({ apagadas: 0, falhas: 4 });
    expect(h.removidas).toEqual([]);
  });
});

describe("purgarFotosOriginaisNoArranque (T260b: tenta de novo sozinha)", () => {
  it("registra só a contagem (sem chave) e para quando a fila esvazia", async () => {
    vi.useFakeTimers();
    h.fila = [original(1)];
    await purgarFotosOriginaisNoArranque();
    expect(h.infos).toEqual([[{ apagadas: 1, falhas: 0 }, expect.any(String)]]);
    expect(JSON.stringify(h.infos)).not.toContain("/saida/");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tabela ainda não existe (app subiu antes da migration): tenta a cada 5 min e apaga quando ela chega", async () => {
    vi.useFakeTimers();
    h.sqlErro = new Error('relation "public.foto_original_purga" does not exist');
    await purgarFotosOriginaisNoArranque();
    expect(h.avisos).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVALO_TENTATIVA_MS);
    expect(h.avisos).toHaveLength(2);
    h.sqlErro = null;
    h.fila = [original(7)];
    await vi.advanceTimersByTimeAsync(INTERVALO_TENTATIVA_MS);
    expect(h.removidas).toEqual([original(7)]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("falha que não passa: desiste depois de 2 h", async () => {
    vi.useFakeTimers();
    h.sqlErro = new Error("rede");
    await purgarFotosOriginaisNoArranque();
    await vi.advanceTimersByTimeAsync(JANELA_TENTATIVAS_MS + INTERVALO_TENTATIVA_MS);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.avisos.length).toBe(JANELA_TENTATIVAS_MS / INTERVALO_TENTATIVA_MS + 1);
  });

  it("objeto que o armazenamento recusa também conta como falha e é tentado de novo", async () => {
    vi.useFakeTimers();
    h.fila = [original(1)];
    h.falhar.add(original(1));
    await purgarFotosOriginaisNoArranque();
    expect(vi.getTimerCount()).toBe(1);
    h.falhar.clear();
    await vi.advanceTimersByTimeAsync(INTERVALO_TENTATIVA_MS);
    expect(h.removidas).toEqual([original(1)]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("deveRodarPurga", () => {
  it("exige as 4 variáveis STORAGE_S3_* e a URL do banco; nunca no next build", () => {
    expect(deveRodarPurga(ENV_OK)).toBe(true);
    expect(deveRodarPurga({ ...ENV_OK, NEXT_PHASE: "phase-production-build" })).toBe(false);
    for (const k of ["STORAGE_S3_ENDPOINT", "STORAGE_S3_BUCKET", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"]) {
      expect(deveRodarPurga({ ...ENV_OK, [k]: undefined })).toBe(false);
    }
    expect(deveRodarPurga({ ...ENV_OK, DATABASE_URL_ADMIN: undefined })).toBe(false);
    expect(deveRodarPurga({ ...ENV_OK, DATABASE_URL_ADMIN: undefined, NEON_DATABASE_URL: "postgres://y" })).toBe(true);
  });
});
