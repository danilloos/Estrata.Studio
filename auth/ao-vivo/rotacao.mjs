// Prova de rotação de chave contra uma instalação NO AR (não roda no `npm test`; precisa do compose de pé).
//
//   docker run --rm --network <projeto>_default -v "$PWD/auth:/a:ro" -v <projeto>_jwks:/jwks:ro \
//     -e DATABASE_URL_ADMIN=postgresql://postgres:...@db:5432/estrata \
//     -e AUTH=http://auth:3000/auth -e REST=http://rest:3000 -e ORIGEM=https://localhost \
//     -w /a node:24-alpine node ao-vivo/rotacao.mjs
//
// Passos: cria um usuário descartável como o produto faz (SQL + link de senha), entra, pega um token (kid 1), força a
// chave a "vencer" no banco, pede outro token (o serviço cria a chave nova, grava o JWKS e avisa o PostgREST antes de
// assinar) e confere IMEDIATAMENTE que o PostgREST aceita o token novo E o token velho (período de graça).
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const { DATABASE_URL_ADMIN, AUTH, REST, ORIGEM } = process.env;
const COOKIE = "__Secure-neon-auth.session_token";
const resultados = [];
const confere = (nome, ok, detalhe = "") => {
  resultados.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${detalhe ? "  (" + detalhe + ")" : ""}`);
};

const db = new pg.Client({ connectionString: DATABASE_URL_ADMIN });
await db.connect();
const id = randomUUID();
const email = `rotacao-${id.slice(0, 8)}@exemplo.com.br`;
const senha = "Senha-Rotacao-" + randomBytes(4).toString("hex");
try {
  // Mesmo que app/lib/neon/usuarios.ts: usuário sem credencial + token de senha na tabela verification.
  await db.query(`insert into neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, banned) values ($1,'Rotacao',$2,true,now(),now(),'user',false)`, [id, email]);
  const token = randomBytes(24).toString("base64url");
  await db.query(`insert into neon_auth.verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") values (gen_random_uuid(), $1, $2, now() + interval '1 hour', now(), now())`, [`reset-password:${token}`, id]);
  const post = (caminho, corpo, cookie) =>
    fetch(AUTH + caminho, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGEM, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(corpo) });
  let r = await post("/reset-password", { token, newPassword: senha });
  confere("definir a senha pelo link", r.status === 200, String(r.status));
  r = await post("/sign-in/email", { email, password: senha });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(COOKIE + "="));
  confere("entrar", r.status === 200 && Boolean(cookie), String(r.status));

  const pegarToken = async () => (await (await fetch(AUTH + "/token", { headers: { Origin: ORIGEM, Cookie: cookie } })).json()).token;
  const kidDe = (t) => JSON.parse(Buffer.from(t.split(".")[0], "base64url")).kid;
  const noArquivo = () => JSON.parse(readFileSync("/jwks/jwks.json", "utf8")).keys.map((k) => k.kid);
  const dados = async (t) => (await fetch(REST + "/app_user?select=id", { headers: { Authorization: `Bearer ${t}` } })).status;

  const t1 = await pegarToken();
  const kid1 = kidDe(t1);
  confere("token 1 aceito pelo servidor de dados", (await dados(t1)) === 200, "kid " + kid1);
  confere("JWKS do arquivo tem a chave 1", noArquivo().includes(kid1));

  // Força a rotação: a chave atual "venceu" (continua dentro do período de graça).
  await db.query(`update neon_auth.jwks set "expiresAt" = now() - interval '1 minute'`);
  const t2 = await pegarToken();
  const kid2 = kidDe(t2);
  confere("a chave mudou (kid novo)", kid2 !== kid1, `${kid1} -> ${kid2}`);
  // SEM esperar: o aviso sai antes de o token ser entregue.
  const logo = await dados(t2);
  confere("token novo aceito logo em seguida (sem esperar a volta de segurança)", logo === 200, String(logo));
  confere("JWKS do arquivo tem as duas chaves (a velha em graça)", noArquivo().includes(kid1) && noArquivo().includes(kid2), noArquivo().join(","));
  confere("token velho continua aceito (período de graça)", (await dados(t1)) === 200);
  confere("token adulterado é recusado", (await dados(t2.slice(0, -4) + "AAAA")) === 401);
} finally {
  await db.query(`delete from neon_auth."user" where id = $1`, [id]).catch(() => {});
  await db.end();
}
const falhas = resultados.filter((x) => !x).length;
console.log(falhas ? `\n${falhas} falha(s)` : "\nTUDO PASS");
process.exit(falhas ? 1 : 0);
