# Repository Guidelines

## Project Overview

The personal website of Hermes Fernández, version 2: an Astro site in server mode (Node adapter) backed by SQLite, with
a private panel. The previous Quarto site still lives on GitHub Pages and in `main`; its content was migrated to the
production database once, on 30/12/2026 (the migration is in git history). Books are added and edited only from the
panel: there is no spreadsheet importer.

All content (pages, CV, writings, library) lives in the database, not in the repo: edits from the panel show up on the
next request because every write bumps `meta.version_contenido` and clears the in-memory page cache.

**Read `docs/directrices-hermes.md` before changing any text, content rule or behavior.** It records what Hermes asked
for (the exact homepage description, "Email" instead of "Correo", that the latest writing is always his own and never a
collaboration, how collaborations are marked, less explanatory text, the monthly IIEP scraper that never publishes
half-done, the alerts). Update it first when Hermes asks for something new.

## Important Files

- `src/lib/esquema.ts`: database migrations. Never edit a published migration; append a new one.
- `src/lib/acceso/`: authentication. `flujos.ts` holds the end-to-end flows; pages and API routes only parse input and
  call them.
- `src/middleware.ts`: legacy redirects, session, origin check for writes, panel guard, page cache, security headers.
- `src/styles/identidad.css`: the only place that defines colors, fonts and type sizes.
- `tests/`: Vitest suites; `tests/llavero.ts` is a software WebAuthn authenticator for tests.
- `src/lib/informes.ts`, `scripts/informes.ts`: the monthly scraper of the IIEP macro reports (tested against saved
  pages in `tests/fixtures/iiep/`).
- `src/lib/alertas.ts`, `scripts/alertar.ts`, `scripts/vigilar.ts`: alerts to Hermes (email, Telegram, Signal) and the
  5-minute watchdog; see `docs/alertas.md`.
- `docs/despliegue/receta.md`: the deploy recipe (Vultr VPS `h-vps`, admin user `fisterra` with sudo,
  `deploy/publicar.sh` from his PC). Publishing is always manual; it also syncs the systemd units
  (`deploy/unidades.sh`). The off-site backup to Drive: `deploy/nube.sh`, `docs/respaldo-nube.md`.
- `src/lib/enlaces.ts`: links to the vBiblioteca go through `enlaceVbiblio()`, because it can live on its own subdomain
  (`HERMESFAR_VBIBLIO_HOST`, viblio.hermesf.ar). Never hard-code `/vbiblioteca`.

## Local Commands

- `npm install`, then `npm run admin:invitar`. The local base starts empty; for real content, copy a production
  backup into `datos/` (`deploy/bajar-respaldos.sh`).
- `npm run dev` (http://localhost:4321) or `npm run build && npm start`.
- `npm run test:todo` builds and runs every suite.

## Editing Notes

- The site content is Spanish (voseo). Preserve names, accents and wording.
- The CSP forbids inline scripts and inline `style` attributes: use classes (see `src/lib/lomos.ts` and
  `src/styles/lomos.css`) and `<script>` blocks that Astro bundles.
- Every panel form carries the session's `_token`; the private API expects it in `X-Token`. Permissions are checked on
  the server with `puede()` in `src/lib/acceso/web.ts`.
- Never commit `datos/`, keys or the database. The repository is public.
- Pin new dependencies to an exact version published at least two weeks earlier.

## Cleaning Up

Hermes asked (30/12/2026) that agents clean up after themselves. **Every so often, and always when closing an
iteration, walk the whole repository and delete what no longer serves**, in its own commit. Git history keeps it: never
rewrite history to clean up.

What counts as leftovers:
- one-off scripts that already ran (a data fix, a one-time migration once production is migrated);
- generated output nothing reads (screenshots, reports, build artifacts, exports);
- prototypes and mockups once the real thing exists, and plans whose decisions are already made and recorded in
  `docs/directrices-hermes.md`;
- code, tests, permissions, routes and docs of a feature that was removed;
- duplicated files, temporary files, commented-out code and docs that describe something that no longer exists.

Before deleting, check what uses it (`git grep`). If something is still needed for a pending step (as `legado/` was
until production was migrated), leave it and write the removal as a step in `docs/despliegue/receta.md`.
