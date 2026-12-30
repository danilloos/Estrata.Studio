import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres, { type Sql } from "postgres";
import { QueryBuilder, rpcDireto, geometriaParam } from "../sql-builder";

/**
 * Trava o comportamento do DRIVER `postgres` (porsager) contra Postgres real: tipos de parâmetro,
 * leitura de volta, transações. O construtor e as transações do app mandam valores JS crus
 * (objeto, array, booleano, string ISO) e deixam o servidor decidir o tipo; uma troca de versão do
 * driver que mude isso só aparece aqui, não nos testes com mock.
 *
 * Opt-in, como `sql-builder.integration.test.ts`: `PG_TEST_URL=postgresql://postgres:senha@host:5432/banco`
 * (banco migrado com `db/tools/migrate.sh`, descartável). Cria e apaga a tabela `pg4_tipos` e a função
 * `pg4_fn`; o caso de `tenant`/`usina` roda dentro de uma transação que é desfeita.
 *
 * Cada caso grava o que leu em `RESULT_JSON:` no console para comparar versões do driver; as
 * asserções cobrem só o que o app usa (o que o app NÃO envia, como objeto `Date`, é só registrado).
 * Rode com TZ=UTC e com TZ=America/Sao_Paulo (fuso do processo Node, que muda a leitura de `Date`).
 */
const URL = process.env.PG_TEST_URL;
const d = URL ? describe : describe.skip;

/** As mesmas opções de `lib/supabase-admin.ts` (conexão do app). */
const OPCOES = { max: 5, prepare: false, idle_timeout: 20, onnotice: () => {} };

const achados: Record<string, unknown> = {};
function registrar(chave: string, valor: unknown) {
  achados[chave] = valor;
}
async function tentar(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return { ERRO: err.code ?? err.message };
  }
}
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);

