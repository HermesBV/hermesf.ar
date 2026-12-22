/**
 * El respaldo de las llaves de acceso: contraseña (argon2id) más el código de 6 números de una app (TOTP), y diez
 * códigos de recuperación de un solo uso para cuando no está el celular.
 */

import { hash, verify } from '@node-rs/argon2';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { randomInt } from 'node:crypto';
import { rpNombre } from '../config.ts';
import { ahora, db } from '../db.ts';
import { cifrar, descifrar, hmac, igualesSeguro } from './cripto.ts';
import type { Resultado } from './tipos.ts';

// --- Contraseña -------------------------------------------------------------------------------------------------

/** Parámetros de OWASP para argon2id (19 MiB, 2 pasadas). */
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const CLAVE_MINIMA = 12;
const COMUNES = new Set([
	'123456789012', '1234567890123', 'contraseña123', 'contrasena123', 'password1234', 'qwertyuiopas', 'aaaaaaaaaaaa',
	'hermesfernandez', 'hermesf.ar123', 'bibliotecaa1', 'iloveyou1234', 'administrador', '000000000000', '111111111111',
]);

export const validarClave = (clave: unknown, usuario: string): Resultado<string> => {
	if (typeof clave !== 'string' || clave.length < CLAVE_MINIMA) return { ok: false, error: `La contraseña tiene que tener al menos ${CLAVE_MINIMA} caracteres.` };
	if (clave.length > 200) return { ok: false, error: 'La contraseña puede tener hasta 200 caracteres.' };
	const baja = clave.toLowerCase();
	if (COMUNES.has(baja) || new Set(baja).size < 5) return { ok: false, error: 'Esa contraseña es demasiado fácil de adivinar. Probá con una frase de varias palabras.' };
	if (usuario && baja.includes(usuario.toLowerCase())) return { ok: false, error: 'La contraseña no puede contener tu nombre de usuario.' };
	return { ok: true, valor: clave };
};

/**
 * A lo sumo dos cálculos de argon2 a la vez (19 MiB cada uno). Usan los mismos hilos que leen archivos: sin este tope, una
 * ráfaga de contraseñas frenaría la entrega de los PDF y las imágenes.
 */
let ocupados = 0;
const cola: Array<() => void> = [];
const conTurno = async <T>(tarea: () => Promise<T>): Promise<T> => {
	if (ocupados >= 2) await new Promise<void>((listo) => cola.push(listo));
	ocupados++;
	try { return await tarea(); } finally {
		ocupados--;
		cola.shift()?.();
	}
};

export const hashClave = (clave: string): Promise<string> => conTurno(() => hash(clave, ARGON));

export const claveCorrecta = async (hashGuardado: string | null, clave: string): Promise<boolean> =>
	conTurno(async () => {
		// Sin contraseña guardada igual se calcula un hash, para que la respuesta tarde lo mismo.
		if (!hashGuardado) { await hash(clave, ARGON); return false; }
		try { return await verify(hashGuardado, clave); } catch { return false; }
	});

// --- TOTP -------------------------------------------------------------------------------------------------------

const totpDe = (secreto: string, usuario: string) =>
	new OTPAuth.TOTP({ issuer: rpNombre, label: usuario, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secreto) });

export const nuevoSecretoTotp = (): string => new OTPAuth.Secret({ size: 20 }).base32;

/** Lo que se muestra para cargar el secreto en la app: el QR (SVG) y el secreto en grupos de 4, para tipearlo. */
export const datosParaApp = async (secreto: string, usuario: string): Promise<{ qrSvg: string; secretoLegible: string }> => ({
	qrSvg: await QRCode.toString(totpDe(secreto, usuario).toString(), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }),
	secretoLegible: secreto.match(/.{1,4}/g)!.join(' '),
});

/** El paso de tiempo del código si es válido (con un paso de tolerancia), o null. */
export const pasoDelCodigo = (secreto: string, usuario: string, codigo: string): number | null => {
	const limpio = codigo.replace(/\s/g, '');
	if (!/^\d{6}$/.test(limpio)) return null;
	const delta = totpDe(secreto, usuario).validate({ token: limpio, window: 1 });
	return delta === null ? null : Math.floor(Date.now() / 30000) + delta;
};

export const cifrarSecreto = (secreto: string): string => cifrar(secreto);

/** Verifica el código de una persona y anota su paso: un mismo código no sirve dos veces. */
export const verificarTotp = (usuarioId: number, usuario: string, totpCifrado: string | null, ultimoPaso: number | null, codigo: string): boolean => {
	if (!totpCifrado) return false;
	const paso = pasoDelCodigo(descifrar(totpCifrado), usuario, codigo);
	if (paso === null || (ultimoPaso !== null && paso <= ultimoPaso)) return false;
	return db().prepare('UPDATE usuarios SET totp_ultimo_paso = ? WHERE id = ? AND (totp_ultimo_paso IS NULL OR totp_ultimo_paso < ?)').run(paso, usuarioId, paso).changes === 1;
};

// --- Códigos de recuperación ------------------------------------------------------------------------------------

const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
const normalizarCodigo = (c: string): string => c.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Genera diez códigos nuevos (borra los anteriores) y los devuelve en claro: se muestran una sola vez. */
export const generarCodigos = (usuarioId: number): string[] => {
	const codigos = Array.from({ length: 10 }, () => {
		const crudo = Array.from({ length: 12 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
		return `${crudo.slice(0, 4)}-${crudo.slice(4, 8)}-${crudo.slice(8)}`;
	});
	db().transaction(() => {
		db().prepare('DELETE FROM codigos_recuperacion WHERE usuario_id = ?').run(usuarioId);
		const ins = db().prepare('INSERT INTO codigos_recuperacion (usuario_id, hash) VALUES (?, ?)');
		for (const c of codigos) ins.run(usuarioId, hmac(normalizarCodigo(c)));
	})();
	return codigos;
};

/** Usa un código de recuperación: si es de esa persona y no se usó, lo marca usado y devuelve true. */
export const usarCodigo = (usuarioId: number, codigo: string): boolean => {
	const buscado = hmac(normalizarCodigo(codigo));
	const filas = db().prepare('SELECT id, hash FROM codigos_recuperacion WHERE usuario_id = ? AND usado_en IS NULL').all(usuarioId) as Array<{ id: number; hash: string }>;
	const fila = filas.find((f) => igualesSeguro(f.hash, buscado));
	return !!fila && db().prepare('UPDATE codigos_recuperacion SET usado_en = ? WHERE id = ? AND usado_en IS NULL').run(ahora(), fila.id).changes === 1;
};

export const codigosSinUsar = (usuarioId: number): number =>
	(db().prepare('SELECT COUNT(*) AS n FROM codigos_recuperacion WHERE usuario_id = ? AND usado_en IS NULL').get(usuarioId) as { n: number }).n;

/** Guarda contraseña y TOTP de alguien que ya tiene cuenta. */
export const guardarRespaldo = (usuarioId: number, hashNuevo: string, secreto: string): void => {
	db().prepare('UPDATE usuarios SET hash_clave = ?, totp_cifrado = ?, totp_ultimo_paso = NULL WHERE id = ?').run(hashNuevo, cifrarSecreto(secreto), usuarioId);
};
