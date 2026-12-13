import { redirect } from "next/navigation";

/**
 * T-165 f3 — o cadastro virou painel flutuante na própria listagem
 * (`/usinas?novo=1`). A rota continua existindo só para não quebrar links e
 * favoritos antigos; a autenticação e os dados ficam a cargo da listagem.
 */
export default function NovaUsinaPage() {
  redirect("/usinas?novo=1");
}
