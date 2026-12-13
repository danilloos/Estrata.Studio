// Dois conceitos que não se misturam:
//
// 1. GERAR: `APP_URL` é a origem usada para montar link de e-mail e QR. É sempre
//    a canônica da INSTALAÇÃO, vinda de `NEXT_PUBLIC_APP_URL`. `||` (não `??`): ARG de build vazio chega como "".
//    `NEXT_PUBLIC_APP_URL` é ARG de BUILD da imagem (Dockerfile.prod): é gravada no bundle do navegador, então
//    precisa existir no `docker build`, além do ambiente do servidor. Em desenvolvimento e teste, o padrão neutro
//    é `http://localhost:3000`. Em produção sem valor, `APP_URL` fica "" (o import e o build não quebram) e quem
//    precisa de um link absoluto chama `urlDaAplicacao()`, que falha com mensagem clara.
//    O host do link precisa ser do mesmo domínio do remetente do e-mail
//    (link em outro domínio já foi barrado pelo Microsoft 365 de um cliente).
//
// 2. ACEITAR: o app continua atendendo os endereços antigos pelo mesmo serviço,
//    sem redirecionar: QR já impresso e a fila offline guardada nos aparelhos
//    pertencem à origem antiga. Nenhuma lista de hosts é necessária: a checagem
//    de `Origin` da API (`lib/http/origem.ts`) compara com o host da própria
//    requisição e os leitores de QR leem qualquer host.
const PADRAO_LOCAL = "http://localhost:3000";

export const APP_URL: string =
  process.env.NEXT_PUBLIC_APP_URL || (process.env.NODE_ENV === "production" ? "" : PADRAO_LOCAL);

/** Origem absoluta da instalação, ou erro de configuração claro (produção sem `NEXT_PUBLIC_APP_URL`). */
export function urlDaAplicacao(): string {
  if (APP_URL) return APP_URL;
  throw new Error(
    "[configuração] NEXT_PUBLIC_APP_URL ausente em produção: defina o endereço público da instalação (ex.: https://app.suaempresa.com.br) no ambiente do servidor E como ARG de build da imagem. Ver docs/configuracao.md, seção 1.",
  );
}
