// Reglas compartidas entre el worker de la Mac y el panel. Sin dependencias.
export const MAX_INTENTOS = 3;

// Respuestas a una postulación ya enviada. Se marcan desde el panel.
export const SEGUIMIENTO = ["respondida", "entrevista", "rechazada"];

// Minutos hasta el próximo intento. Separados para no gastar los tres durante un corte o sin cuota.
// El último es solo el margen para que termine antes de mostrarse como fallida.
const ESPERAS = [30, 360, 15];

// Las pedidas desde el panel y las cargadas a mano se preparan sin mirar el puntaje.
export const wanted = (o) => Boolean(o.pedida) || o.modalidad === "manual";
export const porPreparar = (o, minimo) => wanted(o) || o.puntaje >= minimo;

const esperando = (o, ahora) => Date.parse(o.proximoIntento ?? "") > ahora;
export const disponible = (o, ahora) => (o.intentos ?? 0) < MAX_INTENTOS && !esperando(o, ahora);
export const fallida = (o, ahora) => (o.intentos ?? 0) >= MAX_INTENTOS && !esperando(o, ahora);

/** Se anota ANTES de llamar a la IA: un corte o una caída también cuentan. */
export function anotarIntento(o, ahora) {
  o.intentos = (o.intentos ?? 0) + 1;
  o.proximoIntento = new Date(ahora + ESPERAS[Math.min(o.intentos, ESPERAS.length) - 1] * 60000).toISOString();
}

export const CONTADORES = ["intentos", "proximoIntento"];
