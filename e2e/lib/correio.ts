import { expect } from "@playwright/test";
import { CORREIO } from "./ambiente";

type Resumo = { messages?: { ID: string }[] };
type Mensagem = { Text?: string; HTML?: string };

/** Espera o e-mail de convite (ou de nova senha) para o endereço e devolve o link de ativação. */
export async function linkDoConvite(email: string): Promise<string> {
  let link = "";
  await expect
    .poll(
      async () => {
        const r = await fetch(`${CORREIO}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
        const j = (await r.json()) as Resumo;
        for (const m of j.messages ?? []) {
          const d = (await (await fetch(`${CORREIO}/api/v1/message/${m.ID}`)).json()) as Mensagem;
          const achado = /https?:\/\/[^\s"'<>]*\/convite\?token=[A-Za-z0-9_-]+/.exec(`${d.Text ?? ""} ${d.HTML ?? ""}`);
          if (achado) {
            link = achado[0].replace(/&amp;/g, "&");
            return true;
          }
        }
        return false;
      },
      { message: `Esperava um e-mail de convite para ${email} no correio de teste, mas nenhum chegou.`, timeout: 30_000 },
    )
    .toBe(true);
  return link;
}

/** Espera um e-mail para o endereço cujo texto traz o trecho, e devolve o texto. */
export async function textoDoEmail(email: string, trecho: string): Promise<string> {
  let texto = "";
  await expect
    .poll(
      async () => {
        const r = await fetch(`${CORREIO}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
        for (const m of ((await r.json()) as Resumo).messages ?? []) {
          const d = (await (await fetch(`${CORREIO}/api/v1/message/${m.ID}`)).json()) as Mensagem;
          if (d.Text?.includes(trecho)) {
            texto = d.Text;
            return true;
          }
        }
        return false;
      },
      { message: `Esperava um e-mail para ${email} com "${trecho}" no correio de teste, mas nenhum chegou.`, timeout: 30_000 },
    )
    .toBe(true);
  return texto;
}
