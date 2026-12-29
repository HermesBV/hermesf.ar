/**
 * El acceso de punta a punta, sin navegador: invitaciones, llaves de acceso (con el llavero de prueba), el respaldo
 * con contraseña y TOTP, los códigos de recuperación, el límite de intentos y las sesiones.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import * as OTPAuth from 'otpauth';
import { abrirBase, db, usarBase } from '../src/lib/db.ts';
import {
	LINK_INVALIDO, empezarIngresoConLlave, empezarInvitacionConClave, empezarInvitacionConLlave, empezarReautenticacion,
	ingresarConClave, ingresarConLlave, reautenticarConLlave, terminarIngresoConClave, terminarInvitacionConClave, terminarInvitacionConLlave,
} from '../src/lib/acceso/flujos.ts';
import { anularInvitacion, crearInvitacion, invitacionVigente } from '../src/lib/acceso/invitaciones.ts';
import { crearSesion, leerSesion, cerrarOtrasSesiones } from '../src/lib/acceso/sesiones.ts';
import { desactivarUsuario } from '../src/lib/acceso/usuarios.ts';
import { borrarLlave, metodosRestantes } from '../src/lib/acceso/llaves.ts';
import { validarClave } from '../src/lib/acceso/respaldo.ts';
import type { UsuarioActivo } from '../src/lib/acceso/tipos.ts';
import { Llavero } from './llavero.ts';

const ORIGEN = 'http://localhost:4399';
const desde = { ip: '203.0.113.7', agente: 'Mozilla/5.0 (iPhone) Pruebas' };
const otraIp = { ip: '198.51.100.9', agente: 'Mozilla/5.0 (Windows NT 10.0) Pruebas' };

beforeEach(() => { usarBase(abrirBase(':memory:')); });

/** Una cuenta nueva por invitación, con una llave del llavero. */
const cuentaConLlave = async (rol: 'admin' | 'editor', nombre = 'Lucía Martínez', llavero = new Llavero(ORIGEN, 'localhost')) => {
	const { token } = crearInvitacion(rol, 'prueba', 3600, null);
	const r = await empezarInvitacionConLlave(token, nombre, desde);
	if (!r.ok) throw new Error(r.error);
	const fin = await terminarInvitacionConLlave(r.valor.desafio, llavero.crear(r.valor.opciones), desde);
	if (!fin.ok) throw new Error(fin.error);
	return { usuario: fin.valor, llavero, token };
};

const codigoDe = (secretoLegible: string, nombre: string): string =>
	new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secretoLegible.replace(/\s/g, '')), label: nombre, digits: 6, period: 30 }).generate();

describe('invitaciones con llave de acceso', () => {
	it('crean la cuenta con el rol de la invitación, y el link no sirve dos veces', async () => {
		const { usuario, token } = await cuentaConLlave('editor');
		expect(usuario).toMatchObject({ nombre: 'Lucía Martínez', usuario: 'lucia-martinez', rol: 'editor' });
		expect(invitacionVigente(token)).toBeNull();
		const otra = await empezarInvitacionConLlave(token, 'Otra persona', desde);
		expect(otra).toEqual({ ok: false, error: LINK_INVALIDO });
	});

	it('si dos personas usan el mismo link a la vez, entra una sola', async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		const a = await empezarInvitacionConLlave(token, 'Ana', desde);
		const b = await empezarInvitacionConLlave(token, 'Beto', otraIp);
		if (!a.ok || !b.ok) throw new Error('no empezó');
		const [ra, rb] = await Promise.all([
			terminarInvitacionConLlave(a.valor.desafio, new Llavero(ORIGEN, 'localhost').crear(a.valor.opciones), desde),
			terminarInvitacionConLlave(b.valor.desafio, new Llavero(ORIGEN, 'localhost').crear(b.valor.opciones), otraIp),
		]);
		expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
		expect((db().prepare('SELECT COUNT(*) AS n FROM usuarios').get() as { n: number }).n).toBe(1);
	});

	it('un link vencido, anulado o inventado da el mismo mensaje', async () => {
		const vencida = crearInvitacion('editor', '', -1, null);
		const anulada = crearInvitacion('editor', '', 3600, null);
		anularInvitacion(anulada.id);
		for (const token of [vencida.token, anulada.token, 'A'.repeat(43), 'corto', 42]) {
			expect(await empezarInvitacionConLlave(token, 'Alguien', desde)).toEqual({ ok: false, error: LINK_INVALIDO });
		}
	});

	it('una llave de otro origen o de otro dominio no se acepta', async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		const r = await empezarInvitacionConLlave(token, 'Ana', desde);
		if (!r.ok) throw new Error();
		const falsa = new Llavero('https://hermesf-ar.example', 'localhost').crear(r.valor.opciones);
		expect((await terminarInvitacionConLlave(r.valor.desafio, falsa, desde)).ok).toBe(false);
		expect(invitacionVigente(token)).not.toBeNull();
	});

	it('el nombre se valida', async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		expect((await empezarInvitacionConLlave(token, ' ', desde)).ok).toBe(false);
		expect((await empezarInvitacionConLlave(token, '<script>', desde)).ok).toBe(false);
	});
});

