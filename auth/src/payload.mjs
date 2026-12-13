// Conteúdo do token (JWT) além do que o plugin já põe (sub, iat, exp, iss, aud).
//
// `role` é o papel do Postgres que o PostgREST assume: sempre `authenticated`. O `role` do usuário no Better Auth
// (campo do plugin admin: user/admin) é outra coisa e NÃO vai para o token; sem esta definição o token levaria
// role="user" e o PostgREST recusaria com 401 ("role user does not exist"). O produto lê email, name e emailVerified
// (app/lib/neon/session.ts).
export function definirPayload({ user }) {
  return {
    role: "authenticated",
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
  };
}
