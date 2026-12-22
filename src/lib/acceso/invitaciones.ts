/**
 * Las invitaciones: un link de un solo uso, que vence y lleva un rol. La base guarda solo el hash del token; el link se
 * muestra una sola vez, al crearlo. Un link vencido, usado, anulado o inventado da siempre el mismo resultado: null.
 */

import { ahora, db, enSegundos } from '../db.ts';
import { origenCanonico } from '../config.ts';
import { sha256, tokenAleatorio } from './cripto.ts';
import type { Rol } from './tipos.ts';

export const DURACIONES = { '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 } as const;
export type Duracion = keyof typeof DURACIONES;
/** La invitación del primer administrador, que imprime scripts/invitar-admin.ts. */
export const DURACION_ARRANQUE = 30 * 60;

export type Invitacion = { id: number; rol: Rol; nota: string; creada_por: number | null; vence_en: string };

export type InvitacionListada = Invitacion & {
	creada_en: string;
	usada_en: string | null;
	anulada_en: string | null;
	usada_por_nombre: string | null;
	estado: 'pendiente' | 'usada' | 'vencida' | 'anulada';
};

const formaToken = /^[A-Za-z0-9_-]{43}$/;

export const urlInvitacion = (token: string): string => `${origenCanonico}/invitacion/${token}`;

export const crearInvitacion = (rol: Rol, nota: string, segundos: number, creadaPor: number | null): { token: string; id: number; venceEn: string } => {
	const token = tokenAleatorio(32);
	const venceEn = enSegundos(segundos);
	const id = Number(db().prepare('INSERT INTO invitaciones (hash_token, rol, nota, creada_por, vence_en) VALUES (?, ?, ?, ?, ?)')
		.run(sha256(token), rol, nota.slice(0, 200), creadaPor, venceEn).lastInsertRowid);
	return { token, id, venceEn };
};

/** La invitación de un token, solo si se puede usar ahora. */
export const invitacionVigente = (token: unknown): Invitacion | null => {
	if (typeof token !== 'string' || !formaToken.test(token)) return null;
	return (db().prepare(`SELECT id, rol, nota, creada_por, vence_en FROM invitaciones
		WHERE hash_token = ? AND usada_en IS NULL AND anulada_en IS NULL AND vence_en > ?`).get(sha256(token), ahora()) as Invitacion | undefined) ?? null;
};

/**
 * Marca la invitación como usada, solo si sigue vigente. Va dentro de la misma transacción que crea la cuenta: si dos
 * personas usan el mismo link a la vez, una sola lo consume y la otra recibe null.
 */
export const consumirInvitacion = (token: string): Invitacion | null => {
	if (!formaToken.test(token)) return null;
	return (db().prepare(`UPDATE invitaciones SET usada_en = ?
		WHERE hash_token = ? AND usada_en IS NULL AND anulada_en IS NULL AND vence_en > ?
		RETURNING id, rol, nota, creada_por, vence_en`).get(ahora(), sha256(token), ahora()) as Invitacion | undefined) ?? null;
};

export const anotarQuienLaUso = (invitacionId: number, usuarioId: number): void => {
	db().prepare('UPDATE invitaciones SET usada_por = ? WHERE id = ?').run(usuarioId, invitacionId);
};

export const anularInvitacion = (id: number): boolean =>
	db().prepare('UPDATE invitaciones SET anulada_en = ? WHERE id = ? AND usada_en IS NULL AND anulada_en IS NULL').run(ahora(), id).changes === 1;

export const listarInvitaciones = (limite = 50): InvitacionListada[] => {
	const filas = db().prepare(`SELECT i.id, i.rol, i.nota, i.creada_por, i.vence_en, i.creada_en, i.usada_en, i.anulada_en, u.nombre AS usada_por_nombre
		FROM invitaciones i LEFT JOIN usuarios u ON u.id = i.usada_por ORDER BY i.creada_en DESC LIMIT ?`).all(limite) as Array<Omit<InvitacionListada, 'estado'>>;
	const t = ahora();
	return filas.map((f) => ({ ...f, estado: f.anulada_en ? 'anulada' : f.usada_en ? 'usada' : f.vence_en < t ? 'vencida' : 'pendiente' }));
};
