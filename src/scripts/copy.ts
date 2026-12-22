for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  button.addEventListener('click', async () => {
    const field = document.getElementById(button.dataset.copy!) as HTMLTextAreaElement;
    await navigator.clipboard.writeText(field.value);
    button.textContent = 'Copiado';
  });
}
