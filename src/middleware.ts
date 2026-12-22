import { defineMiddleware } from 'astro:middleware';
import { env, getDb } from './lib/db';
import { HEADERS, reject } from './lib/guard';

export const onRequest = defineMiddleware(async (context, next) => {
  const denied = await reject({
    request: context.request,
    url: context.url,
    routePattern: context.routePattern,
    cookie: (name) => context.cookies.get(name)?.value,
    db: getDb(),
    allowlist: env().ADMIN_EMAILS,
  });
  const response = denied ?? (await next());
  const headers = new Headers(response.headers);
  // En `astro dev` Vite inyecta estilos inline: la CSP solo se aplica en el build.
  for (const [key, value] of Object.entries(HEADERS)) {
    if (!(import.meta.env.DEV && key === 'Content-Security-Policy')) headers.set(key, value);
  }
  return new Response(response.body, { status: response.status, headers });
});
