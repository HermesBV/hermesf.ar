/**
 * El respaldo de hermesf.ar: la base (copia en caliente con la API de respaldo de SQLite, verificada con
 * integrity_check) y los archivos de media/, en una carpeta con fecha.
 *
 *   node scripts/respaldo.ts <carpeta de respaldos>
 *
 * - Los archivos de media/ se llaman por su sha256: si ya están en el respaldo anterior, se enlazan (hard link) en vez de
 *   copiarse, así cada respaldo ocupa poco y se restaura solo.
 * - Conserva los últimos 14 respaldos diarios y, además, el último de cada una de las 8 semanas anteriores.
 * - Sale con 1 (y no borra nada viejo) si la copia no pasa la verificación.
 *
 * Restaurar: detener el servicio, copiar hermesfar.db y media/ de la carpeta elegida a HERMESFAR_DATOS, arrancarlo.
 */

import Database from 'better-sqlite3';
import { avisar } from '../src/lib/alertas.ts';
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIARIOS = 14;
const SEMANALES = 8;

// Cualquier error del respaldo avisa a Hermes (además, systemd lo avisa por OnFailure).
const alFallar = async (e: unknown): Promise<never> => {
	console.error(e);
	await avisar({ nivel: 'error', asunto: 'El respaldo diario falló', detalle: e instanceof Error ? e.message : String(e), clave: 'respaldo-fallo' });
	process.exit(1);
};
process.on('uncaughtException', alFallar);
process.on('unhandledRejection', alFallar);

const destino = process.argv[2];
if (!destino) { console.error('Uso: node scripts/respaldo.ts <carpeta de respaldos>'); process.exit(2); }
const datos = resolve(process.env.HERMESFAR_DATOS || 'datos');
const raiz = resolve(destino);
mkdirSync(raiz, { recursive: true, mode: 0o700 });

const marca = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const anteriores = readdirSync(raiz).filter((n) => /^hermesfar-\d{8}T\d{6}Z$/.test(n)).sort();
const carpeta = join(raiz, `hermesfar-${marca}`);
mkdirSync(join(carpeta, 'media'), { recursive: true, mode: 0o700 });

// 1. La base, en caliente y verificada.
const origen = new Database(join(datos, 'hermesfar.db'), { readonly: true, fileMustExist: true });
await origen.backup(join(carpeta, 'hermesfar.db'));
origen.close();
const copia = new Database(join(carpeta, 'hermesfar.db'), { readonly: true });
const integridad = copia.pragma('integrity_check', { simple: true });
const libros = (copia.prepare('SELECT COUNT(*) AS n FROM libros').get() as { n: number }).n;
copia.close();
if (integridad !== 'ok') {
	const texto = `La copia de la base no pasó la verificación (${integridad}). No se borró ningún respaldo viejo.`;
	console.error(texto);
	await avisar({ nivel: 'error', asunto: 'El respaldo diario falló', detalle: texto, clave: 'respaldo-fallo' });
	process.exit(1);
}
chmodSync(join(carpeta, 'hermesfar.db'), 0o600);

// 2. media/: enlazar lo que ya estaba en el respaldo anterior, copiar lo nuevo.
const previo = anteriores.length ? join(raiz, anteriores[anteriores.length - 1], 'media') : null;
let enlazados = 0;
let copiados = 0;
const carpetaMedia = join(datos, 'media');
for (const nombre of existsSync(carpetaMedia) ? readdirSync(carpetaMedia) : []) {
	const a = join(carpetaMedia, nombre);
	if (!statSync(a).isFile()) continue;
	const viejo = previo ? join(previo, nombre) : null;
	if (viejo && existsSync(viejo) && statSync(viejo).size === statSync(a).size) {
		try { linkSync(viejo, join(carpeta, 'media', nombre)); enlazados++; continue; } catch { /* otro sistema de archivos: se copia */ }
	}
	copyFileSync(a, join(carpeta, 'media', nombre));
	copiados++;
}

// 3. Rotación: los últimos 14 y el último de cada una de las 8 semanas anteriores.
const todos = [...anteriores, `hermesfar-${marca}`];
const conservar = new Set(todos.slice(-DIARIOS));
const semanaDe = (n: string): string => {
	const m = n.match(/(\d{4})(\d{2})(\d{2})T/)!;
	const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
	const lunes = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
	return lunes.toISOString().slice(0, 10);
};
const ultimoPorSemana = new Map<string, string>();
for (const n of todos) ultimoPorSemana.set(semanaDe(n), n);
for (const n of [...ultimoPorSemana.values()].slice(-SEMANALES)) conservar.add(n);
let borrados = 0;
for (const n of todos) if (!conservar.has(n)) { rmSync(join(raiz, n), { recursive: true, force: true }); borrados++; }

console.log(`Respaldo ${carpeta}: base verificada (${libros} libros), media ${copiados} copiados y ${enlazados} enlazados; ${borrados} respaldos viejos borrados.`);
