/**
 * La base SQLite: una sola conexión por proceso, en modo WAL, con las migraciones aplicadas al abrir.
 *
 * Toda escritura que cambia lo que se ve en el sitio pasa por `escribirContenido`, que suma uno a la versión del
 * contenido en la misma transacción y vacía la caché de páginas (src/lib/cache.ts).
 */

import Database from 'better-sqlite3';
import { join } from 'node:path';
import { carpetaDatos, prepararCarpetas } from './config.ts';
import { migraciones } from './esquema.ts';

export type Base = Database.Database;

let base: Base | null = null;
const alCambiarContenido: Array<(version: number) => void> = [];

/** Abre (y migra) una base. Sin ruta, la del sitio; `:memory:` para las pruebas. */
export const abrirBase = (ruta?: string): Base => {
	let destino = ruta;
	if (!destino) {
		prepararCarpetas();
		destino = join(carpetaDatos, 'hermesfar.db');
	}
	const nueva = new Database(destino);
	nueva.pragma('journal_mode = WAL');
	nueva.pragma('foreign_keys = ON');
	nueva.pragma('busy_timeout = 5000');
	nueva.pragma('synchronous = NORMAL');
	migrar(nueva);
	return nueva;
};

/** Aplica las migraciones que falten, cada una en su transacción. */
export const migrar = (b: Base): number => {
	const aplicadas = Number(b.pragma('user_version', { simple: true }));
	for (let i = aplicadas; i < migraciones.length; i++) {
		b.transaction(() => {
			b.exec(migraciones[i]);
			b.pragma(`user_version = ${i + 1}`);
		})();
	}
	return migraciones.length - aplicadas;
};

/** La base del sitio. */
export const db = (): Base => {
	if (!base) base = abrirBase();
	return base;
};

/** Para las pruebas: usa esta base en lugar de la del sitio. */
export const usarBase = (b: Base): void => {
	base = b;
};

/** El instante actual, en ISO con milisegundos y Z (como los DEFAULT de la base). */
export const ahora = (): string => new Date().toISOString();

/** Suma segundos a ahora, en ISO. */
export const enSegundos = (segundos: number): string => new Date(Date.now() + segundos * 1000).toISOString();

export const versionContenido = (): number =>
	Number((db().prepare("SELECT valor FROM meta WHERE clave = 'version_contenido'").get() as { valor: string }).valor);

/** Corre `cambio` en una transacción que además sube la versión del contenido, y avisa a la caché. */
export const escribirContenido = <T>(cambio: (b: Base) => T): T => {
	const b = db();
	let version = 0;
	const resultado = b.transaction(() => {
		const r = cambio(b);
		b.prepare("UPDATE meta SET valor = CAST(valor AS INTEGER) + 1 WHERE clave = 'version_contenido'").run();
		version = versionContenido();
		return r;
	})();
	for (const aviso of alCambiarContenido) aviso(version);
	return resultado;
};

export const avisarAlCambiar = (aviso: (version: number) => void): void => {
	alCambiarContenido.push(aviso);
};
