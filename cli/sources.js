const API = "https://www.getonbrd.com/api/v0/search/jobs";

export const stripHtml = (html = "") =>
  html
    .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n\s*\n+/g, "\n")
    .trim();

export const findEmail = (text) => text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? null;

/** Devuelve el motivo de descarte, o null si la oferta sirve. */
export function rejectReason(job, config, now = Date.now()) {
  const countries = job.countries ?? [];
  const local = countries.includes(config.pais);
  const open = local || countries.includes("Remote");
  const okPlace =
    job.remote_modality === "fully_remote" ||
    (job.remote_modality === "remote_local" && open) ||
    (job.remote_modality === "hybrid" && local);
  if (!okPlace) return "ubicación";
  if (!config.incluirIngles && job.lang === "en") return "inglés";
  const seniority = job.seniority?.data?.attributes?.name;
  if (seniority && !config.seniority.includes(seniority)) return "seniority";
  if (now / 1000 - job.published_at > config.diasMaximos * 86400) return "antigua";
  return null;
}

function toOffer({ id, attributes: a, links }) {
  const description = stripHtml(
    [a.description, a.functions, a.desirable, a.benefits].filter(Boolean).join("\n"),
  );
  return {
    id,
    titulo: a.title,
    empresa: a.company?.data?.attributes?.name ?? "",
    modalidad: a.remote_modality,
    paises: a.countries,
    salario: a.min_salary ? `USD ${a.min_salary}-${a.max_salary ?? "?"}` : null,
    url: links.public_url,
    email: findEmail(description),
    descripcion: description,
  };
}

export async function search(config) {
  const found = new Map();
  for (const query of config.busquedas) {
    for (let page = 1; page <= config.paginas; page++) {
      const params = new URLSearchParams({
        query,
        page,
        per_page: 100,
        expand: '["company","seniority"]',
      });
      const res = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`GetOnBoard respondió ${res.status} para "${query}"`);
      const { data, meta } = await res.json();
      for (const job of data) {
        if (!rejectReason(job.attributes, config)) found.set(job.id, toOffer(job));
      }
      if (page >= meta.total_pages) break;
    }
  }
  return [...found.values()];
}
