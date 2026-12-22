/**
 * Los permisos y las protecciones, contra el servidor compilado (dist/) en modo producción: lo que importa es lo que
 * responde el servidor, no lo que muestran los botones. Corre `npm run build` antes (lo hace `npm run test:todo`).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { abrirBase, usarBase, db } from '../src/lib/db.ts';
import { crearSesion } from '../src/lib/acceso/sesiones.ts';
import { crearUsuario, nuevoIdWebauthn } from '../src/lib/acceso/usuarios.ts';
import { cifrarSecreto, hashClave, nuevoSecretoTotp } from '../src/lib/acceso/respaldo.ts';
import * as OTPAuth from 'otpauth';

const BASE = 'http://localhost:4399';
const COOKIE = '__Host-hf_sesion';
let servidor: ChildProcess;
let admin: { cookie: string; token: string };
let editor: { cookie: string; token: string };
const desde = { ip: '127.0.0.1', agente: 'pruebas' };

const sesionDe = (usuarioId: number) => {
	const { id } = crearSesion(usuarioId, desde);
	const token = (db().prepare('SELECT token_formularios AS t FROM sesiones ORDER BY rowid DESC LIMIT 1').get() as { t: string }).t;
	return { cookie: `${COOKIE}=${id}`, token };
};

const pedir = (ruta: string, init: RequestInit & { como?: { cookie: string } } = {}) =>
	fetch(BASE + ruta, { redirect: 'manual', ...init, headers: { ...(init.como ? { Cookie: init.como.cookie } : {}), ...(init.headers || {}) } });

const formulario = (datos: Record<string, string>) => ({
	method: 'POST',
	body: new URLSearchParams(datos).toString(),
	headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE },
});

beforeAll(async () => {
	if (!existsSync('dist/server/entry.mjs')) throw new Error('Falta compilar: npm run build');
	usarBase(abrirBase());
	const b = db();
	b.exec("DELETE FROM sesiones; DELETE FROM prestamos; DELETE FROM libros; DELETE FROM invitaciones; DELETE FROM llaves; DELETE FROM usuarios;");
	const libro = b.prepare("INSERT INTO libros (titulo, autor, editorial, anio, pais) VALUES ('Rayuela', 'Cortázar, J.', 'Sudamericana', 1963, 'Argentina')").run().lastInsertRowid;
	b.prepare("INSERT INTO prestamos (libro_id, a_quien, desde) VALUES (?, 'NombreSecretoDePrueba', '2026-11-01')").run(libro);
	b.prepare("INSERT OR IGNORE INTO redirecciones (desde, hacia) VALUES ('/pages/cv.html', '/cv')").run();
	const h = crearUsuario({ nombre: 'Hermes Prueba', rol: 'admin', invitadoPor: null, idWebauthn: nuevoIdWebauthn() });
	const l = crearUsuario({ nombre: 'Lucía Prueba', rol: 'editor', invitadoPor: h.id, idWebauthn: nuevoIdWebauthn() });
	admin = sesionDe(h.id);
	editor = sesionDe(l.id);

	servidor = spawn(process.execPath, ['dist/server/entry.mjs'], {
		env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '4399' },
		stdio: 'ignore',
	});
	for (let i = 0; i < 50; i++) {
		try { await fetch(BASE + '/cv'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
	}
	throw new Error('El servidor no arrancó');
});

afterAll(() => { servidor?.kill(); });

describe('lo privado pide haber entrado', () => {
	it('el panel manda a ingresar, y la API privada contesta 401', async () => {
		const r = await pedir('/panel/personas');
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toBe('/ingresar?volver=%2Fpanel%2Fpersonas');
		expect((await pedir('/api/privada/llaves', { method: 'POST', headers: { Origin: BASE } })).status).toBe(401);
	});

	it('una cookie inventada no abre nada', async () => {
		expect((await pedir('/panel', { como: { cookie: `${COOKIE}=inventada` } })).status).toBe(303);
	});
});

describe('un editor no puede lo que no le toca', () => {
	it('entra al panel, pero no a Personas', async () => {
		expect((await pedir('/panel', { como: editor })).status).toBe(200);
		expect((await pedir('/panel/personas', { como: editor })).status).toBe(403);
	});

	it('no puede generar invitaciones aunque arme el pedido a mano', async () => {
		const antes = (db().prepare('SELECT COUNT(*) AS n FROM invitaciones').get() as { n: number }).n;
		const r = await pedir('/panel/personas', { ...formulario({ _token: editor.token, accion: 'invitar', rol: 'admin', vence: '30d' }), como: editor });
		expect(r.status).toBe(403);
		expect((db().prepare('SELECT COUNT(*) AS n FROM invitaciones').get() as { n: number }).n).toBe(antes);
	});

	it('no ve el registro de accesos', async () => {
		const html = await (await pedir('/panel/seguridad', { como: editor })).text();
		expect(html).not.toContain('Registro de accesos');
	});
});

describe('el admin y las protecciones de los formularios', () => {
	it('genera una invitación de editor y ve el link una vez', async () => {
		const r = await pedir('/panel/personas', { ...formulario({ _token: admin.token, accion: 'invitar', rol: 'editor', vence: '7d', nota: 'prueba' }), como: admin });
		expect(r.status).toBe(200);
		expect(await r.text()).toMatch(/http:\/\/localhost:4399\/invitacion\/[A-Za-z0-9_-]{43}/);
		const otra = await (await pedir('/panel/personas', { como: admin })).text();
		expect(otra).not.toMatch(/\/invitacion\/[A-Za-z0-9_-]{43}/);
	});

	it('sin el token del formulario, no', async () => {
		const r = await pedir('/panel/personas', { ...formulario({ accion: 'invitar', rol: 'editor', vence: '7d' }), como: admin });
		expect(r.status).toBe(403);
	});

	it('desde otro origen, no', async () => {
		const f = formulario({ _token: admin.token, accion: 'invitar', rol: 'editor', vence: '7d' });
		const r = await pedir('/panel/personas', { ...f, headers: { ...f.headers, Origin: 'https://malo.example' }, como: admin });
		expect(r.status).toBe(403);
	});

	it('invitar a otro admin pide reautenticarse', async () => {
		db().prepare("UPDATE sesiones SET reautenticada_en = '2000-01-01T00:00:00.000Z'").run();
		const r = await pedir('/panel/personas', { ...formulario({ _token: admin.token, accion: 'invitar', rol: 'admin', vence: '24h' }), como: admin });
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toMatch(/^\/panel\/reautenticar\?volver=/);
	});

	it('la API de llaves pide el token en la cabecera', async () => {
		const r = await pedir('/api/privada/llaves', { method: 'POST', body: '{}', headers: { Origin: BASE, 'Content-Type': 'application/json' }, como: admin });
		expect(r.status).toBe(403);
		const bien = await pedir('/api/privada/llaves', { method: 'POST', body: '{}', headers: { Origin: BASE, 'Content-Type': 'application/json', 'X-Token': admin.token }, como: admin });
		expect(bien.status).toBe(200);
		expect((await bien.json()).opciones.authenticatorSelection.userVerification).toBe('required');
	});

	it('salir sin el token no cierra la sesión', async () => {
		await pedir('/salir', { ...formulario({}), como: editor });
		expect((await pedir('/panel', { como: editor })).status).toBe(200);
	});
});

describe('lo público', () => {
	it('nunca muestra a quién se prestó un libro', async () => {
		const id = (db().prepare('SELECT id FROM libros LIMIT 1').get() as { id: number }).id;
		for (const ruta of ['/vbiblioteca', '/vbiblioteca?modo=lista', `/vbiblioteca/${id}`]) {
			const html = await (await pedir(ruta)).text();
			expect(html).toContain('Rayuela');
			expect(html).toContain('Prestado');
			expect(html).not.toContain('NombreSecretoDePrueba');
		}
	});

	it('lleva las cabeceras de seguridad y la CSP estricta', async () => {
		const r = await pedir('/');
		expect(r.headers.get('content-security-policy')).toContain("script-src 'self'");
		expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
		expect(r.headers.get('x-frame-options')).toBe('DENY');
		expect(r.headers.get('strict-transport-security')).toContain('max-age=');
	});

	it('responde 304 con el ETag y no guarda en caché lo privado', async () => {
		const r = await pedir('/cv');
		const etag = r.headers.get('etag')!;
		expect((await pedir('/cv', { headers: { 'If-None-Match': etag } })).status).toBe(304);
		expect((await pedir('/panel', { como: admin })).headers.get('cache-control')).toBe('no-store');
	});

	it('redirige las direcciones del sitio viejo', async () => {
		const r = await pedir('/pages/cv.html');
		expect(r.status).toBe(301);
		expect(r.headers.get('location')).toBe('/cv');
	});

});

describe('entrar y salir por HTTP, con contraseña y código', () => {
	it('abre la sesión con una cookie HttpOnly, Secure y SameSite, y salir la borra', async () => {
		const secreto = nuevoSecretoTotp();
		const u = crearUsuario({ nombre: 'Martín Prueba', rol: 'editor', invitadoPor: null, idWebauthn: nuevoIdWebauthn(), hashClave: await hashClave('una frase larga de prueba'), totpCifrado: cifrarSecreto(secreto) });
		const paso1 = await pedir('/ingresar', formulario({ accion: 'clave', usuario: u.usuario, clave: 'una frase larga de prueba' }));
		const paso = (await paso1.text()).match(/name="paso" value="([^"]+)"/)?.[1];
		expect(paso).toBeTruthy();
		const codigo = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secreto), digits: 6, period: 30 }).generate();
		const r = await pedir('/ingresar', formulario({ accion: 'codigo', paso: paso!, codigo, volver: '/panel/seguridad' }));
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toBe('/panel/seguridad');
		const cookie = r.headers.get('set-cookie') || '';
		expect(cookie).toMatch(new RegExp(`^${COOKIE}=[A-Za-z0-9_-]{43};`));
		expect(cookie).toMatch(/HttpOnly/i);
		expect(cookie).toMatch(/Secure/i);
		expect(cookie).toMatch(/SameSite=Lax/i);
		const sesion = { cookie: cookie.split(';')[0] };
		expect((await pedir('/panel', { como: sesion })).status).toBe(200);

		const token = (await (await pedir('/panel', { como: sesion })).text()).match(/name="_token" value="([^"]+)"/)?.[1];
		const salida = await pedir('/salir', { ...formulario({ _token: token! }), como: sesion });
		expect(salida.headers.get('set-cookie')).toMatch(/Secure/i);
		expect((await pedir('/panel', { como: sesion })).status).toBe(303);
	});

	it('un volver hacia otro sitio se ignora', async () => {
		const r = await pedir('/ingresar?volver=//malo.example/x', { como: admin });
		expect(r.headers.get('location')).toBe('/panel');
	});
});
