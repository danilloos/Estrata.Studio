/**
 * Fachada de nome antigo. O envio de e-mail mora em `./enviar` (dois motores: Resend e SMTP). Este arquivo só
 * reexporta, para os importadores existentes (`lib/carga/avisos.ts`, `/admin/usuarios`) continuarem iguais.
 */
export { sendSystemEmail, emailConfigurado } from "./enviar";
export type { SystemEmailInput } from "./enviar";
