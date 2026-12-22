import type { APIRoute } from 'astro';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../lib/db.ts';

// El commit de la versión que corre: lo escribe deploy/instalar-version.sh en la carpeta de la versión.
const archivo = join(process.cwd(), 'COMMIT');
const COMMIT = existsSync(archivo) ? readFileSync(archivo, 'utf8').trim().slice(0, 40) : 'local';

/** Para la prueba de humo del despliegue: qué versión corre y si la base responde. Sin datos privados. */
export const GET: APIRoute = () => {
	let base = false;
	try { base = (db().prepare('SELECT 1 AS uno').get() as { uno: number }).uno === 1; } catch { base = false; }
	return new Response(JSON.stringify({ ok: base, commit: COMMIT }), {
		status: base ? 200 : 503,
		headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
	});
};
