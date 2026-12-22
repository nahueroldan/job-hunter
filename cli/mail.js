import nodemailer from "nodemailer";

/**
 * true solo si es seguro que el mail no salió: el servidor respondió con un rechazo, o falló antes de enviar.
 * Un corte o timeout puede llegar después de que Gmail lo aceptó.
 */
export const wasNotSent = (e) => Boolean(e?.responseCode) || ["EAUTH", "EDNS"].includes(e?.code);

/** `pdf`: ruta local (CLI) o `{ filename, content }` (panel). */
export async function sendMail({ to, subject, text, pdf, fromName }) {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
  if (!user || !pass) throw new Error("Faltan GMAIL_USER y GMAIL_APP_PASSWORD en .env");
  // Timeouts cortos: el panel no puede dejar un envío colgado.
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
  await transport.sendMail({ from: { name: fromName, address: user }, to, subject, text, attachments: [typeof pdf === "string" ? { path: pdf } : pdf] });
}
