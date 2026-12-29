/**
 * Lo que vive unos minutos entre dos pedidos: el desafío de WebAuthn, el alta a medio hacer de una invitación, el paso
 * del código después de la contraseña. Se leen una sola vez (se borran al leerlos). Los datos van cifrados: un alta a
 * medio hacer lleva el secreto TOTP, el hash de la contraseña y el token de la invitación.
 */

import { randomUUID } from 'node:crypto';
import { ahora, db, enSegundos } from '../db.ts';
import { cifrar, descifrar } from './cripto.ts';

export type TipoDesafio = 'ingreso' | 'registro' | 'alta-llave' | 'alta-clave' | 'segundo-paso' | 'reautenticacion' | 'respaldo' | 'importacion';

/**
 * Los cupos de desafíos vivos. El único que se pide sin cuenta ni link es «ingreso» (las opciones de la llave): tiene su
 * propio cupo, y además uno por IP, así que nadie llena la tabla de los demás. El resto (el paso del código, una
 * invitación, reautenticar…) va en otro cupo, con un tope por persona.
 */
const MAX_INGRESO = 5000;
const MAX_INGRESO_POR_IP = 20;
const MAX_RESTO = 5000;
const MAX_POR_PERSONA = 50;

export class DemasiadosDesafios extends Error {}

const cuantos = (sql: string, ...args: unknown[]): number => (db().prepare(sql).get(...args) as { n: number }).n;

export const guardarDesafio = (tipo: TipoDesafio, valor: string, segundos: number, usuarioId: number | null = null, datos: unknown = null, ip: string | null = null): string => {
	db().prepare('DELETE FROM desafios WHERE vence_en < ?').run(ahora());
	const lleno = tipo === 'ingreso'
		? (ip !== null && cuantos("SELECT COUNT(*) AS n FROM desafios WHERE tipo = 'ingreso' AND ip = ?", ip) >= MAX_INGRESO_POR_IP)
			|| cuantos("SELECT COUNT(*) AS n FROM desafios WHERE tipo = 'ingreso'") >= MAX_INGRESO
		: (usuarioId !== null && cuantos('SELECT COUNT(*) AS n FROM desafios WHERE usuario_id = ?', usuarioId) >= MAX_POR_PERSONA)
			|| cuantos("SELECT COUNT(*) AS n FROM desafios WHERE tipo <> 'ingreso'") >= MAX_RESTO;
	if (lleno) throw new DemasiadosDesafios('Hay demasiados pedidos en curso. Probá en unos minutos.');
	const id = randomUUID();
	db().prepare('INSERT INTO desafios (id, tipo, valor, usuario_id, datos, vence_en, ip) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(id, tipo, valor, usuarioId, datos === null ? null : cifrar(JSON.stringify(datos)), enSegundos(segundos), ip);
	return id;
};

export type Desafio<T> = { valor: string; usuarioId: number | null; datos: T };

/** Toma el desafío y lo borra: no sirve dos veces. Null si no existe, es de otro tipo o venció. */
export const tomarDesafio = <T = unknown>(id: unknown, tipo: TipoDesafio): Desafio<T> | null => {
	if (typeof id !== 'string' || id.length > 64) return null;
	const fila = db().prepare('DELETE FROM desafios WHERE id = ? RETURNING tipo, valor, usuario_id, datos, vence_en').get(id) as
		{ tipo: string; valor: string; usuario_id: number | null; datos: string | null; vence_en: string } | undefined;
	if (!fila || fila.tipo !== tipo || fila.vence_en < ahora()) return null;
	try {
		return { valor: fila.valor, usuarioId: fila.usuario_id, datos: (fila.datos ? JSON.parse(descifrar(fila.datos)) : null) as T };
	} catch {
		return null;
	}
};
