# job-hunter

Busca ofertas, las puntúa contra tu perfil y deja CV y mensaje listos. Nada se envía sin tu aprobación.

## Uso

```sh
npm install
npm run buscar      # trae ofertas de GetOnBoard y filtra ubicación, idioma, seniority y antigüedad
npm run puntuar     # Claude puntúa de 0 a 100 cada oferta nueva
npm run preparar    # redacta mensaje y genera CV en PDF para las mejores
npm run revisar     # aprobás, editás o descartás una por una
npm run estado      # qué mandaste y cuándo
```

Ofertas de LinkedIn u otros sitios: pegá el texto en un archivo y cargalo.

```sh
npm run agregar -- oferta.txt "Senior Frontend" "Empresa" https://...
npm run puntuar && npm run preparar
```

## Cómo se envía

- **La oferta publica un mail:** al aprobar, se manda con el CV adjunto. Requiere `.env` (ver `.env.example`).
- **Sin mail (todas las de GetOnBoard vistas hasta ahora):** abre la oferta, copia el mensaje y muestra el PDF. Te postulás en la web y confirmás.

## Ajustes

- `profile.json`: tus datos (no se sube a git). La IA solo puede usar lo que está ahí.
- `config.json`: búsquedas, puntaje mínimo, tamaño de tanda y modelos.

## Límites

- Única fuente automática: GetOnBoard. LinkedIn no se automatiza (sus términos lo prohíben).
- El resumen del CV y el mensaje los escribe un modelo: leelos antes de aprobar.
- `puntuar` y `preparar` consumen cuota de tu plan de Claude.
- Requiere Node 22+, Google Chrome, Claude Code y macOS.
