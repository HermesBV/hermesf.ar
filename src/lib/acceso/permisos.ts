/**
 * Los permisos de cada persona, por casilla (Hermes, 29/12/2026: «con checkbox darles permisos o no a distintas áreas o
 * comandos de telegram»). hermesf.ar es la única fuente: los de la web los usa acá (`puede`), y los de ERP-H se los pasa
 * a ERP-H (la puerta, en un encabezado; el bot, por una consulta interna), que los hace cumplir en su servidor.
 *
 * - El admin tiene todo, siempre, y es el único que administra personas (Personas y el registro no son casillas: con
 *   ellas, cualquiera podría darse permisos a sí mismo).
 * - Para el resto, cada casilla es una fila en `permisos`; los grupos de ERP-H, filas en `erp_grupos` (o «todos»).
 */

import { db } from '../db.ts';
import type { UsuarioActivo } from './tipos.ts';

/** Las casillas de la web (el panel). */
export const CASILLAS_WEB = [
	['editarLibros', 'Biblioteca'],
	['verPrestamos', 'Préstamos'],
	['importarExcel', 'Importar el Excel de la biblioteca'],
	['editarContenido', 'Contenido y escritos'],
] as const;

/** Las casillas de ERP-H. Los comandos del bot salen de las áreas: Tareas es /tarea, Compras /compra, Contactos /contacto. */
export const CASILLAS_ERP = [
	['usarErp', 'Entrar a ERP-H'],
	['erp.tareas', 'Tareas'],
	['erp.compras', 'Compras'],
	['erp.contactos', 'Contactos'],
	['erp.calendario', 'Calendario (ve tu Google Calendar entero)'],
	['erp.mapa', 'Mapa (crear y editar grupos y elementos)'],
	['erp.google', 'Sus tarjetas con fecha van a tu Google Calendar'],
	['erp.bot', 'Usar el bot de Telegram'],
] as const;

/** Lo que es solo del admin: nunca es una casilla. */
export const SOLO_ADMIN = new Set(['gestionarPersonas', 'verRegistro']);

/** Lo que arranca teniendo quien entra con el rol de siempre «editor» (la biblioteca). */
export const DE_FABRICA_EDITOR = ['editarLibros', 'verPrestamos'];

const TODOS_LOS_GRUPOS = 'erp.todosLosGrupos';
const VALIDAS = new Set<string>([...CASILLAS_WEB, ...CASILLAS_ERP].map(([k]) => k).concat(TODOS_LOS_GRUPOS));

export const tienePermiso = (usuarioId: number, permiso: string): boolean =>
	!!db().prepare('SELECT 1 FROM permisos WHERE usuario_id = ? AND permiso = ?').get(usuarioId, permiso);

export const permisosDe = (usuarioId: number): Set<string> =>
	new Set((db().prepare('SELECT permiso FROM permisos WHERE usuario_id = ?').all(usuarioId) as Array<{ permiso: string }>).map((f) => f.permiso));

/** Los grupos de ERP-H que ve: «*» (todos) o la lista de sus ids. */
export const gruposErpDe = (usuarioId: number): '*' | string[] =>
	tienePermiso(usuarioId, TODOS_LOS_GRUPOS) ? '*'
		: (db().prepare('SELECT grupo FROM erp_grupos WHERE usuario_id = ? ORDER BY grupo').all(usuarioId) as Array<{ grupo: string }>).map((f) => f.grupo);

/** Reemplaza las casillas de alguien (no del admin). Lo que no es una casilla conocida se ignora. */
export const guardarPermisos = (usuarioId: number, permisos: string[], grupos: '*' | string[]): void => {
	db().transaction(() => {
		db().prepare('DELETE FROM permisos WHERE usuario_id = ?').run(usuarioId);
		db().prepare('DELETE FROM erp_grupos WHERE usuario_id = ?').run(usuarioId);
		const poner = db().prepare('INSERT OR IGNORE INTO permisos (usuario_id, permiso) VALUES (?, ?)');
		for (const p of permisos) if (VALIDAS.has(p) && p !== TODOS_LOS_GRUPOS) poner.run(usuarioId, p);
		if (grupos === '*') poner.run(usuarioId, TODOS_LOS_GRUPOS);
		else {
			const grupo = db().prepare('INSERT OR IGNORE INTO erp_grupos (usuario_id, grupo) VALUES (?, ?)');
			for (const g of grupos.slice(0, 200)) if (typeof g === 'string' && g && g.length <= 100) grupo.run(usuarioId, g);
		}
	})();
};

/** Los permisos de ERP-H de una persona, como se los pasa hermesf.ar a ERP-H. */
export type PermisosErp = {
	usuario: string;
	nombre: string;
	admin: boolean;
	/** Las áreas: tareas, compras, contactos, calendario, mapa (sin el «erp.»). */
	areas: string[];
	/** «*» o los ids de los grupos. */
	grupos: '*' | string[];
	/** Si sus tarjetas con fecha van al Google Calendar conectado (el de Hermes). */
	google: boolean;
	/** Si puede usar el bot de Telegram. */
	bot: boolean;
};

export const permisosErp = (u: UsuarioActivo): PermisosErp => {
	if (u.rol === 'admin') {
		return { usuario: u.usuario, nombre: u.nombre, admin: true, areas: ['tareas', 'compras', 'contactos', 'calendario', 'mapa'], grupos: '*', google: true, bot: true };
	}
	const p = permisosDe(u.id);
	return {
		usuario: u.usuario,
		nombre: u.nombre,
		admin: false,
		areas: ['tareas', 'compras', 'contactos', 'calendario', 'mapa'].filter((a) => p.has(`erp.${a}`)),
		grupos: gruposErpDe(u.id),
		google: p.has('erp.google'),
		bot: p.has('erp.bot'),
	};
};

/** El encabezado X-HermesFar-Permisos: el JSON en base64url (solo ASCII, sin comas ni comillas sueltas). */
export const encabezadoPermisos = (p: PermisosErp): string => Buffer.from(JSON.stringify(p)).toString('base64url');