describe('entrar con una llave', () => {
	it('anda, y el desafío no sirve dos veces', async () => {
		const { usuario, llavero } = await cuentaConLlave('admin', 'Hermes Fernández');
		const { opciones, desafio } = await empezarIngresoConLlave();
		const respuesta = llavero.firmar(opciones);
		const r = await ingresarConLlave(respuesta, desafio, desde);
		expect(r.ok && r.valor.id).toBe(usuario.id);
		expect((await ingresarConLlave(respuesta, desafio, desde)).ok).toBe(false);
	});

	it('rechaza un contador que vuelve atrás (una llave clonada)', async () => {
		const { llavero } = await cuentaConLlave('editor');
		let o = await empezarIngresoConLlave();
		expect((await ingresarConLlave(llavero.firmar(o.opciones, undefined, { contador: 10 }), o.desafio, desde)).ok).toBe(true);
		o = await empezarIngresoConLlave();
		expect((await ingresarConLlave(llavero.firmar(o.opciones, undefined, { contador: 5 }), o.desafio, desde)).ok).toBe(false);
	});

	it('rechaza otro origen y a una persona sin acceso', async () => {
		const admin = await cuentaConLlave('admin', 'Hermes');
		const editor = await cuentaConLlave('editor', 'Lucía');
		let o = await empezarIngresoConLlave();
		expect((await ingresarConLlave(editor.llavero.firmar(o.opciones, undefined, { origen: 'https://malo.example' }), o.desafio, desde)).ok).toBe(false);
		expect(desactivarUsuario(editor.usuario.id, admin.usuario).ok).toBe(true);
		o = await empezarIngresoConLlave();
		expect((await ingresarConLlave(editor.llavero.firmar(o.opciones), o.desafio, desde)).ok).toBe(false);
	});

	it('reautenticarse solo vale con una llave propia', async () => {
		const admin = await cuentaConLlave('admin', 'Hermes');
		const editor = await cuentaConLlave('editor', 'Lucía');
		const o = await empezarReautenticacion(admin.usuario);
		expect(o.opciones.allowCredentials).toHaveLength(1);
		expect((await reautenticarConLlave(admin.usuario, editor.llavero.firmar(o.opciones), o.desafio, desde)).ok).toBe(false);
		const o2 = await empezarReautenticacion(admin.usuario);
		expect((await reautenticarConLlave(admin.usuario, admin.llavero.firmar(o2.opciones), o2.desafio, desde)).ok).toBe(true);
	});
});

