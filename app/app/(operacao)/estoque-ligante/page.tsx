/**
 * Rota legada — o saldo de ligante vive nas contas de `/ligantes`. Redirect 308
 * permanente, mesmo padrão de `/patios-fresado` → `/rap` (T-97).
 */

import { permanentRedirect } from "next/navigation";

export default function EstoqueLigantePage() {
  permanentRedirect("/ligantes");
}
