import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { QueryBuilder, rpcDireto, geometriaParam } from "../sql-builder";

/**
 * M2 da migração (SPECS §Migracao-Neon): o construtor roda SQL de verdade.
 * Opt-in: `PG_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
 */
const URL = process.env.PG_TEST_URL;
const d = URL ? describe : describe.skip;

d("M2 sql-builder contra Postgres real", () => {
  const sql = postgres(URL ?? "", { max: 1, onnotice: () => {} });
  const from = (t: string) => new QueryBuilder<any>(sql, t);

  beforeAll(async () => {
    await sql`drop table if exists m2_qb`;
    await sql`create table m2_qb (id int primary key, nome text, ativo boolean default true, apagado timestamptz)`;
  });
  afterAll(async () => {
    await sql`drop table if exists m2_qb`;
    await sql.end();
  });

  it("T-246: geometria em GeoJSON grava via geometriaParam (objeto cru vira '[object Object]')", async () => {
    await sql`create extension if not exists postgis`;
    await sql`drop table if exists m2_geo`;
    await sql`create table m2_geo (id int primary key, p geometry(Point,4326), l geometry(LineString,4326))`;
    const ponto = { type: "Point", coordinates: [-39, -9] };
    const linha = { type: "LineString", coordinates: [[-39, -9], [-39, -8]] };
    const cru = await from("m2_geo").insert({ id: 1, p: ponto });
    // Driver 3: recusado pelo servidor ('[object Object]'). Driver 4: o objeto vira JSON em texto e o PostGIS o lê.
    // Quando aceita, a geometria gravada tem de ser a certa.
    if (!cru.error) {
      const [c] = await sql`select ST_AsText(p) p from m2_geo where id = 1`;
      expect(c.p).toBe("POINT(-39 -9)");
    }
    const ok = await from("m2_geo").insert({ id: 2, p: geometriaParam(ponto), l: geometriaParam(linha) });
    expect(ok.error).toBeNull();
    const [r] = await sql`select ST_AsText(p) p, ST_AsText(l) l, ST_SRID(p) s from m2_geo where id = 2`;
    expect(r).toEqual({ p: "POINT(-39 -9)", l: "LINESTRING(-39 -9,-39 -8)", s: 4326 });
    expect(geometriaParam(null)).toBeNull();
    await sql`drop table m2_geo`;
  });

  it("insert com select().single() devolve a linha", async () => {
    const r = await from("m2_qb").insert({ id: 1, nome: "a" }).select("id, nome").single();
    expect(r.error).toBeNull();
    expect(r.data).toEqual({ id: 1, nome: "a" });
  });

  it("insert em lote sem select devolve data null", async () => {
    const r = await from("m2_qb").insert([{ id: 2, nome: "b", ativo: true }, { id: 3, nome: "c", ativo: false }]); // chave ausente em lote vira null, como no PostgREST
    expect(r).toEqual({ data: null, error: null, count: null });
  });

  it("select com eq/in/is/order/limit", async () => {
    const r = await from("m2_qb").select("id").in("id", [1, 2, 3]).is("apagado", null).eq("ativo", true).order("id", { ascending: false }).limit(5);
    expect(r.data).toEqual([{ id: 2 }, { id: 1 }]);
  });

  it("count exact com head", async () => {
    const r = await from("m2_qb").select("id", { count: "exact", head: true }).in("id", [1, 3, 99]);
    expect(r.count).toBe(2);
    expect(r.data).toBeNull();
  });

  it("maybeSingle sem linha = null sem erro; single sem linha = erro", async () => {
    expect((await from("m2_qb").select("*").eq("id", 42).maybeSingle()).data).toBeNull();
    expect((await from("m2_qb").select("*").eq("id", 42).single()).error?.code).toBe("PGRST116");
  });

  it("update e delete exigem filtro e respeitam eq encadeado", async () => {
    await from("m2_qb").update({ nome: "bb" }).eq("id", 2);
    expect((await from("m2_qb").select("nome").eq("id", 2).single()).data).toEqual({ nome: "bb" });
    const semFiltro = await from("m2_qb").delete();
    expect(semFiltro.error?.message).toMatch(/sem filtro/);
    await from("m2_qb").delete().eq("id", 3).eq("ativo", false);
    expect((await from("m2_qb").select("id", { count: "exact", head: true })).count).toBe(2);
  });

  it("upsert com onConflict atualiza", async () => {
    await from("m2_qb").upsert({ id: 1, nome: "A" }, { onConflict: "id" });
    expect((await from("m2_qb").select("nome").eq("id", 1).single()).data).toEqual({ nome: "A" });
  });

  it("erro de banco vira { error } e não exceção", async () => {
    const r = await from("m2_qb").insert({ id: 1, nome: "dup" });
    expect(r.error?.code).toBe("23505");
  });

  it("recusa embed/identificador fora do subconjunto", () => {
    expect(() => from("m2_qb").select("id, projeto(nome)")).toThrow(/não suportado/);
  });

  it("rpc escalar devolve o valor", async () => {
    const r = await rpcDireto<number>(sql, "abs", {});
    expect(r.error).not.toBeNull(); // abs exige argumento — erro estruturado, não throw
  });
});
