/**
 * La caché de las páginas públicas armadas. Es un solo proceso, así que alcanza con un Map en memoria: se vacía entera
 * cada vez que cambia el contenido (db.ts → escribirContenido).
 */

import { avisarAlCambiar, versionContenido } from './db.ts';

type Entrada = { cuerpo: string; tipo: string; etag: string };

const paginas = new Map<string, Entrada>();
const MAX_ENTRADAS = 500;

avisarAlCambiar(() => paginas.clear());

export const etagDe = (version: number, ruta: string): string => {
	let h = 0;
	for (let i = 0; i < ruta.length; i++) h = (Math.imul(h, 31) + ruta.charCodeAt(i)) | 0;
	return `W/"v${version}-${(h >>> 0).toString(36)}"`;
};

export const leerCache = (clave: string): Entrada | undefined => paginas.get(clave);

export const guardarCache = (clave: string, cuerpo: string, tipo: string): Entrada => {
	if (paginas.size >= MAX_ENTRADAS) paginas.clear();
	const entrada = { cuerpo, tipo, etag: etagDe(versionContenido(), clave) };
	paginas.set(clave, entrada);
	return entrada;
};

export const vaciarCache = (): void => paginas.clear();
