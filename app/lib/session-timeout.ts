/**
 * Timeout de sessão por inatividade (1h).
 *
 * **Por que existe:** o Supabase Auth mantém a sessão viva indefinidamente
 * enquanto o refresh token for renovado — um browser esquecido aberto no
 * canteiro continua autenticado dias depois. O requisito operacional é
 * derrubar o login após 1h sem atividade.
 *
 * **Como funciona (duas camadas, a de servidor é a que vale):**
 *
 *  1. **Middleware (fonte da verdade).** Cada request de página/Server Action
 *     carimba `pavicycle_last_seen` (httpOnly) com o instante atual. Se o
 *     carimbo anterior já passou de `INACTIVITY_TIMEOUT_MS`, o middleware
 *     chama `supabase.auth.signOut()` (revoga o refresh token no servidor),
 *     apaga os cookies de sessão e redireciona para `/login?motivo=inatividade`.
 *
 *  2. **Watchdog no client (`components/shell/InactivityWatchdog.tsx`).** Só
 *     UX: sem ele, uma aba parada continua exibindo dado da obra na tela até
 *     alguém clicar. O watchdog dispara o logout sozinho ao completar 1h — mas
 *     nunca é a garantia, porque JS desligado/aba suspensa não executa.
 *
 * **Rotas `/api`**: o middleware não roda `getUser()` nelas (custo), mas
 * aplica o mesmo gate por carimbo — expirado devolve 401 e o carimbo só é
 * renovado se já existir (nunca criado para request anônimo).
 *
 * O cookie é `httpOnly` — JS da página não forja carimbo. Um atacante de posse
 * dos cookies de sessão também teria este, então o carimbo não é uma defesa
 * contra roubo de cookie: ele limita a janela de sessão ociosa legítima.
 */

/** Janela máxima de inatividade antes do logout forçado. */
export const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000; // 1 hora

/** Cookie com o instante (epoch ms) do último request autenticado. */
export const LAST_SEEN_COOKIE = "pavicycle_last_seen";

/** Marca na querystring do /login que o logout veio do timeout, não do usuário. */
export const MOTIVO_INATIVIDADE = "inatividade";

/** Para onde mandar quem está com a sessão vencida (mesmo destino do middleware). */
export const URL_LOGIN_INATIVIDADE = `/login?motivo=${MOTIVO_INATIVIDADE}`;

export const MSG_SESSAO_EXPIRADA = "Sua sessão expirou. Entre de novo para continuar.";

/**
 * Server action chamada com a sessão vencida: o middleware responde com o HTML
 * do login e o Next lança este erro genérico, em inglês. Reconhecemos pela frase.
 */
export function ehErroSessaoExpirada(err: unknown): boolean {
  return err instanceof Error && /unexpected response was received from the server/i.test(err.message);
}

/** Evento de janela que o `InactivityWatchdog` escuta para mostrar o aviso de sessão expirada. */
export const EVENTO_SESSAO_EXPIRADA = "estrata:sessao-expirada";

/**
 * Para o `catch` de formulário que trata o erro da action: se for o erro de sessão,
 * repassa ao aviso (evento comum) e devolve true — o formulário não mostra "falha de rede".
 */
export function avisarSeSessaoExpirada(err: unknown): boolean {
  if (!ehErroSessaoExpirada(err)) return false;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_SESSAO_EXPIRADA));
  return true;
}

/**
 * Opções do cookie de carimbo. `maxAge` propositalmente maior que a janela:
 * o cookie precisa SOBREVIVER ao vencimento para que o middleware consiga
 * ler o carimbo velho e decidir pelo logout. Um cookie que expira junto com
 * a janela sumiria do request e o carimbo velho viraria "primeiro acesso".
 */
export const LAST_SEEN_COOKIE_OPTS = {
  path: "/",
  maxAge: Math.floor((INACTIVITY_TIMEOUT_MS * 24) / 1000),
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  httpOnly: true,
};

/**
 * Decide se a sessão deve cair por inatividade.
 *
 * Ausência de carimbo NÃO expira: é o primeiro request depois do login (ou de
 * um deploy anterior a esta feature). Carimbo ilegível também não expira —
 * o request seguinte reescreve um carimbo válido.
 */
export function sessaoExpiradaPorInatividade(
  carimbo: string | undefined,
  agoraMs: number,
  janelaMs: number = INACTIVITY_TIMEOUT_MS
): boolean {
  if (!carimbo) return false;
  const ultimo = Number(carimbo);
  if (!Number.isFinite(ultimo) || ultimo <= 0) return false;
  // Carimbo no futuro (relógio do cliente/servidor divergente) não expira.
  if (ultimo > agoraMs) return false;
  return agoraMs - ultimo > janelaMs;
}
