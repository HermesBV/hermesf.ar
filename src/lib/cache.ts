/**
 * La caché de las páginas públicas armadas. Es un solo proceso, así que alcanza con un Map en memoria: se vacía entera
 * cada vez que cambia el contenido (db.ts → escribirContenido), y cuando se llena se descarta lo menos usado.
 */

import { avisarAlCambiar, versionContenido } from './db.ts';

type Entrada = { cuerpo: string; tipo: string; etag: string };

const paginas = new Map<string, Entrada>();
const MAX_ENTRADAS = 400;
/** Los parámetros que cambian lo que muestra cada página; los demás no cuentan para la caché. */
const PARAMETROS: Record<string, string[]> = { '/vbiblioteca': ['q', 'pais', 'decada', 'estado', 'orden', 'modo', 'color'] };

avisarAlCambiar(() => paginas.clear());

export const etagDe = (version: number, ruta: string): string => {
	let h = 0;
	for (let i = 0; i < ruta.length; i++) h = (Math.imul(h, 31) + ruta.charCodeAt(i)) | 0;
	return `W/"v${version}-${(h >>> 0).toString(36)}"`;
};

/** La ruta más solo los parámetros conocidos, ordenados: `?x=1` inventado no crea entradas nuevas. */
export const claveDeCache = (url: URL): string => {
	const validos = PARAMETROS[url.pathname] || [];
	const partes = validos.filter((p) => url.searchParams.get(p)).map((p) => `${p}=${url.searchParams.get(p)!.slice(0, 100)}`);
	return partes.length ? `${url.pathname}?${partes.join('&')}` : url.pathname;
};

export const leerCache = (clave: string): Entrada | undefined => {
	const e = paginas.get(clave);
	if (e) { paginas.delete(clave); paginas.set(clave, e); } // la más usada pasa al final
	return e;
};

export const guardarCache = (clave: string, cuerpo: string, tipo: string): Entrada => {
	if (paginas.size >= MAX_ENTRADAS) paginas.delete(paginas.keys().next().value!);
	const entrada = { cuerpo, tipo, etag: etagDe(versionContenido(), clave) };
	paginas.set(clave, entrada);
	return entrada;
};

export const vaciarCache = (): void => paginas.clear();
