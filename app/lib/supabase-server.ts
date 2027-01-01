import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { NeonPostgrestClient } from "@neondatabase/postgrest-js";
import { CLIENTE_ASSUMIDO_COOKIE } from "@/lib/auth-cookie";
import {
  APP_JWT_COOKIE,
  APP_SESSION_COOKIE,
  jwtDaSessao,
  verificarJwt,
  type AppUser,
} from "@/lib/neon/session";
import { enderecoDataApi } from "@/lib/instalacao/servicos";
import { signOut as neonSignOut } from "@/lib/neon/auth-client";
import { criarStorage } from "@/lib/neon/storage";

/**
 * Cliente de dados do servidor (Server Components / Route Handlers / Server
 * Actions) — SPECS §Migracao-Neon §1, fases M2/M3.
 *
 * O nome do módulo e a forma do objeto (`from`, `rpc`, `auth.getUser`,
 * `auth.signOut`, `storage`) foram mantidos de propósito: ~100 chamadores e
 * ~60 testes dependem deles. Por baixo não há mais Supabase:
 *   - `from`/`rpc` → Neon Data API (PostgREST) com o JWT do Neon Auth;
 *   - `auth.getUser` → JWT verificado do cookie `pc_jwt` (ver lib/neon/session);
 *   - `storage` → S3 (R2) com trava de tenant no caminho.
 *
 * Server-only — importa `next/headers`.
 */

function dataApiUrl(): string {
  const url = enderecoDataApi();
  if (!url) throw new Error("[db] NEON_DATA_API_URL (ou DATA_API_URL) não configurada");
  return url;
}

export function criarDbClient(
  jwt: string | null,
  user: AppUser | null,
  sessionToken: string | null,
  clienteAssumido: string | null = null
) {
  const headers: Record<string, string> = jwt ? { Authorization: `Bearer ${jwt}` } : {};
  // T-209b: cliente assumido do Master Admin, por navegador (cookie → header).
  // Só tem efeito para platform admin e cliente ativo: o SQL (current_tenant_id)
  // valida; o app nunca decide autorização por este valor.
  if (jwt && clienteAssumido) headers["X-Cliente-Assumido"] = clienteAssumido;
  const pg = new NeonPostgrestClient<any>({
    dataApiUrl: dataApiUrl(),
    options: { global: { fetch: fetchComMomento, headers } },
  });

  let tenantCache: Promise<string | null> | null = null;
  const tenantAtual = () => {
    tenantCache ??= Promise.resolve(pg.rpc("current_tenant_id")).then(
      ({ data }) => (typeof data === "string" ? data : null),
      () => null
    );
    return tenantCache;
  };

  return {
    from: pg.from.bind(pg),
    rpc: pg.rpc.bind(pg),
    schema: pg.schema.bind(pg),
    auth: {
      async getUser(): Promise<{ data: { user: AppUser | null }; error: null }> {
        return { data: { user }, error: null };
      },
      async signOut(): Promise<{ error: null }> {
        if (sessionToken) await neonSignOut(sessionToken);
        try {
          const jar = await cookies();
          jar.delete(APP_SESSION_COOKIE);
          jar.delete(APP_JWT_COOKIE);
        } catch {
          /* Server Component não pode mexer em cookie — middleware limpa */
        }
        return { error: null };
      },
    },
    storage: criarStorage({ tenantAtual }),
  };
}

export type DbClient = ReturnType<typeof criarDbClient>;

/** Cliente de dados posto por quem não usa cookie (aplicativo de campo). Vale só dentro da chamada, nunca entre pedidos. */
const clienteEmUso = new AsyncLocalStorage<DbClient>();

const momentoDoRegistro = new AsyncLocalStorage<string>();

/** Repassa ao banco a hora do lançamento feito sem internet (0263). */
function fetchComMomento(entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const momento = momentoDoRegistro.getStore();
  if (!momento) return fetch(entrada, init);
  const headers = new Headers(init?.headers);
  headers.set("X-Registrado-Em", momento);
  return fetch(entrada, { ...init, headers });
}

/**
 * Roda `fazer` informando ao banco quando o aparelho registrou o lançamento. A obra parada aceita, com marca de atraso, o que
 * foi registrado antes da parada (DECISÃO-527); sem a hora, vale a hora do recebimento.
 */
export function comMomentoDoRegistro<T>(iso: string | undefined, fazer: () => Promise<T>): Promise<T> {
  return iso ? momentoDoRegistro.run(iso, fazer) : fazer();
}

/** Roda `fazer` com `createServerClient()` devolvendo `db`. O chamador já conferiu a sessão (`lib/campo/sessao_movel`). */
export function comClienteDeDados<T>(db: DbClient, fazer: () => Promise<T>): Promise<T> {
  return clienteEmUso.run(db, fazer);
}

export async function createServerClient(): Promise<DbClient> {
  const emUso = clienteEmUso.getStore();
  if (emUso) return emUso;
  const jar = await cookies();
  const sessionToken = jar.get(APP_SESSION_COOKIE)?.value ?? null;
  const resultado = await jwtDaSessao(sessionToken, jar.get(APP_JWT_COOKIE)?.value);
  // `{ indisponivel: true }` (serviço de login fora do ar, sem token que valha): sem token e sem usuário, ou seja,
  // sem acesso; este caminho nunca apaga cookie.
  const sessao = resultado && "jwt" in resultado ? resultado : null;
  const user = sessao ? await verificarJwt(sessao.jwt) : null;
  if (sessao?.renovado && user) {
    try {
      jar.set(APP_JWT_COOKIE, sessao.jwt, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      });
    } catch {
      /* Server Component — o middleware regrava no próximo request */
    }
  }
  const clienteAssumido = jar.get(CLIENTE_ASSUMIDO_COOKIE)?.value ?? null;
  return criarDbClient(user ? sessao!.jwt : null, user, sessionToken, clienteAssumido);
}
