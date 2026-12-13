import { redirect } from "next/navigation";

/**
 * T-165 f3 — o cadastro virou painel flutuante em `/estudos` (`?novo=concreto`).
 * A rota continua existindo só para não quebrar links e favoritos antigos.
 */
export default function NovoEstudoConcretoPage() {
  redirect("/estudos?novo=concreto");
}
