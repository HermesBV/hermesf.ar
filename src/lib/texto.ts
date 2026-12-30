/** Utilidades de texto: sin tildes, slugs y fechas en castellano. */

export const sinTildes = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '');

export const normalizar = (texto: string): string => sinTildes(texto).toLowerCase();

/** «Crisis y violencia. Hacia una…» → «crisis-y-violencia-hacia-una…», hasta 70 caracteres sin cortar palabras. */
export const slugDe = (texto: string): string => {
	const base = normalizar(texto).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	if (base.length <= 70) return base;
	const corte = base.slice(0, 70);
	return corte.slice(0, corte.lastIndexOf('-')) || corte;
};

/** «Hermes Fernández» → «HF»; «Lucía» → «LU». */
export const iniciales = (nombre: string): string => {
	const partes = nombre.trim().split(/\s+/).filter(Boolean);
	return (partes.length > 1 ? partes[0][0] + partes[partes.length - 1][0] : (partes[0] || '?').slice(0, 2)).toUpperCase();
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «2026-04» → «Abril 2026»; «2025» → «2025». */
export const fechaObra = (fecha: string): string => {
	const [anio, mes] = fecha.split('-');
	if (!mes) return anio;
	const nombre = MESES[Number(mes) - 1];
	return `${nombre[0].toUpperCase()}${nombre.slice(1)} ${anio}`;
};

/** Un instante ISO → «22 dic 2026, 12:31» en la hora de Buenos Aires. */
export const fechaHora = (iso: string): string => {
	const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000);
	const hh = String(d.getUTCHours()).padStart(2, '0');
	const mm = String(d.getUTCMinutes()).padStart(2, '0');
	return `${d.getUTCDate()} ${MESES_CORTOS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm}`;
};

/**
 * Un instante ISO → «22 dic 2026», en la hora de Buenos Aires. Una fecha sola («2026-12-20», la de un préstamo) ya es
 * de Buenos Aires: se muestra tal cual, sin correrla de huso (antes salía un día antes).
 */
export const fechaCorta = (iso: string): string => {
	const dia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (dia) return `${Number(dia[3])} ${MESES_CORTOS[Number(dia[2]) - 1]} ${dia[1]}`;
	return fechaHora(iso).split(',')[0];
};
