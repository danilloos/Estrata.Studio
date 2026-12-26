import { redirect } from "next/navigation";

/** A lista de moldagens vive em Fichas de ensaio, na categoria Concreto. O endereço antigo continua abrindo. */
export default function ConcretoPage() {
  redirect("/fichas?categoria=concreto");
}
