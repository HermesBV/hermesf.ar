/** El registro de accesos y el límite de intentos, que se calcula sobre el mismo registro. */

import { db } from '../db.ts';
import type { Origen } from './tipos.ts';

export type Evento =
	| 'ingreso-llave' | 'ingreso-clave' | 'ingreso-codigo' | 'ingreso-recuperacion'
	| 'reautenticacion' | 'salida' | 'invitacion-creada' | 'invitacion-anulada' | 'invitacion-usada' | 'invitacion-invalida'
	| 'cuenta-creada' | 'cuenta-desactivada' | 'llave-agregada' | 'llave-borrada' | 'llave-renombrada' | 'respaldo-configurado'
	| 'codigos-generados' | 'sesiones-cerradas';

export type Registro = {
	evento: Evento;
	resultado: 'ok' | 'fallo' | 'frenado' | 'info';
	origen: Origen;
	usuarioId?: number | null;
	nombreIntentado?: string | null;
	detalle?: string | null;
};

export const registrar = (r: Registro): void => {
	db().prepare('INSERT INTO accesos (usuario_id, nombre_intentado, evento, resultado, ip, agente, detalle) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(r.usuarioId ?? null, r.nombreIntentado?.slice(0, 100).toLowerCase() ?? null, r.evento, r.resultado, r.origen.ip.slice(0, 64), r.origen.agente.slice(0, 300), r.detalle?.slice(0, 300) ?? null);
};

/**
 * El límite de intentos: 5 fallos en 15 minutos (por IP o por nombre de usuario) frenan 15 minutos; 15 fallos en una
 * hora frenan una hora. Devuelve cuántos segundos falta esperar, o 0.
 */
export const LIMITES = [
	{ ventana: 15 * 60, fallos: 5 },
	{ ventana: 60 * 60, fallos: 15 },
];

export const segundosFrenado = (origen: Origen, nombre?: string | null): number => {
	let espera = 0;
	for (const { ventana, fallos } of LIMITES) {
		const desde = new Date(Date.now() - ventana * 1000).toISOString();
		const consultas: Array<[string, string]> = [['ip', origen.ip]];
		if (nombre) consultas.push(['nombre_intentado', nombre.toLowerCase()]);
		for (const [columna, valor] of consultas) {
			const filas = db().prepare(`SELECT cuando FROM accesos WHERE ${columna} = ? AND resultado = 'fallo' AND cuando > ? ORDER BY cuando DESC LIMIT ?`)
				.all(valor, desde, fallos) as Array<{ cuando: string }>;
			if (filas.length >= fallos) {
				// Frena hasta que el fallo más viejo de los que cuentan salga de la ventana.
				const libre = new Date(filas[fallos - 1].cuando).getTime() + ventana * 1000;
				espera = Math.max(espera, Math.ceil((libre - Date.now()) / 1000));
			}
		}
	}
	return espera;
};

export const mensajeFrenado = (segundos: number): string =>
	`Hubo demasiados intentos fallidos. Probá de nuevo en ${Math.max(1, Math.ceil(segundos / 60))} minuto${segundos > 60 ? 's' : ''}.`;

export type FilaAcceso = { cuando: string; nombre: string | null; nombre_intentado: string | null; evento: Evento; resultado: string; ip: string | null; agente: string | null; detalle: string | null };

export const ultimosAccesos = (dias = 90, limite = 200): FilaAcceso[] =>
	db().prepare(`SELECT a.cuando, u.nombre, a.nombre_intentado, a.evento, a.resultado, a.ip, a.agente, a.detalle
		FROM accesos a LEFT JOIN usuarios u ON u.id = a.usuario_id
		WHERE a.cuando > ? ORDER BY a.cuando DESC LIMIT ?`).all(new Date(Date.now() - dias * 86400 * 1000).toISOString(), limite) as FilaAcceso[];
