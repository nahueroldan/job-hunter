# job-hunter

Busca ofertas, las puntúa contra tu perfil y deja CV y mensaje listos. Nada se envía sin tu aprobación.

Dos partes sobre la misma base Neon:

- **Mac** (`cli/`): busca, puntúa, redacta y genera los PDF con tu plan de Claude.
- **Panel web** (`src/`, Astro en Vercel): revisás, editás, bajás el CV y marcás lo que mandaste. Solo entran los emails de `ADMIN_EMAILS`.

## Uso

```sh
npm install
cp .env.example .env   # completar DATABASE_URL
npm run db:migrate
npm run todo           # buscar, puntuar y preparar
```

Después revisás en el panel, o en la terminal con `npm run revisar` (en la Mac que generó los PDF).

## Enviar postulaciones

En las ofertas con mail, "Enviar postulación" manda desde el servidor el mensaje que ves, con el asunto y el CV guardados en la base, previa confirmación. Requiere `GMAIL_USER` y `GMAIL_APP_PASSWORD` (una [contraseña de aplicación](https://myaccount.google.com/apppasswords)) en las variables del proyecto en Vercel.

Cada oferta se envía una sola vez: queda `enviando` mientras sale. Si aparece como "Envío sin confirmar", revisá los Enviados de Gmail y, pasados 5 minutos, marcala con "Ya me postulé" o "Restaurar".

Ofertas de LinkedIn u otros sitios:

```sh
npm run agregar -- oferta.txt "Senior Frontend" "Empresa" https://...
```

## Ajustes

- `profile.json`: tus datos (no se sube a git; ver `profile.example.json`). La IA solo puede usar lo que está ahí.
- `config.json`: búsquedas, puntaje mínimo, tamaño de tanda y modelos.

## Configurar el login

En Google Cloud Console, creá un cliente OAuth de tipo "Aplicación web" con las URI de redirección `https://<dominio>/api/auth/callback` y `http://localhost:4321/api/auth/callback`. Cargá `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS` y `DATABASE_URL` en Vercel y volvé a desplegar.

## Límites

- Única fuente automática: GetOnBoard. LinkedIn no se automatiza (sus términos lo prohíben).
- El resumen del CV y el mensaje los escribe un modelo: leelos antes de aprobar.
- Los comandos locales requieren Node 22+, Google Chrome, Claude Code y macOS.
