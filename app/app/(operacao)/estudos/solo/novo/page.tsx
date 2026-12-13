import { redirect } from "next/navigation";

/**
 * T-165 f3 — o cadastro virou painel flutuante em `/estudos` (`?novo=solo`).
 * A rota continua existindo só para não quebrar links e favoritos antigos.
 */
export default function NovoEstudoSoloPage() {
  redirect("/estudos?novo=solo");
}
