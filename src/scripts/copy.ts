for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  button.addEventListener('click', async () => {
    const field = document.getElementById(button.dataset.copy!) as HTMLTextAreaElement;
    await navigator.clipboard.writeText(field.value);
    button.querySelector('span')!.textContent = 'Copiado';
  });
}

// El mail usa lo que está escrito ahora, aunque no se haya guardado.
for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-mail]')) {
  link.addEventListener('click', () => {
    const field = document.getElementById(link.dataset.mail!) as HTMLTextAreaElement;
    link.href = link.href.replace(/body=.*$/, `body=${encodeURIComponent(field.value)}`);
  });
}
