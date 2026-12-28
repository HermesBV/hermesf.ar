/**
 * El scraper mensual de los informes de coyuntura del IIEP (src/lib/informes.ts). Lo corre hermesfar-informes.timer
 * una vez por mes; también se puede correr a mano:
 *
 *   node scripts/informes.ts            busca, baja, verifica y publica lo nuevo
 *   node scripts/informes.ts --ver      solo muestra qué publicaría, sin tocar nada
 *
 * Avisa a Hermes cuando publica algo y cuando falla (src/lib/alertas.ts). Si no hay nada nuevo, no hace nada.
 * Necesita pdftotext (paquete poppler-utils) para leer los PDF.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { avisar } from '../src/lib/alertas.ts';
import { db } from '../src/lib/db.ts';
import { ErrorEstructura, prepararNuevos, publicar, ultimoPublicado, type Dependencias } from '../src/lib/informes.ts';

const soloVer = process.argv.includes('--ver');
const AGENTE = 'hermesf.ar-informes/1.0 (+https://hermesf.ar)';
const MAX = 40 * 1024 * 1024;

const pedir = async (url: string): Promise<Response> => {
	const r = await fetch(url, { headers: { 'User-Agent': AGENTE }, signal: AbortSignal.timeout(60_000), redirect: 'follow' });
	if (!r.ok) throw new Error(`${url} respondió ${r.status}`);
	if (Number(r.headers.get('content-length') || 0) > MAX) throw new Error(`${url} pasa de 40 MB`);
	await new Promise((listo) => setTimeout(listo, 1000)); // de a un pedido por segundo
	return r;
};

const dependencias: Dependencias = {
	obtener: async (url) => (await pedir(url)).text(),
	bajar: async (url) => {
		const b = Buffer.from(await (await pedir(url)).arrayBuffer());
		if (b.length > MAX) throw new Error(`${url} pasa de 40 MB`);
		return b;
	},
	textoDelPdf: (pdf) => {
		const carpeta = mkdtempSync(join(tmpdir(), 'hermesfar-informe-'));
		try {
			writeFileSync(join(carpeta, 'informe.pdf'), pdf);
			return execFileSync('pdftotext', ['-q', '-l', '2', join(carpeta, 'informe.pdf'), '-'], { encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
		} catch (e) {
			throw new ErrorEstructura(`No se pudo leer el PDF (¿falta pdftotext?): ${e instanceof Error ? e.message : e}`);
		} finally {
			rmSync(carpeta, { recursive: true, force: true });
		}
	},
};

const anotarCorrida = (): void => {
	db().prepare("INSERT INTO vigilancia (clave, valor, cuando) VALUES ('informes-ultima-ok', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, cuando = excluded.cuando").run(new Date().toISOString());
};

try {
	const ultimo = ultimoPublicado();
	const preparados = await prepararNuevos(dependencias, ultimo);
	if (!preparados.length) {
		console.log(`Nada nuevo: el último es el N° ${ultimo}.`);
		if (!soloVer) anotarCorrida();
		process.exit(0);
	}
	for (const p of preparados) console.log(`N° ${p.numero} · ${p.fecha} · ${p.titulo}${p.esDeHermes ? '' : ' · (Hermes no figura como colaborador: no se publica)'}`);
	if (soloVer) process.exit(0);
	const { publicados, omitidos } = await publicar(preparados);
	anotarCorrida();
	if (publicados.length) {
		const lista = preparados.filter((p) => publicados.includes(p.numero)).map((p) => `N° ${p.numero}: ${p.titulo}`).join('\n');
		await avisar({ nivel: 'info', asunto: publicados.length === 1 ? `Se publicó el informe de coyuntura N° ${publicados[0]}` : `Se publicaron ${publicados.length} informes de coyuntura`, detalle: lista, clave: `informes-${publicados.join('-')}` });
	}
	if (omitidos.length) await avisar({ nivel: 'aviso', asunto: `El IIEP publicó ${omitidos.map((n) => `el N° ${n}`).join(', ')} sin Hermes entre los colaboradores`, detalle: 'No se publicó en el sitio. Si es un error, cargalo a mano desde Escritos.', clave: `informes-omitidos-${omitidos.join('-')}` });
	console.log(`Publicados: ${publicados.join(', ') || 'ninguno'}${omitidos.length ? ` · omitidos: ${omitidos.join(', ')}` : ''}.`);
} catch (e) {
	const motivo = e instanceof Error ? e.message : String(e);
	console.error(`El scraper de informes falló: ${motivo}`);
	await avisar({
		nivel: 'error',
		asunto: e instanceof ErrorEstructura ? 'El scraper de informes no entiende la página del IIEP' : 'El scraper de informes falló',
		detalle: `${motivo}\n\nNo se publicó nada. Revisá ${'https://economicas.uba.ar/iiep/informes-y-reportes/macro/'} y, si hace falta, cargá el informe a mano desde Escritos.`,
		clave: 'informes-fallo',
	});
	process.exit(1);
}
