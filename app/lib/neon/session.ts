import { createRemoteJWKSet, jwtVerify, decodeJwt, errors, type JWTVerifyGetKey } from "jose";
import { enderecoAuth } from "@/lib/instalacao/servicos";
import { renovarJwt, type RenovacaoJwt } from "./auth-client";

/**
 * Sessão do app sobre o Neon Auth — SPECS §Migracao-Neon §3, fase M3.
 *
 * Dois cookies HTTP-only, ambos do domínio do app:
 *   - `pc_session`: token de sessão do Neon Auth (7 dias). É a credencial.
 *   - `pc_jwt`: JWT EdDSA (~15 min) emitido pelo Neon Auth para esta sessão.
 *     Vai como Bearer ao Data API e identifica o usuário no servidor.
 *     O middleware o renova quando falta < 60 s para expirar.
 *
 * O JWT é SEMPRE verificado (assinatura via JWKS do Neon Auth + `exp`) antes
 * de ser usado como identidade — o cookie é HTTP-only, mas o servidor não
 * confia em conteúdo de cookie sem prova.
 */

export const APP_SESSION_COOKIE = "pc_session";
export const APP_JWT_COOKIE = "pc_jwt";

export const SESSION_COOKIE_OPTS = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 7,
};

export const JWT_RENOVAR_ANTES_S = 60;

/**
 * Depois de uma renovação que falhou por indisponibilidade (serviço de login fora), o processo não tenta de novo por
 * este tempo. Memória DESTE processo: com várias instâncias do app, cada uma faz a sua tentativa (no máximo uma por
 * instância a cada janela). Recusa (401/403) e sucesso não pausam nada.
 */
export const PAUSA_RENOVACAO_MS = 10_000;
let renovacaoPausadaAte = 0;

/** Para testes: esquece a pausa da renovação. */
export function reiniciarMemoriaDoLogin(): void {
  renovacaoPausadaAte = 0;
}

