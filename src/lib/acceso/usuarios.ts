/** Las personas con acceso. Nadie se registra solo: una cuenta nace de una invitación (invitaciones.ts). */

import { randomBytes } from 'node:crypto';
import { ahora, db } from '../db.ts';
import { slugDe } from '../texto.ts';
import { cerrarTodasLasSesiones } from './sesiones.ts';
import { DE_FABRICA_EDITOR } from './permisos.ts';
import type { Resultado, Rol, UsuarioActivo } from './tipos.ts';

export type Usuario = UsuarioActivo & {
	activo: boolean;
	creado_en: string;
	tiene_clave: boolean;
	tiene_totp: boolean;
	llaves: number;
	ultimo_ingreso: string | null;
};

export const NOMBRE_MAX = 80;

/** Valida el nombre que elige quien acepta una invitación. */
export const validarNombre = (nombre: unknown): Resultado<string> => {
	const limpio = typeof nombre === 'string' ? nombre.replace(/\s+/g, ' ').trim() : '';
	if (limpio.length < 2) return { ok: false, error: 'Escribí tu nombre (al menos 2 letras).' };
	if (limpio.length > NOMBRE_MAX) return { ok: false, error: `El nombre puede tener hasta ${NOMBRE_MAX} caracteres.` };
	if (/[<>\u0000-\u001f]/.test(limpio)) return { ok: false, error: 'El nombre tiene caracteres que no se pueden usar.' };
	return { ok: true, valor: limpio };
};

/** Un nombre de usuario libre a partir del nombre («Lucía Martínez» → «lucia-martinez», o «lucia-martinez-2»). */
export const usuarioLibre = (nombre: string): string => {
	const base = slugDe(nombre).slice(0, 30) || 'persona';
	const existe = db().prepare('SELECT 1 FROM usuarios WHERE usuario = ?');
	if (!existe.get(base)) return base;
	for (let n = 2; ; n++) if (!existe.get(`${base}-${n}`)) return `${base}-${n}`;
};

/** El identificador de la persona para las llaves de acceso: aleatorio, sin datos personales. */
export const nuevoIdWebauthn = (): Buffer => randomBytes(32);

export type DatosCuenta = { nombre: string; rol: Rol; invitadoPor: number | null; idWebauthn: Buffer; hashClave?: string | null; totpCifrado?: string | null };

export const crearUsuario = (d: DatosCuenta): UsuarioActivo => {
	const usuario = usuarioLibre(d.nombre);
	const id = Number(db().prepare(`INSERT INTO usuarios (usuario, nombre, rol, id_webauthn, hash_clave, totp_cifrado, invitado_por)
		VALUES (?, ?, ?, ?, ?, ?, ?)`).run(usuario, d.nombre, d.rol, d.idWebauthn, d.hashClave ?? null, d.totpCifrado ?? null, d.invitadoPor).lastInsertRowid);
	// Quien entra como «editor» arranca con la biblioteca; después Hermes le cambia las casillas en Personas.
	if (d.rol === 'editor') for (const p of DE_FABRICA_EDITOR) db().prepare('INSERT OR IGNORE INTO permisos (usuario_id, permiso) VALUES (?, ?)').run(id, p);
	return { id, usuario, nombre: d.nombre, rol: d.rol };
};

export const usuarioPorId = (id: number): (UsuarioActivo & { activo: number; id_webauthn: Buffer; hash_clave: string | null; totp_cifrado: string | null; totp_ultimo_paso: number | null }) | null =>
	(db().prepare('SELECT id, usuario, nombre, rol, activo, id_webauthn, hash_clave, totp_cifrado, totp_ultimo_paso FROM usuarios WHERE id = ?').get(id) as never) ?? null;

export const usuarioPorNombre = (usuario: string): ReturnType<typeof usuarioPorId> =>
	(db().prepare('SELECT id, usuario, nombre, rol, activo, id_webauthn, hash_clave, totp_cifrado, totp_ultimo_paso FROM usuarios WHERE usuario = ?').get(usuario.trim().toLowerCase()) as never) ?? null;

export const listarUsuarios = (): Usuario[] =>
	(db().prepare(`SELECT u.id, u.usuario, u.nombre, u.rol, u.activo, u.creado_en,
		u.hash_clave IS NOT NULL AS tiene_clave, u.totp_cifrado IS NOT NULL AS tiene_totp,
		(SELECT COUNT(*) FROM llaves l WHERE l.usuario_id = u.id) AS llaves,
		(SELECT MAX(cuando) FROM accesos a WHERE a.usuario_id = u.id AND a.evento LIKE 'ingreso-%' AND a.resultado = 'ok') AS ultimo_ingreso
		FROM usuarios u ORDER BY u.activo DESC, u.rol, u.nombre`).all() as Array<Omit<Usuario, 'activo' | 'tiene_clave' | 'tiene_totp'> & { activo: number; tiene_clave: number; tiene_totp: number }>)
		.map((u) => ({ ...u, activo: u.activo === 1, tiene_clave: u.tiene_clave === 1, tiene_totp: u.tiene_totp === 1 }));

const adminsActivos = (): number => (db().prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1").get() as { n: number }).n;

/** Le quita el acceso a alguien: lo desactiva y cierra sus sesiones en el acto. Nunca al último admin ni a uno mismo. */
export const desactivarUsuario = (id: number, quien: UsuarioActivo): Resultado<UsuarioActivo> => {
	const u = usuarioPorId(id);
	if (!u || !u.activo) return { ok: false, error: 'Esa persona no tiene acceso.' };
	if (u.id === quien.id) return { ok: false, error: 'No podés quitarte el acceso a vos mismo.' };
	if (u.rol === 'admin' && adminsActivos() <= 1) return { ok: false, error: 'Tiene que quedar al menos un administrador.' };
	db().transaction(() => {
		db().prepare('UPDATE usuarios SET activo = 0, desactivado_en = ? WHERE id = ?').run(ahora(), id);
		cerrarTodasLasSesiones(id);
		// Las invitaciones que generó y nadie usó dejan de servir: quien perdió el acceso no lo reparte.
		db().prepare('UPDATE invitaciones SET anulada_en = ? WHERE creada_por = ? AND usada_en IS NULL AND anulada_en IS NULL').run(ahora(), id);
	})();
	return { ok: true, valor: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol } };
};