for (const fusoBanco of ["UTC", "America/Sao_Paulo"]) {
  d(`driver postgres: sessão do banco em ${fusoBanco}`, () => {
    const sql: Sql = postgres(URL ?? "", { ...OPCOES, connection: { TimeZone: fusoBanco } });
    const from = (t: string) => new QueryBuilder<any>(sql, t);
    const ID = "11111111-1111-4111-8111-111111111111";
    const K = (c: string) => `${fusoBanco}/${c}`;

    beforeAll(async () => {
      await sql`create extension if not exists postgis`;
      await sql`drop function if exists pg4_fn(boolean, jsonb, uuid[], timestamptz, numeric, text[])`;
      await sql`drop table if exists pg4_tipos`;
      await sql`create table pg4_tipos (
        id uuid primary key, ts timestamptz, ts_local timestamp, d date, n numeric(12,3), b boolean, j jsonb,
        t text[], u uuid[], bi bigint, i int, g geometry(Point,4326)
      )`;
      await sql.unsafe(`create function pg4_fn(p_b boolean, p_j jsonb, p_ids uuid[], p_ts timestamptz, p_n numeric, p_t text[])
        returns jsonb language sql as $$ select jsonb_build_object('b', p_b, 'j', p_j, 'n_ids', coalesce(cardinality(p_ids), -1),
          'ts', to_char(p_ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'n', p_n, 'n_t', coalesce(cardinality(p_t), -1)) $$`);
    });
    afterAll(async () => {
      await sql`drop function if exists pg4_fn(boolean, jsonb, uuid[], timestamptz, numeric, text[])`;
      await sql`drop table if exists pg4_tipos`;
      await sql.end();
      if (fusoBanco === "America/Sao_Paulo") console.log("RESULT_JSON:" + JSON.stringify(Object.fromEntries(Object.entries(achados).sort(([a], [b]) => a.localeCompare(b)))));
    });

    it("timestamptz e date gravados como texto (o que o app faz) voltam sem deslocar o dia", async () => {
      // 2026-03-01T02:30:00Z é 2026-02-28 23:30 em São Paulo: o caso que desloca o dia se algo converter fuso.
      const r = await from("pg4_tipos").insert({ id: ID, ts: "2026-03-01T02:30:00.000Z", ts_local: "2026-03-01 02:30:00", d: "2026-03-01" }).select("id").single();
      expect(r.error).toBeNull();
      const [lido] = await sql`select ts, ts_local, d, ts::text ts_txt, d::text d_txt, ts_local::text local_txt from pg4_tipos where id = ${ID}`;
      registrar(K("texto/ts"), iso(lido.ts));
      registrar(K("texto/ts_local"), iso(lido.ts_local));
      registrar(K("texto/d"), iso(lido.d));
      registrar(K("texto/txt"), [lido.ts_txt, lido.d_txt, lido.local_txt]);
      expect((lido.ts as Date).toISOString()).toBe("2026-03-01T02:30:00.000Z");
      expect(lido.d_txt).toBe("2026-03-01");
      expect(lido.ts_txt.startsWith(fusoBanco === "UTC" ? "2026-03-01 02:30:00" : "2026-02-28 23:30:00")).toBe(true);
    });

    it("objeto Date como parâmetro (o app não envia; só registra)", async () => {
      const dt = new Date("2026-03-01T02:30:00.000Z");
      await sql`delete from pg4_tipos where id = ${ID}`;
      registrar(K("date/ts"), await tentar(async () => {
        await sql`insert into pg4_tipos (id, ts) values (${ID}, ${dt as never})`;
        const [l] = await sql`select ts from pg4_tipos where id = ${ID}`;
        return iso(l.ts);
      }));
      registrar(K("date/ts_local"), await tentar(async () => {
        await sql`update pg4_tipos set ts_local = ${dt as never} where id = ${ID}`;
        const [l] = await sql`select ts_local::text t from pg4_tipos where id = ${ID}`;
        return l.t;
      }));
      registrar(K("date/d"), await tentar(async () => {
        await sql`update pg4_tipos set d = ${dt as never} where id = ${ID}`;
        const [l] = await sql`select d::text t from pg4_tipos where id = ${ID}`;
        return l.t;
      }));
      registrar(K("date/filtro"), await tentar(async () => {
        const r = await from("pg4_tipos").select("id").eq("ts", dt).eq("id", ID);
        return r.error ? { ERRO: r.error.code ?? r.error.message } : r.data.length;
      }));
      await sql`delete from pg4_tipos where id = ${ID}`;
    });

    it("numeric, boolean, bigint, int, uuid", async () => {
      const r = await from("pg4_tipos").insert([
        { id: ID, n: "1234.567", b: true, bi: 9007199254740993n as never, i: 42 },
        { id: "22222222-2222-4222-8222-222222222222", n: 12.5, b: false, bi: 7, i: -1 },
      ]);
      expect(r.error).toBeNull();
      const linhas = await sql`select id, n, b, bi, i, pg_typeof(n)::text tn from pg4_tipos order by id`;
      registrar(K("tipos/linhas"), linhas.map((l) => ({ ...l })));
      expect(linhas[0].n).toBe("1234.567");
      expect(linhas[0].b).toBe(true);
      expect(linhas[1].b).toBe(false);
      expect(linhas[1].n).toBe("12.500");
      const f = await from("pg4_tipos").select("id").eq("b", true).eq("n", "1234.567");
      expect(f.data).toEqual([{ id: ID }]);
      const bol = await from("pg4_tipos").select("id").is("b", false);
      expect(bol.data).toEqual([{ id: "22222222-2222-4222-8222-222222222222" }]);
      const em = await from("pg4_tipos").select("id").in("id", [ID, "22222222-2222-4222-8222-222222222222"]).order("id", { ascending: false });
      expect(em.data?.length).toBe(2);
    });

    it("jsonb (objeto, array, aninhado, null, texto) e arrays text[]/uuid[]", async () => {
      const casos: [string, unknown][] = [
        ["objeto", { a: 1, b: [1, 2, { c: "x" }], d: null, e: "ç ã \"aspas\"" }],
        ["array", [1, "dois", { tres: 3 }]],
        ["nulo", null],
        ["numero", 12.5],
        ["booleano", true],
        ["texto", "olá"],
      ];
      for (const [nome, valor] of casos) {
        await sql`delete from pg4_tipos where id = ${ID}`;
        const ins = await from("pg4_tipos").insert({ id: ID, j: valor });
        registrar(K(`jsonb/${nome}/insert`), ins.error ? { ERRO: ins.error.code ?? ins.error.message } : "ok");
        if (!ins.error) {
          const [l] = await sql`select j, jsonb_typeof(j) tipo from pg4_tipos where id = ${ID}`;
          registrar(K(`jsonb/${nome}/lido`), { j: l.j, tipo: l.tipo });
        }
      }
      await sql`delete from pg4_tipos where id = ${ID}`;
      const obj = { k: [1, 2], s: "v" };
      const ok = await from("pg4_tipos").insert({ id: ID, j: obj, t: ["a", "b,c", 'd"e', "", "NULL", "ç"], u: [ID, "22222222-2222-4222-8222-222222222222"] });
      expect(ok.error).toBeNull();
      const [l] = await sql`select j, t, u, jsonb_typeof(j) tipo from pg4_tipos where id = ${ID}`;
      registrar(K("array/lido"), { j: l.j, t: l.t, u: l.u });
      expect(l.j).toEqual(obj);
      expect(l.tipo).toBe("object");
      expect(l.t).toEqual(["a", "b,c", 'd"e', "", "NULL", "ç"]);
      expect(l.u).toEqual([ID, "22222222-2222-4222-8222-222222222222"]);
      registrar(K("array/vazio"), await tentar(async () => {
        await sql`update pg4_tipos set t = ${[] as never}, u = ${[] as never} where id = ${ID}`;
        const [v] = await sql`select t, u from pg4_tipos where id = ${ID}`;
        return { t: v.t, u: v.u };
      }));
      // arrays em tx`insert ... ${tx(registros, ...colunas)}` (sondagem/queries.ts)
      await sql`delete from pg4_tipos where id = ${ID}`;
      await sql.begin(async (tx) => {
        await tx`insert into pg4_tipos ${tx([{ id: ID, j: { z: 1 }, t: ["x"], u: [ID], b: null, n: null }] as never, "id", "j", "t", "u", "b", "n")}`;
      });
      const [m] = await sql`select j, t, u, b, n from pg4_tipos where id = ${ID}`;
      expect({ ...m }).toEqual({ j: { z: 1 }, t: ["x"], u: [ID], b: null, n: null });
    });

    it("geometria PostGIS gravada como o app grava (GeoJSON em texto e EWKT) e lida de volta", async () => {
      await sql`delete from pg4_tipos where id = ${ID}`;
      const ponto = { type: "Point", coordinates: [-39.5, -9.25] };
      const a = await from("pg4_tipos").insert({ id: ID, g: geometriaParam(ponto) });
      expect(a.error).toBeNull();
      const [l1] = await sql`select ST_AsEWKT(g) e, ST_AsGeoJSON(g)::jsonb gj, ST_SRID(g) s from pg4_tipos where id = ${ID}`;
      registrar(K("geo/geojson"), { ...l1 });
      expect(l1).toEqual({ e: "SRID=4326;POINT(-39.5 -9.25)", gj: ponto, s: 4326 });
      const b = await from("pg4_tipos").update({ g: "SRID=4326;POINT(-40 -10)" }).eq("id", ID);
      expect(b.error).toBeNull();
      const [l2] = await sql`select ST_AsEWKT(g) e from pg4_tipos where id = ${ID}`;
      expect(l2.e).toBe("SRID=4326;POINT(-40 -10)");
      // Objeto JS cru: no driver 3 o servidor recusava ('[object Object]'); no 4 o objeto vira JSON em texto e o PostGIS o lê.
      // Os dois jeitos são aceitáveis para o app (`geometriaParam` continua valendo nos dois): o teste só registra e
      // confere que, quando aceita, a geometria gravada é a certa.
      const cru = await from("pg4_tipos").update({ g: ponto }).eq("id", ID);
      registrar(K("geo/objeto_cru"), cru.error ? { ERRO: cru.error.code } : "aceito");
      if (!cru.error) {
        const [c] = await sql`select ST_AsEWKT(g) e from pg4_tipos where id = ${ID}`;
        registrar(K("geo/objeto_cru_gravou"), c.e);
        expect(c.e).toBe("SRID=4326;POINT(-39.5 -9.25)");
      }
      const nulo = await from("pg4_tipos").update({ g: geometriaParam(null) }).eq("id", ID);
      expect(nulo.error).toBeNull();
    });

    it("tabelas reais do esquema: tenant + usina com geom e jsonb (tudo dentro de uma transação desfeita)", async () => {
      // `tenant`/`usina` têm gatilho de auditoria (apagar depois quebra a FK da `auditoria`): por isso a transação lança no fim.
      const DESFAZER = new Error("desfazer");
      await expect(
        sql.begin(async (tx) => {
          const fromTx = (t: string) => new QueryBuilder<any>(tx as unknown as Sql, t);
          const t = await fromTx("tenant").insert({ nome: "pg4 teste", slug: "pg4-teste" }).select("id").single();
          expect(t.error).toBeNull();
          const dados = { razao_social: "Ç Ltda", socios: [{ nome: "A" }], capital: 1000.5 };
          const u = await fromTx("usina")
            .insert({ tenant_id: t.data.id, nome: "pg4-usina", latitude: "-9.250000", longitude: -39.5, ativo: true, geom: geometriaParam({ type: "Point", coordinates: [-39.5, -9.25] }), dados_brasilapi: dados, dados_brasilapi_em: "2026-03-01T02:30:00.000Z" })
            .select("id, ativo, latitude, dados_brasilapi, dados_brasilapi_em")
            .single();
          expect(u.error).toBeNull();
          registrar(K("real/usina"), u.data);
          // um gatilho da tabela reduz o jsonb (só `razao_social` sobra): o que importa é que chegou como objeto, não como texto.
          expect(typeof u.data.dados_brasilapi).toBe("object");
          expect(u.data.dados_brasilapi.razao_social).toBe("Ç Ltda");
          expect(u.data.ativo).toBe(true);
          expect(iso(u.data.dados_brasilapi_em)).toBe("2026-03-01T02:30:00.000Z");
          const [g] = await tx`select ST_AsText(geom) g from usina where id = ${u.data.id}`;
          expect(g.g).toBe("POINT(-39.5 -9.25)");
          const up = await fromTx("usina").update({ ativo: false, excluido_em: "2026-03-02T12:00:00Z" }).eq("id", u.data.id).select("ativo").single();
          expect(up.data).toEqual({ ativo: false });
          const ups = await fromTx("usina").upsert({ id: u.data.id, tenant_id: t.data.id, nome: "pg4-usina2" }, { onConflict: "id" }).select("nome").single();
          expect(ups.data).toEqual({ nome: "pg4-usina2" });
          throw DESFAZER;
        })
      ).rejects.toBe(DESFAZER);
      expect((await sql`select count(*)::int n from tenant where slug = 'pg4-teste'`)[0].n).toBe(0);
    });

    it("rpcDireto: argumentos nomeados sem tipo declarado (boolean, jsonb, uuid[], text[], timestamptz, numeric)", async () => {
      const r = await rpcDireto(sql, "pg4_fn", { p_b: true, p_j: { a: [1, 2] }, p_ids: [ID, "22222222-2222-4222-8222-222222222222"], p_ts: "2026-03-01T02:30:00.000Z", p_n: 12.5, p_t: ["a", "b"] });
      registrar(K("rpc/texto"), r.error ? { ERRO: r.error.code ?? r.error.message } : r.data);
      expect(r.error).toBeNull();
      expect(r.data).toEqual({ b: true, j: { a: [1, 2] }, n_ids: 2, ts: "2026-03-01T02:30:00Z", n: 12.5, n_t: 2 });
      const nulos = await rpcDireto(sql, "pg4_fn", { p_b: null, p_j: null, p_ids: null, p_ts: null, p_n: null, p_t: null });
      registrar(K("rpc/nulos"), nulos.error ? { ERRO: nulos.error.code ?? nulos.error.message } : nulos.data);
      const comDate = await rpcDireto(sql, "pg4_fn", { p_b: false, p_j: {}, p_ids: [], p_ts: new Date("2026-03-01T02:30:00.000Z"), p_n: 1, p_t: [] });
      registrar(K("rpc/date"), comDate.error ? { ERRO: comDate.error.code ?? comDate.error.message } : comDate.data);
      const vazio = await rpcDireto(sql, "pg4_fn", { p_b: true, p_j: [], p_ids: [], p_ts: "2026-03-01T02:30:00Z", p_n: 0, p_t: [] });
      registrar(K("rpc/arrays_vazios"), vazio.error ? { ERRO: vazio.error.code ?? vazio.error.message } : vazio.data);
    });

    it("transação que confirma, transação que lança (desfaz) e 'read only' recusa escrita", async () => {
      await sql`delete from pg4_tipos`;
      const ok = await sql.begin(async (tx) => {
        await tx`insert into pg4_tipos (id, i) values (${ID}, 1)`;
        const [{ n }] = await tx`select count(*)::int n from pg4_tipos`;
        return n as number;
      });
      expect(ok).toBe(1);
      expect((await sql`select count(*)::int n from pg4_tipos`)[0].n).toBe(1);

      await expect(
        sql.begin(async (tx) => {
          await tx`insert into pg4_tipos (id, i) values (${"33333333-3333-4333-8333-333333333333"}, 2)`;
          throw new Error("falha do app");
        })
      ).rejects.toThrow("falha do app");
      expect((await sql`select count(*)::int n from pg4_tipos`)[0].n).toBe(1);

      const dup = await tentar(() => sql.begin(async (tx) => { await tx`insert into pg4_tipos (id, i) values (${ID}, 9)`; }));
      registrar(K("tx/violacao_unica"), dup);
      expect((dup as { ERRO: string }).ERRO).toBe("23505");

      const ro = await tentar(() => sql.begin("read only", async (tx) => { await tx`insert into pg4_tipos (id, i) values (${"44444444-4444-4444-8444-444444444444"}, 3)`; }));
      registrar(K("tx/read_only"), ro);
      expect((ro as { ERRO: string }).ERRO).toBe("25006");
      const roLeitura = await sql.begin("read only", async (tx) => (await tx`select count(*)::int n from pg4_tipos`)[0].n as number);
      expect(roLeitura).toBe(1);
      expect((await sql`select count(*)::int n from pg4_tipos`)[0].n).toBe(1);
    });

    it("transação com SELECT FOR UPDATE + vários UPDATE (reordenarUnidades) e tx(tabela) como identificador", async () => {
      await sql`delete from pg4_tipos`;
      await sql`insert into pg4_tipos (id, i) values (${ID}, 0), (${"22222222-2222-4222-8222-222222222222"}, 0)`;
      const ids = ["22222222-2222-4222-8222-222222222222", ID];
      await sql.begin(async (tx) => {
        const linhas = await tx`select id from ${tx("pg4_tipos")} for update`;
        expect(linhas.length).toBe(2);
        for (let i = 0; i < ids.length; i++) await tx`update pg4_tipos set i = ${i + 1} where id = ${ids[i]}`;
      });
      const r = await sql`select id, i from pg4_tipos order by i`;
      expect(r.map((x) => x.id)).toEqual(ids);
    });

    it("pool: 30 consultas concorrentes e reconexão depois de idle_timeout", async () => {
      const r = await Promise.all(Array.from({ length: 30 }, (_, i) => sql`select ${i}::int as n, pg_sleep(0.01)`));
      expect(r.map((x) => x[0].n)).toEqual(Array.from({ length: 30 }, (_, i) => i));
      const curto = postgres(URL ?? "", { ...OPCOES, idle_timeout: 1, connection: { TimeZone: fusoBanco } });
      try {
        expect((await curto`select 1::int n`)[0].n).toBe(1);
        await new Promise((res) => setTimeout(res, 2500));
        expect((await curto`select 2::int n`)[0].n).toBe(2);
      } finally {
        await curto.end({ timeout: 1 });
      }
    });
  });
}
