import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarPublicadorJwks, serializarJwks } from "../src/jwks.mjs";

const chave = (kid) => ({ kty: "EC", crv: "P-256", x: "x" + kid, y: "y" + kid, alg: "ES256", kid });
const silencioso = { info() {}, warn() {}, error() {}, debug() {} };

function montar(jwksInicial) {
  const dir = mkdtempSync(join(tmpdir(), "jwks-"));
  const arquivo = join(dir, "jwks.json");
  const estado = { jwks: jwksInicial, notificacoes: 0, falhaNotificar: false, ordem: [] };
  const pub = criarPublicadorJwks({
    obterJwks: async () => estado.jwks,
    arquivo,
    notificar: async () => {
      estado.ordem.push("notificar:" + (readdirSync(dir).includes("jwks.json") ? readFileSync(arquivo, "utf8").length : "sem-arquivo"));
      if (estado.falhaNotificar) throw new Error("banco fora");
      estado.notificacoes++;
    },
    log: silencioso,
  });
  return { dir, arquivo, estado, pub, limpar: () => rmSync(dir, { recursive: true, force: true }) };
}

test("serializar é estável: a ordem das chaves não muda o conteúdo", () => {
  const a = serializarJwks({ keys: [chave("b"), chave("a")] });
  const b = serializarJwks({ keys: [chave("a"), chave("b")] });
  assert.equal(a, b);
  assert.deepEqual(JSON.parse(a).keys.map((k) => k.kid), ["a", "b"]);
});

test("primeira publicação grava o arquivo (formato {keys:[...]}, legível por todos) e notifica depois de gravar", async () => {
  const t = montar({ keys: [chave("k1")] });
  try {
    assert.equal(await t.pub.publicar(), true);
    const conteudo = JSON.parse(readFileSync(t.arquivo, "utf8"));
    assert.deepEqual(conteudo.keys.map((k) => k.kid), ["k1"]);
    assert.equal((statSync(t.arquivo).mode & 0o044) !== 0, true, "o PostgREST precisa ler o arquivo");
    assert.equal(t.estado.notificacoes, 1);
    assert.match(t.estado.ordem[0], /^notificar:\d+$/, "o arquivo já existia na hora do aviso");
  } finally {
    t.limpar();
  }
});

test("sem mudança no JWKS: não regrava nem notifica de novo", async () => {
  const t = montar({ keys: [chave("k1")] });
  try {
    await t.pub.publicar();
    assert.equal(await t.pub.publicar(), false);
    assert.equal(t.estado.notificacoes, 1);
  } finally {
    t.limpar();
  }
});

test("rotação: chave nova entra, a antiga continua (período de graça), e o aviso sai uma vez", async () => {
  const t = montar({ keys: [chave("velha")] });
  try {
    await t.pub.publicar();
    t.estado.jwks = { keys: [chave("velha"), chave("nova")] };
    assert.equal(await t.pub.publicar(), true);
    assert.deepEqual(JSON.parse(readFileSync(t.arquivo, "utf8")).keys.map((k) => k.kid), ["nova", "velha"]);
    assert.equal(t.estado.notificacoes, 2);
  } finally {
    t.limpar();
  }
});

test("a gravação é atômica: nenhum arquivo temporário sobra", async () => {
  const t = montar({ keys: [chave("k1")] });
  try {
    await t.pub.publicar();
    assert.deepEqual(readdirSync(t.dir), ["jwks.json"]);
  } finally {
    t.limpar();
  }
});

test("aviso falhou: o arquivo fica gravado e o aviso é repetido na próxima volta, mesmo sem mudança", async () => {
  const t = montar({ keys: [chave("k1")] });
  try {
    t.estado.falhaNotificar = true;
    await assert.rejects(() => t.pub.publicar(), /banco fora/);
    assert.equal(JSON.parse(readFileSync(t.arquivo, "utf8")).keys.length, 1);
    t.estado.falhaNotificar = false;
    assert.equal(await t.pub.publicar(), true);
    assert.equal(t.estado.notificacoes, 1);
    assert.equal(await t.pub.publicar(), false);
  } finally {
    t.limpar();
  }
});

test("JWKS sem chave: não grava (o PostgREST recusaria tudo)", async () => {
  const t = montar({ keys: [] });
  try {
    await assert.rejects(() => t.pub.publicar(), /sem chave/i);
    assert.deepEqual(readdirSync(t.dir), []);
  } finally {
    t.limpar();
  }
});