describe('el respaldo: contraseña, código y recuperación', () => {
	const cuentaConClave = async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		const r = await empezarInvitacionConClave(token, 'Martín Gómez', 'una frase larga de prueba', desde);
		if (!r.ok) throw new Error(r.error);
		const malo = await terminarInvitacionConClave(r.valor.paso, '000000', desde);
		expect(malo.ok).toBe(false);
		expect(malo.reintento?.qrSvg).toContain('<svg');
		const fin = await terminarInvitacionConClave(malo.reintento!.paso, codigoDe(r.valor.secretoLegible, 'Martín Gómez'), desde);
		if (!fin.ok) throw new Error(fin.error);
		return { ...fin.valor, secreto: r.valor.secretoLegible };
	};

	it('crea la cuenta con diez códigos de recuperación', async () => {
		const c = await cuentaConClave();
		expect(c.usuario.usuario).toBe('martin-gomez');
		expect(c.codigos).toHaveLength(10);
		expect(new Set(c.codigos).size).toBe(10);
	});

	it('entra con contraseña y código, y el mismo código no sirve dos veces', async () => {
		const c = await cuentaConClave();
		expect((await ingresarConClave('martin-gomez', 'otra clave cualquiera', desde)).ok).toBe(false);
		const p = await ingresarConClave('Martin-Gomez', 'una frase larga de prueba', desde);
		if (!p.ok) throw new Error(p.error);
		const codigo = codigoDe(c.secreto, 'martin-gomez');
		expect(terminarIngresoConClave(p.valor.segundoPaso, codigo, desde).ok).toBe(true);
		const p2 = await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde);
		if (!p2.ok) throw new Error(p2.error);
		expect(terminarIngresoConClave(p2.valor.segundoPaso, codigo, desde).ok).toBe(false);
	});

	it('un código de recuperación sirve una sola vez', async () => {
		const c = await cuentaConClave();
		const p = await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde);
		if (!p.ok) throw new Error();
		expect(terminarIngresoConClave(p.valor.segundoPaso, c.codigos[3].toUpperCase(), desde).ok).toBe(true);
		const p2 = await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde);
		if (!p2.ok) throw new Error();
		expect(terminarIngresoConClave(p2.valor.segundoPaso, c.codigos[3], desde).ok).toBe(false);
	});

	it('el paso del código no sirve dos veces ni vencido', async () => {
		const c = await cuentaConClave();
		const p = await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde);
		if (!p.ok) throw new Error();
		expect(terminarIngresoConClave(p.valor.segundoPaso, '123456', desde).ok).toBe(false);
		expect(terminarIngresoConClave(p.valor.segundoPaso, codigoDe(c.secreto, 'x'), desde).ok).toBe(false);
	});

	it('frena después de cinco contraseñas mal, aunque la sexta esté bien', async () => {
		await cuentaConClave();
		for (let i = 0; i < 5; i++) expect((await ingresarConClave('martin-gomez', `mal ${i} clave larga`, otraIp)).ok).toBe(false);
		const r = await ingresarConClave('martin-gomez', 'una frase larga de prueba', otraIp);
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toMatch(/demasiados intentos/);
		// El freno es por red: desde la suya, la persona entra igual.
		expect((await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde)).ok).toBe(true);
		// Con fallos desde muchas redes ajenas (un atacante repartido), la persona sigue entrando desde la suya.
		for (let i = 1; i <= 40; i++) expect((await ingresarConClave('martin-gomez', 'mal otra vez clave', { ip: `192.0.2.${i}`, agente: 'x' })).ok).toBe(false);
		expect((await ingresarConClave('martin-gomez', 'una frase larga de prueba', desde)).ok).toBe(true);
	});

	it('en IPv6 cuenta la red /64 entera, no cada dirección', async () => {
		await cuentaConClave();
		for (let i = 1; i <= 5; i++) expect((await ingresarConClave('martin-gomez', `mal ${i} clave larga`, { ip: `2001:db8:1:2::${i}`, agente: 'x' })).ok).toBe(false);
		const r = await ingresarConClave('martin-gomez', 'una frase larga de prueba', { ip: '2001:db8:1:2:ffff::9', agente: 'x' });
		expect(!r.ok && r.error).toMatch(/demasiados intentos/);
	});

	it('valida la contraseña', () => {
		expect(validarClave('corta', 'x').ok).toBe(false);
		expect(validarClave('aaaaaaaaaaaaaaa', 'x').ok).toBe(false);
		expect(validarClave('soy lucia-martinez y listo', 'lucia-martinez').ok).toBe(false);
		expect(validarClave('caballo correcto pila grapa', 'lucia').ok).toBe(true);
	});
});

