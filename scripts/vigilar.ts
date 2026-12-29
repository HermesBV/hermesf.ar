/**
 * La vigilancia, cada 5 minutos (hermesfar-vigilar.timer). Avisa a Hermes (src/lib/alertas.ts) cuando:
 *
 * - el sitio no responde dos veces seguidas, y otra vez cuando vuelve;
 * - el último respaldo tiene más de 36 horas;
 * - queda poco disco (menos del 10 % o de 1 GB);
 * - hubo más de 30 ingresos fallidos en la última hora (alguien probando contraseñas);
 * - el scraper de informes no corrió bien en los últimos 40 días;
 * - una vez por día, si la base no pasa la verificación rápida (quick_check);
 * - el respaldo en la nube: si está configurado y no sube hace más de 3 días, un error por día mientras siga así; si no
 *   está configurado, un aviso por semana.
 *
 *   node scripts/vigilar.ts
 *
 * Variables: HERMESFAR_PUERTO (4321), HERMESFAR_RESPALDOS (/var/backups/hermesfar), HERMESFAR_NUBE_ESTADO
 * (/var/lib/hermesfar-nube/estado, lo escribe deploy/nube.sh), más las de la base y las alertas.
 */

import { existsSync, readdirSync, readFileSync, statfsSync } from 'node:fs';
import { avisar, enviarPendientes } from '../src/lib/alertas.ts';
import { carpetaDatos } from '../src/lib/config.ts';
import { db } from '../src/lib/db.ts';

const PUERTO = process.env.HERMESFAR_PUERTO || '4321';
const RESPALDOS = process.env.HERMESFAR_RESPALDOS || '/var/backups/hermesfar';
const NUBE = process.env.HERMESFAR_NUBE_ESTADO || '/var/lib/hermesfar-nube/estado';
const HORA = 3600_000;
const DIA = 24 * HORA;

/** ¿Pasó más de `plazo` desde la última vez que se anotó `clave`? (Para no repetir un aviso antes de tiempo.) */
const pasoDesde = (clave: string, plazo: number): boolean => {
	const fila = leer(clave);
	return !fila || Date.now() - new Date(fila.cuando).getTime() > plazo;
};

const leer = (clave: string): { valor: string; cuando: string } | null =>
	(db().prepare('SELECT valor, cuando FROM vigilancia WHERE clave = ?').get(clave) as { valor: string; cuando: string } | undefined) ?? null;
const anotar = (clave: string, valor: string): void => {
	db().prepare("INSERT INTO vigilancia (clave, valor, cuando) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, cuando = excluded.cuando").run(clave, valor);
};

const avisos: string[] = [];

// 0. Las alertas que dejó el sitio (que no sale a internet): se mandan desde acá.
const pendientes = await enviarPendientes();
if (pendientes) avisos.push(`${pendientes} del sitio`);

// 1. ¿Responde el sitio? Una falla suelta puede ser un reinicio: se avisa a la segunda seguida.
let responde = false;
try {
	const r = await fetch(process.env.HERMESFAR_SALUD_URL || `http://127.0.0.1:${PUERTO}/salud`, { signal: AbortSignal.timeout(10_000) });
	responde = r.ok && (await r.json()).ok === true;
} catch { responde = false; }
const fallasSeguidas = responde ? 0 : Number(leer('salud-fallas')?.valor || 0) + 1;
anotar('salud-fallas', String(fallasSeguidas));
const estabaCaido = leer('sitio-caido')?.valor === 'si';
if (fallasSeguidas >= 2 && !estabaCaido) {
	anotar('sitio-caido', 'si');
	await avisar({ nivel: 'error', asunto: 'El sitio no responde', detalle: `/salud falló ${fallasSeguidas} veces seguidas. Mirá: journalctl -u hermesfar -n 50`, clave: 'sitio-caido' });
	avisos.push('sitio caído');
} else if (responde && estabaCaido) {
	anotar('sitio-caido', 'no');
	await avisar({ nivel: 'aviso', asunto: 'El sitio volvió a responder', clave: 'sitio-volvio' });
	avisos.push('sitio de vuelta');
}

// 2. ¿El último respaldo es de hoy o de ayer?
if (existsSync(RESPALDOS)) {
	const respaldos = readdirSync(RESPALDOS).filter((n) => /^hermesfar-\d{8}T\d{6}Z$/.test(n)).sort();
	const ultimo = respaldos.at(-1);
	const m = ultimo?.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
	const edad = m ? Date.now() - Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : Infinity;
	if (edad > 36 * HORA) {
		await avisar({ nivel: 'error', asunto: 'No hay un respaldo reciente', detalle: ultimo ? `El último es ${ultimo}. Mirá: journalctl -u hermesfar-respaldo -n 30` : `No hay ningún respaldo en ${RESPALDOS}.`, clave: 'respaldo-viejo' });
		avisos.push('respaldo viejo');
	}
}

