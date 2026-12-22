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
    say(form, res.status === 401 ? 'Tu sesión venció. Entrá de nuevo en otra pestaña y repetí: tu texto sigue acá.' : 'No se pudo guardar. Probá de nuevo.');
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

for (const form of document.querySelectorAll<HTMLFormElement>('[data-card]')) {
  form.addEventListener('input', () => {
    dirty.add(form);
    say(form, '');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter as HTMLButtonElement;
    const action = button.value;
    button.disabled = true;
    const ok = await send(form, action);
    button.disabled = false;
    if (!ok) return;
    if (action === 'guardar') return void say(form, 'Guardado.');
    if (action === 'preparar') {
      button.remove();
      return void say(form, 'Pedida: se prepara en la próxima corrida de tu Mac.');
    }
    const from = (form.elements.namedItem('ver') as HTMLInputElement).value;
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

// El mail usa lo que está escrito ahora, aunque no se haya guardado.
for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-mail]')) {
  link.addEventListener('click', () => {
    link.href = link.href.replace(/body=.*$/, `body=${encodeURIComponent(field(link.dataset.mail!).value)}`);
  });
}

addEventListener('beforeunload', (event) => {
  if (dirty.size) event.preventDefault();
});