export type AppUser = {
  id: string;
  email: string | null;
  name: string | null;
  emailVerified: boolean;
};

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function getJwks() {
  if (!jwks) {
    const base = enderecoAuth();
    if (!base) throw new Error("[session] NEON_AUTH_BASE_URL (ou AUTH_BASE_URL) não configurada");
    jwks = createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`));
  }
  return jwks;
}

/**
 * T-224 F3 (C-15). Algoritmo sempre restrito a assimétricos (barra `none` e
 * HS*). Emissor e audiência só são exigidos quando as variáveis estão
 * definidas: o valor real vem do payload do `pc_jwt` de produção e exigir um
 * valor chutado deslogaria todo mundo.
 */
function opcoesVerificacao() {
  const issuer = process.env.NEON_AUTH_JWT_ISSUER || undefined;
  const audience = process.env.NEON_AUTH_JWT_AUDIENCE || undefined;
  return { algorithms: ["EdDSA", "ES256", "RS256"], ...(issuer && { issuer }), ...(audience && { audience }) };
}

/**
 * Resultado da verificação do JWT, com a falha de BUSCA DAS CHAVES separada de token inválido:
 *  - `ok`: assinatura, validade, emissor e algoritmo conferidos.
 *  - `invalido`: o token é que está errado (assinatura, vencido, emissor/audiência, algoritmo, malformado).
 *  - `indisponivel`: não foi possível buscar as chaves do serviço de login (cache frio ou vencido com o serviço fora).
 *    NÃO diz nada sobre a sessão: o chamador não apaga cookie, mas também não serve nada protegido.
 */
export type VerificacaoJwt = { estado: "ok"; user: AppUser } | { estado: "invalido" } | { estado: "indisponivel" };

// Só estes erros da biblioteca dizem "a busca das chaves não funcionou" (tempo esgotado, resposta que não é 200 ou
// que não é JSON, conjunto de chaves ilegível). Chave que não existe (`JWKSNoMatchingKey`) é token com kid estranho.
const FALHA_DE_BUSCA_DE_CHAVES = new Set(["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC", "ERR_JWKS_INVALID"]);

function erroDeBuscaDeChaves(err: unknown): boolean {
  // Erro que não é da biblioteca (TypeError de rede, AbortError, configuração ausente) só pode vir da busca/montagem do
  // conjunto de chaves: a verificação em si só lança erros da biblioteca para token ruim.
  if (err instanceof errors.JOSEError) return FALHA_DE_BUSCA_DE_CHAVES.has(err.code);
  return true;
}

export async function verificarJwtDetalhado(token: string | undefined | null): Promise<VerificacaoJwt> {
  if (!token) return { estado: "invalido" };
  // Marca só quando a falha nasce dentro da BUSCA das chaves: um token malformado que quebra a verificação por outro
  // motivo (tipo de chave, algoritmo) continua sendo token inválido e nunca vira "serviço fora".
  let buscaFalhou = false;
  try {
    const chaves: JWTVerifyGetKey = async (cabecalho, entrada) => {
      try {
        return await getJwks()(cabecalho, entrada);
      } catch (err) {
        if (erroDeBuscaDeChaves(err)) buscaFalhou = true;
        throw err;
      }
    };
    const { payload } = await jwtVerify(token, chaves, opcoesVerificacao());
    if (typeof payload.sub !== "string") return { estado: "invalido" };
    return {
      estado: "ok",
      user: {
        id: payload.sub,
        email: typeof payload.email === "string" ? payload.email : null,
        name: typeof payload.name === "string" ? payload.name : null,
        emailVerified: payload.emailVerified === true,
      },
    };
  } catch {
    return { estado: buscaFalhou ? "indisponivel" : "invalido" };
  }
}

/** Verifica o JWT do Neon Auth. Null se inválido, vencido ou se não deu para conferir (nunca dá acesso sem conferir). */
export async function verificarJwt(token: string | undefined | null): Promise<AppUser | null> {
  const r = await verificarJwtDetalhado(token);
  return r.estado === "ok" ? r.user : null;
}

/** Segundos até o JWT expirar (sem verificar assinatura — só para decidir renovar). */
export function segundosParaExpirar(token: string | undefined | null, agoraMs = Date.now()): number {
  if (!token) return -1;
  try {
    const { exp } = decodeJwt(token);
    return typeof exp === "number" ? exp - Math.floor(agoraMs / 1000) : -1;
  } catch {
    return -1;
  }
}

/**
 * Garante um JWT válido para a sessão: reaproveita o do cookie se ainda tem
 * folga; senão pede um novo ao Neon Auth. `renovado` diz ao chamador se deve
 * regravar o cookie `pc_jwt`.
 *
 * Três resultados além do sucesso:
 *  - `null`: sem sessão ou o serviço de login RECUSOU (401/403). O chamador pode apagar os cookies.
 *  - `{ indisponivel: true }`: o serviço de login falhou (5xx, tempo esgotado, exceção) e não há token que ainda
 *    valha. NÃO é sessão e NÃO é "deslogado": o chamador não apaga cookie e não serve nada protegido.
 *  - falha na renovação mas o token do cookie ainda não venceu: segue com ele (a assinatura e o `exp` continuam
 *    sendo conferidos por `verificarJwt`).
 */
export type SessaoJwt = { jwt: string; renovado: boolean } | { indisponivel: true } | null;

export async function jwtDaSessao(
  sessionToken: string | undefined | null,
  jwtAtual: string | undefined | null
): Promise<SessaoJwt> {
  if (!sessionToken) return null;
  if (jwtAtual && segundosParaExpirar(jwtAtual) > JWT_RENOVAR_ANTES_S) {
    return { jwt: jwtAtual, renovado: false };
  }
  // Pausa depois de falha por indisponibilidade: sem isto cada chamada do mesmo pedido (middleware, cliente do
  // servidor, páginas) esperava o tempo limite de novo (~25 s por página nos últimos 60 s do token).
  const r: RenovacaoJwt = Date.now() < renovacaoPausadaAte ? { estado: "indisponivel" } : await renovarJwt(sessionToken);
  if (r.estado === "indisponivel" && Date.now() >= renovacaoPausadaAte) renovacaoPausadaAte = Date.now() + PAUSA_RENOVACAO_MS;
  if (r.estado === "ok") return { jwt: r.jwt, renovado: true };
  if (r.estado === "recusado") return null;
  if (jwtAtual && segundosParaExpirar(jwtAtual) > 0) return { jwt: jwtAtual, renovado: false };
  return { indisponivel: true };
}
