// Envío de la postulación desde el servidor. Sin imports de Astro para poder probarlo con node:test.
import { wasNotSent } from '../../cli/mail.js';
import type { Db } from './db.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  fromName: string;
  pdf: { filename: string; content: Buffer };
}

export interface SendResult {
  status: number;
  error?: string;
}

// Una sola dirección: sin comas ni `<>`, que nodemailer interpretaría como más destinatarios.
const ADDRESS = /^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()"]+$/;

export async function sendApplication(db: Db, id: string, message: string, send: ((mail: Mail) => Promise<void>) | null): Promise<SendResult> {
  if (!send) return { status: 503, error: 'El envío de mail no está configurado en el servidor.' };
  const text = message.replace(/\r\n/g, '\n');
  if (!text.trim() || text.length > 5000) return { status: 400, error: 'El mensaje está vacío o supera los 5000 caracteres.' };

  // Reserva atómica: solo un pedido puede pasar de `lista` a `enviando`. Guarda el mensaje en el mismo paso.
  const [offer] = await db.query<{ email: string | null; asunto: string | null; pdf: string | null; cv: string | null }>(
    `UPDATE ofertas SET estado = 'enviando', data = data || $2::jsonb, actualizado = now()
     WHERE id = $1 AND estado = 'lista'
     RETURNING data->>'email' AS email, data->>'asunto' AS asunto, data->>'pdf' AS pdf, encode(cv, 'base64') AS cv`,
    [id, JSON.stringify({ mensaje: text })],
  );
  if (!offer) return { status: 409, error: 'No se envió: la oferta ya se envió, se está enviando o cambió. Recargá la página.' };
  const release = () => db.query("UPDATE ofertas SET estado = 'lista', actualizado = now() WHERE id = $1 AND estado = 'enviando'", [id]);

  const { email, asunto, pdf, cv } = offer;
  if (!email || !ADDRESS.test(email) || !asunto || !cv) {
    await release();
    return { status: 422, error: 'No se envió: falta un mail válido, el asunto o el CV.' };
  }

  // El nombre del archivo lo arma la Mac como `CV <nombre>.pdf`; de ahí sale también el remitente.
  const filename = pdf?.split('/').pop() ?? 'CV.pdf';
  const fromName = filename.replace(/^CV\s*|\.pdf$/gi, '');
  try {
    await send({ to: email, subject: asunto, text, fromName, pdf: { filename, content: Buffer.from(cv, 'base64') } });
  } catch (e) {
    console.error('Falló el envío', (e as { code?: string }).code ?? '');
    if (!wasNotSent(e)) {
      return { status: 502, error: 'Envío sin confirmar: revisá los Enviados de Gmail antes de reintentar. Recargá la página.' };
    }
    await release();
    return { status: 502, error: 'No se pudo enviar el mail. La oferta sigue en "Para revisar".' };
  }

  try {
    await db.query("UPDATE ofertas SET estado = 'enviada', data = data || $2::jsonb, actualizado = now() WHERE id = $1 AND estado = 'enviando'", [
      id,
      JSON.stringify({ fecha: new Date().toISOString() }),
    ]);
  } catch {
    // Queda en `enviando`: no se puede reenviar por accidente.
    return { status: 500, error: 'El mail salió, pero no se pudo registrar. No lo reenvíes: marcala con "Ya me postulé" en unos minutos.' };
  }
  return { status: 204 };
}
