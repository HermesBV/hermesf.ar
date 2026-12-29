/**
 * Las llaves de acceso (WebAuthn). Credenciales descubribles (no hace falta escribir el usuario) y verificación del
 * usuario obligatoria (huella, cara o PIN). La llave queda atada a HERMESFAR_RP_ID («hermesf.ar»).
 */

import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { origenes, rpId, rpNombre } from '../config.ts';
import { ahora, db } from '../db.ts';
import { guardarDesafio, tomarDesafio, type TipoDesafio } from './desafios.ts';
import type { Resultado, UsuarioActivo } from './tipos.ts';

const VIDA_DESAFIO = 5 * 60;

export type Llave = { id: string; nombre: string; creada_en: string; usada_en: string | null; respaldada: number };

export const llavesDe = (usuarioId: number): Llave[] =>
	db().prepare('SELECT id, nombre, creada_en, usada_en, respaldada FROM llaves WHERE usuario_id = ? ORDER BY creada_en').all(usuarioId) as Llave[];

/** Un nombre para la llave a partir del navegador («iPhone», «Android», «Windows», «Mac»…), que después se cambia. */
export const nombreSugerido = (agente: string): string => {
	if (/iPhone/.test(agente)) return 'iPhone';
	if (/iPad/.test(agente)) return 'iPad';
	if (/Android/.test(agente)) return 'Android';
	if (/Windows/.test(agente)) return 'Windows';
	if (/Mac OS X|Macintosh/.test(agente)) return 'Mac';
	if (/Linux/.test(agente)) return 'Linux';
	return 'Llave de acceso';
};

// --- Registro (crear una llave) ---------------------------------------------------------------------------------

type ParaRegistro = { idWebauthn: Buffer; usuario: string; nombre: string; excluir: string[] };

/** Las opciones para crear una llave, y el id del desafío que las acompaña. */
export const opcionesRegistro = async (p: ParaRegistro, tipo: TipoDesafio, usuarioId: number | null, datos: unknown = null) => {
	const opciones = await generateRegistrationOptions({
		rpName: rpNombre,
		rpID: rpId,
		userName: p.usuario,
		userDisplayName: p.nombre,
		userID: new Uint8Array(p.idWebauthn),
		attestationType: 'none',
		excludeCredentials: p.excluir.map((id) => ({ id })),
		authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
		timeout: VIDA_DESAFIO * 1000,
	});
	const desafio = guardarDesafio(tipo, opciones.challenge, VIDA_DESAFIO, usuarioId, datos);
	return { opciones, desafio };
};

export type LlaveNueva = { id: string; clavePublica: Uint8Array; contador: number; transportes: string[]; respaldada: boolean };

export const verificarRegistro = async (respuesta: RegistrationResponseJSON, desafioEsperado: string): Promise<Resultado<LlaveNueva>> => {
	try {
		const v = await verifyRegistrationResponse({
			response: respuesta,
			expectedChallenge: desafioEsperado,
			expectedOrigin: origenes,
			expectedRPID: rpId,
			requireUserVerification: true,
		});
		if (!v.verified) return { ok: false, error: 'No se pudo verificar la llave.' };
		const c = v.registrationInfo.credential;
		return { ok: true, valor: { id: c.id, clavePublica: c.publicKey, contador: c.counter, transportes: c.transports ?? [], respaldada: v.registrationInfo.credentialBackedUp } };
	} catch {
		return { ok: false, error: 'No se pudo verificar la llave.' };
	}
};

export const guardarLlave = (usuarioId: number, llave: LlaveNueva, nombre: string): void => {
	db().prepare('INSERT INTO llaves (id, usuario_id, clave_publica, contador, transportes, nombre, respaldada) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(llave.id, usuarioId, Buffer.from(llave.clavePublica), llave.contador, JSON.stringify(llave.transportes), nombre.slice(0, 60), llave.respaldada ? 1 : 0);
};

// --- Ingreso (usar una llave) -----------------------------------------------------------------------------------

/** Opciones para entrar o reautenticarse. Para reautenticar, solo las llaves de esa persona. */
export const opcionesIngreso = async (tipo: 'ingreso' | 'reautenticacion', usuarioId: number | null = null, ip: string | null = null) => {
	const propias = usuarioId ? llavesDe(usuarioId).map((l) => ({ id: l.id })) : [];
	const opciones = await generateAuthenticationOptions({ rpID: rpId, userVerification: 'required', allowCredentials: propias, timeout: VIDA_DESAFIO * 1000 });
	const desafio = guardarDesafio(tipo, opciones.challenge, VIDA_DESAFIO, usuarioId, null, ip);
	return { opciones, desafio };
};

type FilaLlave = { id: string; usuario_id: number; clave_publica: Buffer; contador: number; transportes: string | null };

/** Verifica una llave usada para entrar. Devuelve la persona (activa) dueña de la llave. */
export const verificarIngreso = async (respuesta: AuthenticationResponseJSON, idDesafio: unknown, tipo: 'ingreso' | 'reautenticacion'): Promise<Resultado<UsuarioActivo>> => {
	const fallo = { ok: false as const, error: 'No se pudo usar la llave. Probá de nuevo.' };
	const desafio = tomarDesafio(idDesafio, tipo);
	if (!desafio || typeof respuesta?.id !== 'string') return fallo;
	const fila = db().prepare('SELECT id, usuario_id, clave_publica, contador, transportes FROM llaves WHERE id = ?').get(respuesta.id) as FilaLlave | undefined;
	if (!fila || (desafio.usuarioId !== null && desafio.usuarioId !== fila.usuario_id)) return fallo;
	const u = db().prepare('SELECT id, usuario, nombre, rol FROM usuarios WHERE id = ? AND activo = 1').get(fila.usuario_id) as UsuarioActivo | undefined;
	if (!u) return fallo;
	try {
		const v = await verifyAuthenticationResponse({
			response: respuesta,
			expectedChallenge: desafio.valor,
			expectedOrigin: origenes,
			expectedRPID: rpId,
			requireUserVerification: true,
			credential: { id: fila.id, publicKey: new Uint8Array(fila.clave_publica), counter: fila.contador, transports: fila.transportes ? JSON.parse(fila.transportes) : undefined },
		});
		if (!v.verified) return fallo;
		db().prepare('UPDATE llaves SET contador = ?, usada_en = ? WHERE id = ?').run(v.authenticationInfo.newCounter, ahora(), fila.id);
		return { ok: true, valor: u };
	} catch {
		return fallo;
	}
};

/** Cuántas formas de entrar le quedan a alguien si se borra una llave (las llaves restantes, más el respaldo). */
export const metodosRestantes = (usuarioId: number, sinLlave: string): number => {
	const llaves = (db().prepare('SELECT COUNT(*) AS n FROM llaves WHERE usuario_id = ? AND id <> ?').get(usuarioId, sinLlave) as { n: number }).n;
	const respaldo = (db().prepare('SELECT hash_clave IS NOT NULL AND totp_cifrado IS NOT NULL AS r FROM usuarios WHERE id = ?').get(usuarioId) as { r: number }).r;
	return llaves + respaldo;
};

export const borrarLlave = (usuarioId: number, id: string): boolean =>
	db().prepare('DELETE FROM llaves WHERE id = ? AND usuario_id = ?').run(id, usuarioId).changes === 1;

export const renombrarLlave = (usuarioId: number, id: string, nombre: string): boolean =>
	db().prepare('UPDATE llaves SET nombre = ? WHERE id = ? AND usuario_id = ?').run(nombre.slice(0, 60), id, usuarioId).changes === 1;
