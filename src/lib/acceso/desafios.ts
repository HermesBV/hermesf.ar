/**
 * Lo que vive unos minutos entre dos pedidos: el desafío de WebAuthn, el alta a medio hacer de una invitación, el paso
 * del código después de la contraseña. Se leen una sola vez (se borran al leerlos).
 */

import { randomUUID } from 'node:crypto';
import { ahora, db, enSegundos } from '../db.ts';

export type TipoDesafio = 'ingreso' | 'registro' | 'alta-llave' | 'alta-clave' | 'segundo-paso' | 'reautenticacion' | 'respaldo' | 'importacion';

export const guardarDesafio = (tipo: TipoDesafio, valor: string, segundos: number, usuarioId: number | null = null, datos: unknown = null): string => {
	const id = randomUUID();
	db().prepare('DELETE FROM desafios WHERE vence_en < ?').run(ahora());
	db().prepare('INSERT INTO desafios (id, tipo, valor, usuario_id, datos, vence_en) VALUES (?, ?, ?, ?, ?, ?)')
		.run(id, tipo, valor, usuarioId, datos === null ? null : JSON.stringify(datos), enSegundos(segundos));
	return id;
};

export type Desafio<T> = { valor: string; usuarioId: number | null; datos: T };

/** Toma el desafío y lo borra: no sirve dos veces. Null si no existe, es de otro tipo o venció. */
export const tomarDesafio = <T = unknown>(id: unknown, tipo: TipoDesafio): Desafio<T> | null => {
	if (typeof id !== 'string' || id.length > 64) return null;
	const fila = db().prepare('DELETE FROM desafios WHERE id = ? RETURNING tipo, valor, usuario_id, datos, vence_en').get(id) as
		{ tipo: string; valor: string; usuario_id: number | null; datos: string | null; vence_en: string } | undefined;
	if (!fila || fila.tipo !== tipo || fila.vence_en < ahora()) return null;
	return { valor: fila.valor, usuarioId: fila.usuario_id, datos: (fila.datos ? JSON.parse(fila.datos) : null) as T };
};
