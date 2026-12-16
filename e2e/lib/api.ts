import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BASE, CONTEINER_APP, SENHA } from "./ambiente";

const execFileP = promisify(execFile);

export type Chamada = { metodo: "GET" | "POST" | "PATCH" | "DELETE"; caminho: string; corpo?: unknown };
export type Resposta = { status: number; texto: string; json: unknown };

// A API de dados e o login não ficam publicados fora da pilha. Este pequeno programa roda DENTRO do contêiner do
// aplicativo (que já enxerga os dois), entra como a pessoa, pega o JWT e faz as chamadas pedidas, como faria um atacante
// com um token válido. Sem e-mail, as chamadas saem sem token (anônimo).
const PROGRAMA = `
const entrada = JSON.parse(await new Promise((ok) => { let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => ok(s)); }));
const auth = process.env.AUTH_BASE_URL ?? process.env.NEON_AUTH_BASE_URL;
const dados = process.env.DATA_API_URL ?? process.env.NEON_DATA_API_URL;
let jwt = null;
if (entrada.email) {
  const cab = { "Content-Type": "application/json", Origin: entrada.origem };
  const r = await fetch(auth + "/sign-in/email", { method: "POST", headers: cab, body: JSON.stringify({ email: entrada.email, password: entrada.senha }) });
  const cookie = (r.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).find((c) => c.includes("session_token="));
  const t = await fetch(auth + "/token", { headers: { Cookie: cookie ?? "", Origin: entrada.origem } });
  jwt = (await t.json()).token ?? null;
  if (!jwt) { console.log(JSON.stringify({ erro: "sem token para " + entrada.email })); process.exit(0); }
}
const saidas = [];
for (const c of entrada.chamadas) {
  const h = { "Content-Type": "application/json" };
  if (jwt) h.Authorization = "Bearer " + jwt;
  const r = await fetch(dados + c.caminho, { method: c.metodo, headers: h, body: c.corpo === undefined ? undefined : JSON.stringify(c.corpo) });
  saidas.push({ status: r.status, texto: await r.text() });
}
console.log(JSON.stringify(saidas));
`;

/** Faz chamadas diretas à API de dados com o token da pessoa (ou sem token, se `email` for null). */
export async function chamarApi(email: string | null, chamadas: Chamada[], senha = SENHA): Promise<Resposta[]> {
  const entrada = JSON.stringify({ email, senha, origem: BASE, chamadas });
  const proc = execFileP("docker", ["exec", "-i", CONTEINER_APP, "node", "--input-type=module", "-e", PROGRAMA], { maxBuffer: 10_000_000 });
  proc.child.stdin?.end(entrada);
  const { stdout } = await proc;
  const bruto = JSON.parse(stdout.trim().split("\n").pop() ?? "null") as unknown;
  if (!Array.isArray(bruto)) throw new Error(`Não consegui chamar a API de dados como ${email}: ${JSON.stringify(bruto)}`);
  return (bruto as { status: number; texto: string }[]).map((r) => {
    let json: unknown = null;
    try {
      json = JSON.parse(r.texto);
    } catch {
      /* corpo sem JSON */
    }
    return { ...r, json };
  });
}

export const UUID_ZERO = "00000000-0000-0000-0000-000000000000";