describe('lo que encontró la revisión de seguridad', () => {
	it('una ráfaga de contraseñas simultáneas no pasa entera el límite', async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		const r = await empezarInvitacionConClave(token, 'Martín Gómez', 'una frase larga de prueba', desde);
		if (!r.ok) throw new Error();
		await terminarInvitacionConClave(r.valor.paso, codigoDe(r.valor.secretoLegible, 'x'), desde);
		const rafaga = await Promise.all(Array.from({ length: 8 }, (_, i) => ingresarConClave('martin-gomez', `mal ${i} clave larga`, otraIp)));
		const procesados = rafaga.filter((x) => !x.ok && !/Esperá/.test(x.error)).length;
		expect(procesados).toBeLessThanOrEqual(2);
	});

	it('los datos de un alta a medio hacer se guardan cifrados', async () => {
		const { token } = crearInvitacion('editor', '', 3600, null);
		const r = await empezarInvitacionConClave(token, 'Ana', 'una frase larga de prueba', desde);
		if (!r.ok) throw new Error();
		const crudo = (db().prepare("SELECT datos FROM desafios WHERE tipo = 'alta-clave'").get() as { datos: string }).datos;
		expect(crudo).not.toContain(r.valor.secretoLegible.replace(/\s/g, ''));
		expect(crudo).not.toContain(token);
		expect(crudo).not.toContain('argon2');
	});

	it('al quitarle el acceso a un admin, sus invitaciones sin usar dejan de servir', async () => {
		const admin = await cuentaConLlave('admin', 'Hermes');
		const otro = await cuentaConLlave('admin', 'Otra Admin');
		const { token } = crearInvitacion('editor', 'de la otra admin', 3600, otro.usuario.id);
		expect(invitacionVigente(token)).not.toBeNull();
		expect(desactivarUsuario(otro.usuario.id, admin.usuario).ok).toBe(true);
		expect(invitacionVigente(token)).toBeNull();
	});

	it('abrir un link de invitación viejo no cuenta como intento fallido', async () => {
		// La página registra 'info'; acá se comprueba que el freno por IP solo cuenta los fallos.
		for (let i = 0; i < 6; i++) db().prepare("INSERT INTO accesos (evento, resultado, ip) VALUES ('invitacion-invalida', 'info', ?)").run(desde.ip);
		const { token } = crearInvitacion('editor', '', 3600, null);
		expect((await empezarInvitacionConLlave(token, 'Alguien', desde)).ok).toBe(true);
	});
});

describe('sesiones y cuentas', () => {
	it('una sesión deja de valer al quitarle el acceso a la persona', async () => {
		const admin = await cuentaConLlave('admin', 'Hermes');
		const editor = await cuentaConLlave('editor', 'Lucía');
		const { id } = crearSesion(editor.usuario.id, desde);
		expect(leerSesion(id)?.usuario.rol).toBe('editor');
		desactivarUsuario(editor.usuario.id, admin.usuario);
		expect(leerSesion(id)).toBeNull();
	});

	it('una sesión vencida o sin uso hace 14 días no vale', async () => {
		const { usuario } = await cuentaConLlave('editor');
		const a = crearSesion(usuario.id, desde);
		const b = crearSesion(usuario.id, desde);
		db().prepare("UPDATE sesiones SET vence_en = '2000-01-01T00:00:00.000Z' WHERE usuario_id = ? AND rowid = (SELECT MIN(rowid) FROM sesiones)").run(usuario.id);
		db().prepare("UPDATE sesiones SET usada_en = ? WHERE rowid = (SELECT MAX(rowid) FROM sesiones)").run(new Date(Date.now() - 15 * 86400 * 1000).toISOString());
		expect(leerSesion(a.id)).toBeNull();
		expect(leerSesion(b.id)).toBeNull();
		expect(leerSesion('cualquier-cosa')).toBeNull();
	});

	it('cerrar las otras sesiones deja solo la actual', async () => {
		const { usuario } = await cuentaConLlave('editor');
		const actual = crearSesion(usuario.id, desde);
		const otra = crearSesion(usuario.id, otraIp);
		const s = leerSesion(actual.id)!;
		expect(cerrarOtrasSesiones(usuario.id, s.sesion.hash)).toBe(1);
		expect(leerSesion(otra.id)).toBeNull();
		expect(leerSesion(actual.id)).not.toBeNull();
	});

	it('no se puede quitar el acceso al último admin ni a uno mismo', async () => {
		const admin = await cuentaConLlave('admin', 'Hermes');
		const editor = await cuentaConLlave('editor', 'Lucía');
		expect(desactivarUsuario(admin.usuario.id, admin.usuario).ok).toBe(false);
		const segundo = await cuentaConLlave('admin', 'Otra Admin');
		expect(desactivarUsuario(admin.usuario.id, segundo.usuario).ok).toBe(true);
		expect(desactivarUsuario(segundo.usuario.id, editor.usuario as UsuarioActivo).ok).toBe(false);
	});

	it('no se puede borrar la única forma de entrar', async () => {
		const { usuario } = await cuentaConLlave('editor');
		const llave = db().prepare('SELECT id FROM llaves WHERE usuario_id = ?').get(usuario.id) as { id: string };
		expect(metodosRestantes(usuario.id, llave.id)).toBe(0);
		expect(borrarLlave(usuario.id + 1, llave.id)).toBe(false);
	});
});
