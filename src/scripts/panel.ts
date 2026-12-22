// Mejora sobre formularios que ya funcionan sin JS: guarda sin recargar para no perder ediciones.
const dirty = new Set<HTMLFormElement>();
const field = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
const say = (form: Element, text: string) => (form.querySelector('[data-status]')!.textContent = text);

async function send(form: HTMLFormElement, action: string): Promise<boolean> {
  const data = new FormData(form);
  data.set('accion', action);
  try {
    const res = await fetch('/api/ofertas', { method: 'POST', body: new URLSearchParams(data as never), headers: { Accept: 'application/json' } });
    if (res.status === 204) {
      dirty.delete(form);
      return true;
    }
    say(
      form,
      res.status === 401
        ? 'Tu sesión venció. Entrá de nuevo en otra pestaña y repetí: tu texto sigue acá.'
        : res.status === 409
          ? await res.text()
          : 'No se pudo guardar. Probá de nuevo.',
    );
  } catch {
    say(form, 'Sin conexión. Tu texto sigue acá.');
  }
  return false;
}

async function copy(form: Element, id: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(field(id).value);
    say(form, 'Mensaje copiado.');
    return true;
  } catch {
    say(form, 'No se pudo copiar: seleccioná el texto y copialo a mano.');
    return false;
  }
}

function bump(tab: string, by: number) {
  const count = document.querySelector(`[data-count="${tab}"]`);
  if (count) count.textContent = String(Number(count.textContent) + by);
}

// La tarjeta se queda en "Enviadas": solo cambia lo que muestra.
function showFollowUp(form: HTMLFormElement, chosen: HTMLButtonElement) {
  const answered = chosen.value !== 'corregir';
  form.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b === chosen)));
  form.querySelectorAll<HTMLElement>('[data-solo-enviada]').forEach((el) => (el.hidden = answered));
  const message = form.querySelector('textarea');
  if (message) message.readOnly = answered;
  form.closest('article')!.querySelector('[data-estado]')!.textContent = chosen.textContent;
  say(form, `Marcada como "${chosen.textContent}".`);
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-card]')) {
  form.addEventListener('input', () => {
    dirty.add(form);
    say(form, '');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter as HTMLButtonElement;
    const action = button.value;
    // En seguimiento se bloquea todo el grupo: dos toques seguidos dejarían la pantalla desfasada.
    const locked = button.hasAttribute('aria-pressed') ? form.querySelectorAll<HTMLButtonElement>('[aria-pressed]') : [button];
    locked.forEach((b) => (b.disabled = true));
    const ok = await send(form, action);
    locked.forEach((b) => (b.disabled = false));
    if (!ok) return;
    if (button.hasAttribute('aria-pressed')) return showFollowUp(form, button);
    if (action === 'guardar') return void say(form, 'Guardado.');
    if (action === 'preparar') {
      button.remove();
      return void say(form, 'Pedida: tu Mac la prepara sola.');
    }
    if (action === 'reintentar') {
      button.remove();
      return void say(form, 'Tu Mac la vuelve a intentar.');
    }
    const from = (form.elements.namedItem('ver') as HTMLInputElement).value;
    // Restaurar un envío sin confirmar la deja en la misma lista.
    if (action === 'restaurar' && from === 'lista') return location.reload();
    bump(from, -1);
    if (action !== 'restaurar') bump(action, 1);
    form.closest('article')!.remove();
    document.getElementById('estado-global')!.textContent =
      action === 'enviada' ? 'Marcada como enviada.' : action === 'descartada' ? 'Descartada. La podés restaurar desde Descartadas.' : 'Restaurada.';
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  button.addEventListener('click', () => copy(button.closest('form')!, button.dataset.copy!));
}

// El enlace se abre solo (sin bloqueo de popups); de paso copia y guarda el mensaje.
for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-apply]')) {
  link.addEventListener('click', async () => {
    const form = link.closest('form')!;
    const copied = await copy(form, link.dataset.apply!);
    if (dirty.has(form)) await send(form, 'guardar');
    if (copied) say(form, 'Mensaje copiado. Cuando termines, tocá "Ya me postulé".');
  });
}

// Envía desde el servidor, con el CV adjunto, el mensaje que está en pantalla. Siempre pide confirmación.
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-send]')) {
  button.addEventListener('click', async () => {
    const form = button.closest('form')!;
    const { to, subject, send: id } = button.dataset;
    if (!confirm(`¿Enviar la postulación con el CV adjunto?\n\nPara: ${to}\nAsunto: ${subject}`)) return;
    const buttons = form.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    say(form, 'Enviando...');
    const data = new FormData(form);
    data.set('mensaje', field(id!).value);
    try {
      const res = await fetch('/api/enviar', { method: 'POST', body: new URLSearchParams(data as never) });
      if (res.status === 204) {
        dirty.delete(form);
        bump('lista', -1);
        bump('enviada', 1);
        form.closest('article')!.remove();
        document.getElementById('estado-global')!.textContent = `Postulación enviada a ${to}.`;
        return;
      }
      say(form, res.status === 401 ? 'Tu sesión venció. Entrá de nuevo en otra pestaña y repetí: tu texto sigue acá.' : (await res.text()) || 'No se pudo enviar.');
    } catch {
      say(form, 'Se cortó la conexión y no sabemos si salió. Recargá antes de reintentar.');
    }
    buttons.forEach((b) => (b.disabled = false));
  });
}

addEventListener('beforeunload', (event) => {
  if (dirty.size) event.preventDefault();
});
