import nodemailer from "nodemailer";

export async function sendMail({ to, subject, text, pdf, fromName }) {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
  if (!user || !pass) throw new Error("Faltan GMAIL_USER y GMAIL_APP_PASSWORD en .env");
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  await transport.sendMail({ from: { name: fromName, address: user }, to, subject, text, attachments: [{ path: pdf }] });
}
