/** El registro de accesos y el límite de intentos, que se calcula sobre el mismo registro. */

import { claveIp } from '../ritmo.ts';
import { db } from '../db.ts';
import type { Origen } from './tipos.ts';

export type Evento =
	| 'ingreso-llave' | 'ingreso-clave' | 'ingreso-codigo' | 'ingreso-recuperacion'
	| 'reautenticacion' | 'salida' | 'invitacion-creada' | 'invitacion-anulada' | 'invitacion-usada' | 'invitacion-invalida'
	| 'cuenta-creada' | 'cuenta-desactivada' | 'llave-agregada' | 'llave-borrada' | 'llave-renombrada' | 'respaldo-configurado'
	| 'codigos-generados' | 'sesiones-cerradas' | 'permisos-cambiados' | 'telegram-vinculado';

export type Registro = {
	evento: Evento;
	resultado: 'ok' | 'fallo' | 'frenado' | 'info';
	origen: Origen;
	usuarioId?: number | null;
	nombreIntentado?: string | null;
	detalle?: string | null;
};

export const registrar = (r: Registro): void => {
	db().prepare('INSERT INTO accesos (usuario_id, nombre_intentado, evento, resultado, ip, agente, detalle, red) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
		.run(r.usuarioId ?? null, r.nombreIntentado?.slice(0, 100).toLowerCase() ?? null, r.evento, r.resultado, r.origen.ip.slice(0, 64), r.origen.agente.slice(0, 300), r.detalle?.slice(0, 300) ?? null, claveIp(r.origen.ip));
};

/**
 * El límite de intentos, por red (la IP, o su /64 en IPv6): 5 fallos en 15 minutos frenan 15 minutos; 15 en una hora,
 * una hora. Y por red y usuario, el doble (10 y 30). No hay un freno por usuario solo: desde otras redes nadie puede
 * dejar a una persona sin entrar desde la suya. Adivinar desde muchas redes no sirve: además de la contraseña hace falta
 * el código, y el mensaje de error no dice cuál de las dos estaba mal. Devuelve cuántos segundos falta esperar, o 0.
 */
export const LIMITES = [
	{ ventana: 15 * 60, fallos: 5 },
	{ ventana: 60 * 60, fallos: 15 },
];
const FACTOR_USUARIO = 2;

export const segundosFrenado = (origen: Origen, nombre?: string | null): number => {
	let espera = 0;
	for (const { ventana, fallos: base } of LIMITES) {
		const desde = new Date(Date.now() - ventana * 1000).toISOString();
		const red = claveIp(origen.ip);
		const consultas: Array<[string, unknown[], number]> = [['COALESCE(red, ip) = ?', [red], base]];
		if (nombre) consultas.push(['COALESCE(red, ip) = ? AND nombre_intentado = ?', [red, nombre.toLowerCase()], base * FACTOR_USUARIO]);
		for (const [donde, valores, fallos] of consultas) {
			const filas = db().prepare(`SELECT cuando FROM accesos WHERE ${donde} AND resultado = 'fallo' AND cuando > ? ORDER BY cuando DESC LIMIT ?`)
				.all(...valores, desde, fallos) as Array<{ cuando: string }>;
			if (filas.length >= fallos) {
				// Frena hasta que el fallo más viejo de los que cuentan salga de la ventana.
				const libre = new Date(filas[fallos - 1].cuando).getTime() + ventana * 1000;
				espera = Math.max(espera, Math.ceil((libre - Date.now()) / 1000));
			}
		}
	}
	return espera;
};

/**
 * Los intentos con contraseña en curso (en memoria, antes de esperar a argon2): sin esto, una ráfaga de pedidos
 * simultáneos pasaría entera el control del límite antes de que se anote el primer fallo.
 */
const enCurso = new Map<string, number>();
const MAX_EN_CURSO = 2;

/** Ocupa un lugar para un intento de esa IP y ese usuario; devuelve cómo liberarlo, o null si ya hay demasiados. */
export const ocuparIntento = (origen: Origen, nombre: string): (() => void) | null => {
	const claves = [`ip:${claveIp(origen.ip)}`, `u:${nombre.toLowerCase()}`];
	if (claves.some((k) => (enCurso.get(k) || 0) >= MAX_EN_CURSO)) return null;
	for (const k of claves) enCurso.set(k, (enCurso.get(k) || 0) + 1);
	return () => {
		for (const k of claves) {
			const n = (enCurso.get(k) || 1) - 1;
			if (n) enCurso.set(k, n); else enCurso.delete(k);
		}
	};
};

/** Borra el registro de más de un año y los desafíos vencidos. Corre a lo sumo una vez por día. */
let ultimaPoda = 0;
export const podarRegistroSiToca = (): void => {
	if (Date.now() - ultimaPoda < 86400 * 1000) return;
	ultimaPoda = Date.now();
	db().prepare('DELETE FROM accesos WHERE cuando < ?').run(new Date(Date.now() - 365 * 86400 * 1000).toISOString());
	db().prepare('DELETE FROM desafios WHERE vence_en < ?').run(new Date().toISOString());
};

export const mensajeFrenado = (segundos: number): string =>
	`Hubo demasiados intentos fallidos. Probá de nuevo en ${Math.max(1, Math.ceil(segundos / 60))} minuto${segundos > 60 ? 's' : ''}.`;

export type FilaAcceso = { cuando: string; nombre: string | null; nombre_intentado: string | null; evento: Evento; resultado: string; ip: string | null; agente: string | null; detalle: string | null };

export const ultimosAccesos = (dias = 90, limite = 200): FilaAcceso[] =>
	db().prepare(`SELECT a.cuando, u.nombre, a.nombre_intentado, a.evento, a.resultado, a.ip, a.agente, a.detalle
		FROM accesos a LEFT JOIN usuarios u ON u.id = a.usuario_id
		WHERE a.cuando > ? ORDER BY a.cuando DESC LIMIT ?`).all(new Date(Date.now() - dias * 86400 * 1000).toISOString(), limite) as FilaAcceso[];
