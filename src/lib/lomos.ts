/**
 * Cómo se ve el lomo de cada libro: color, ancho y alto. Todo sale en clases (no en `style`), porque la CSP no admite
 * estilos en línea. Las clases las define src/styles/lomos.css.
 */

import { decadaDe, PAISES_COLOR, type Libro } from './contenido.ts';

export type ModoColor = 'decada' | 'pais' | 'tela';

const hash32 = (texto: string): number => {
	let h = 2166136261;
	for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
	return h >>> 0;
};

export const claseColor = (l: Libro, modo: ModoColor): string => {
	if (modo === 'pais') {
		const i = (PAISES_COLOR as readonly string[]).indexOf(l.pais);
		return `c-p${i >= 0 ? i + 1 : 6}`;
	}
	if (modo === 'tela') return `c-t${(hash32(l.titulo + l.autor) % 10) + 1}`;
	return `c-d${decadaDe(l.anio)}`;
};

/** Ancho (8 medidas, según el largo del título) y alto (6 medidas), estables para cada libro. */
export const claseForma = (l: Libro): string => {
	const h = hash32(l.titulo + l.autor);
	const ancho = Math.min(7, Math.floor((l.titulo.length * 0.32 + (h % 7)) / 4));
	const alto = (h >>> 4) % 6;
	return `w${ancho} h${alto}`;
};

export const modoColor = (valor: string | null): ModoColor => (valor === 'pais' || valor === 'tela' ? valor : 'decada');