// 3. ¿Queda disco?
try {
	const d = statfsSync(carpetaDatos);
	const libre = d.bavail * d.bsize;
	const total = d.blocks * d.bsize;
	if (libre < 1024 ** 3 || libre / total < 0.1) {
		await avisar({ nivel: 'aviso', asunto: 'Queda poco disco', detalle: `Libre: ${(libre / 1024 ** 3).toFixed(1)} GB de ${(total / 1024 ** 3).toFixed(1)} GB.`, clave: 'disco' });
		avisos.push('disco');
	}
} catch { /* sin la carpeta de datos no hay nada que medir */ }

// 4. ¿Alguien está probando contraseñas?
const fallos = (db().prepare("SELECT COUNT(*) AS n FROM accesos WHERE resultado IN ('fallo', 'frenado') AND cuando > ?").get(new Date(Date.now() - HORA).toISOString()) as { n: number }).n;
if (fallos > 30) {
	await avisar({ nivel: 'aviso', asunto: `${fallos} ingresos fallidos en la última hora`, detalle: 'Alguien puede estar probando contraseñas. El límite de intentos lo frena; mirá el registro en Seguridad.', clave: 'muchos-fallos' });
	avisos.push('muchos fallos');
}

// 5. ¿El scraper de informes corrió bien en los últimos 40 días? (Se avisa a lo sumo una vez por semana.)
const scraper = leer('informes-ultima-ok');
const avisadoScraper = leer('scraper-quieto-avisado');
if (scraper && Date.now() - new Date(scraper.cuando).getTime() > 40 * 24 * HORA
	&& (!avisadoScraper || Date.now() - new Date(avisadoScraper.cuando).getTime() > 7 * 24 * HORA)) {
	anotar('scraper-quieto-avisado', 'si');
	await avisar({ nivel: 'aviso', asunto: 'El scraper de informes no corre bien hace más de 40 días', detalle: 'Mirá: journalctl -u hermesfar-informes -n 50', clave: 'scraper-quieto' });
	avisos.push('scraper quieto');
}

// 6. Una vez por día, la verificación rápida de la base.
const verificada = leer('base-verificada');
if (!verificada || Date.now() - new Date(verificada.cuando).getTime() > 24 * HORA) {
	const r = db().pragma('quick_check', { simple: true });
	anotar('base-verificada', String(r));
	if (r !== 'ok') { await avisar({ nivel: 'error', asunto: 'La base no pasa la verificación', detalle: String(r), clave: 'base-rota' }); avisos.push('base'); }
}

// 7. El respaldo en la nube. deploy/nube.sh deja su estado en un archivo; sin el archivo, nunca corrió configurado.
//    Además de hermesf.ar, los de HERMESFAR_NUBE_OTROS («ERP-H=/var/lib/erph-nube/estado», separados por coma).
const nubes: Array<{ nombre: string; ruta: string; unidad: string; clave: string }> = [
	{ nombre: '', ruta: NUBE, unidad: 'hermesfar-nube', clave: 'nube' },
	...(process.env.HERMESFAR_NUBE_OTROS || '').split(',').map((x) => x.trim()).filter((x) => x.includes('=')).map((x) => {
		const [nombre, ruta] = x.split('=').map((y) => y.trim());
		const slug = nombre.toLowerCase().replace(/[^a-z0-9]+/g, '');
		return { nombre, ruta, unidad: `${slug}-nube`, clave: `nube-${slug}` };
	}),
];
for (const n of nubes) {
	const de = n.nombre ? ` de ${n.nombre}` : '';
	let nube: { estado?: string; cuando?: string } = {};
	try { nube = JSON.parse(readFileSync(n.ruta, 'utf8')); } catch { /* sin archivo: como sin configurar */ }
	if (nube.estado === 'ok') {
		const ultima = new Date(nube.cuando || 0);
		if (!(Date.now() - ultima.getTime() <= 3 * DIA) && pasoDesde(`${n.clave}-vieja-avisado`, DIA)) {
			anotar(`${n.clave}-vieja-avisado`, 'si');
			const cuando = Number.isNaN(ultima.getTime()) ? 'no se sabe cuándo' : ultima.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
			await avisar({ nivel: 'error', asunto: `El respaldo en la nube${de} no sube hace más de 3 días`, detalle: `La última subida: ${cuando}. Mirá: journalctl -u ${n.unidad} -n 30 (docs/respaldo-nube.md).`, clave: `${n.clave}-vieja` });
			avisos.push(`nube${de} sin subir`);
		}
	} else if (pasoDesde(`${n.clave}-sin-configurar-avisado`, 7 * DIA)) {
		anotar(`${n.clave}-sin-configurar-avisado`, 'si');
		await avisar({ nivel: 'aviso', asunto: `El respaldo en la nube${de} no está configurado`, detalle: 'Los respaldos quedan solo en el VPS (y en tu PC, si los bajás). Para configurarlo: docs/respaldo-nube.md. Este aviso se repite una vez por semana.', clave: `${n.clave}-sin-configurar` });
		avisos.push(`nube${de} sin configurar`);
	}
}

console.log(`Vigilancia: el sitio ${responde ? 'responde' : 'NO responde'}${avisos.length ? ` · avisos: ${avisos.join(', ')}` : ' · todo en orden'}.`);
