/**
 * Las sesiones: un id aleatorio en una cookie HttpOnly; la base guarda solo su hash. Vencen a los 14 días sin uso y a
 * los 30 días en total. Lo delicado pide una reautenticación de hace menos de 10 minutos.
 */

import { enProduccion } from '../config.ts';
import { ahora, db } from '../db.ts';
import { sha256, tokenAleatorio } from './cripto.ts';
import type { Origen, SesionActiva, UsuarioActivo } from './tipos.ts';

export const COOKIE_SESION = enProduccion ? '__Host-hf_sesion' : 'hf_sesion';
export const SIN_USO_MAX = 14 * 86400;
export const DURACION_MAX = 30 * 86400;
export const REAUTENTICACION_VALE = 10 * 60;
const ACTUALIZAR_USO_CADA = 5 * 60;

export const opcionesCookie = (vence: Date) => ({
	httpOnly: true,
	secure: enProduccion,
	sameSite: 'lax' as const,
	path: '/',
	expires: vence,
});

/** Crea una sesión y devuelve el id que va en la cookie (el único lugar donde existe en claro). */
export const crearSesion = (usuarioId: number, origen: Origen): { id: string; vence: Date } => {
	const id = tokenAleatorio(32);
	const instante = ahora();
	const vence = new Date(Date.now() + DURACION_MAX * 1000);
	db().prepare(`INSERT INTO sesiones (hash_id, usuario_id, creada_en, usada_en, vence_en, reautenticada_en, token_formularios, ip, agente)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(sha256(id), usuarioId, instante, instante, vence.toISOString(), instante, tokenAleatorio(24), origen.ip, origen.agente.slice(0, 300));
	return { id, vence };
};

type FilaSesion = {
	hash_id: string; usuario_id: number; creada_en: string; usada_en: string; vence_en: string; reautenticada_en: string; token_formularios: string;
	usuario: string; nombre: string; rol: UsuarioActivo['rol'];
};

/** La sesión de una cookie, si sigue valiendo y la persona sigue activa. */
export const leerSesion = (idCookie: string | undefined): { usuario: UsuarioActivo; sesion: SesionActiva } | null => {
	if (!idCookie || idCookie.length > 100) return null;
	return sesionPorHash(sha256(idCookie));
};

/**
 * Una sesión por su hash (el de la base), con las mismas reglas que la cookie: vence a los 30 días, o a los 14 sin uso,
 * y la persona tiene que seguir activa. La usa también la puerta de ERP-H, y usar ERP-H cuenta como uso.
 */
export const sesionPorHash = (hash: string): { usuario: UsuarioActivo; sesion: SesionActiva; venceEn: string } | null => {
	const fila = db().prepare(`SELECT s.*, u.usuario, u.nombre, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
		WHERE s.hash_id = ? AND u.activo = 1`).get(hash) as FilaSesion | undefined;
	if (!fila) return null;
	const t = Date.now();
	if (new Date(fila.vence_en).getTime() < t || new Date(fila.usada_en).getTime() + SIN_USO_MAX * 1000 < t) {
		db().prepare('DELETE FROM sesiones WHERE hash_id = ?').run(hash);
		return null;
	}
	if (new Date(fila.usada_en).getTime() + ACTUALIZAR_USO_CADA * 1000 < t) {
		db().prepare('UPDATE sesiones SET usada_en = ? WHERE hash_id = ?').run(ahora(), hash);
	}
	return {
		usuario: { id: fila.usuario_id, usuario: fila.usuario, nombre: fila.nombre, rol: fila.rol },
		sesion: { hash, tokenFormularios: fila.token_formularios, creadaEn: fila.creada_en, reautenticadaEn: fila.reautenticada_en },
		venceEn: fila.vence_en,
	};
};

export const cerrarSesion = (hash: string): void => {
	db().prepare('DELETE FROM sesiones WHERE hash_id = ?').run(hash);
};

export const cerrarOtrasSesiones = (usuarioId: number, salvoHash: string): number =>
	db().prepare('DELETE FROM sesiones WHERE usuario_id = ? AND hash_id <> ?').run(usuarioId, salvoHash).changes;

export const cerrarTodasLasSesiones = (usuarioId: number): number =>
	db().prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(usuarioId).changes;

export const marcarReautenticada = (hash: string): void => {
	db().prepare('UPDATE sesiones SET reautenticada_en = ? WHERE hash_id = ?').run(ahora(), hash);
};

export const reautenticadaHacePoco = (sesion: SesionActiva | null): boolean =>
	!!sesion && new Date(sesion.reautenticadaEn).getTime() + REAUTENTICACION_VALE * 1000 > Date.now();

export type SesionListada = { hash_id: string; creada_en: string; usada_en: string; ip: string | null; agente: string | null };

export const sesionesDe = (usuarioId: number): SesionListada[] =>
	db().prepare('SELECT hash_id, creada_en, usada_en, ip, agente FROM sesiones WHERE usuario_id = ? ORDER BY usada_en DESC').all(usuarioId) as SesionListada[];
