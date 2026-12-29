/**
 * La vBiblioteca en su subdominio (HERMESFAR_VBIBLIO_HOST), contra el servidor compilado en modo producción. El
 * subdominio se simula con la cabecera Host, como la pasa Caddy. Corre `npm run build` antes.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBase, db, usarBase } from '../src/lib/db.ts';
import { crearSesion } from '../src/lib/acceso/sesiones.ts';
import { crearUsuario, nuevoIdWebauthn } from '../src/lib/acceso/usuarios.ts';

const PUERTO = 4397;
const PRINCIPAL = `localhost:${PUERTO}`;
const VIBLIO = `viblio.localhost:${PUERTO}`;
// Una base propia: las otras pruebas del servidor corren a la vez sobre la suya.
const datos = mkdtempSync(join(tmpdir(), 'hermesfar-viblio-'));
let servidor: ChildProcess;
let libroId = 0;
let cookieAdmin = '';

type Respuesta = { estado: number; cabeceras: Record<string, string | string[] | undefined>; cuerpo: string };

/** Un pedido a 127.0.0.1 con la cabecera Host que se quiera (fetch no deja cambiarla). */
const pedir = (host: string, ruta: string, opciones: { metodo?: string; cookie?: string } = {}): Promise<Respuesta> =>
	new Promise((resolver, rechazar) => {
		const r = request({ host: '127.0.0.1', port: PUERTO, path: ruta, method: opciones.metodo || 'GET', headers: { Host: host, ...(opciones.cookie ? { Cookie: opciones.cookie } : {}), ...(opciones.metodo === 'POST' ? { 'Content-Length': '0', Origin: `http://${host}` } : {}) } }, (res) => {
			let cuerpo = '';
			res.setEncoding('utf8');
			res.on('data', (c) => { cuerpo += c; });
			res.on('end', () => resolver({ estado: res.statusCode || 0, cabeceras: res.headers, cuerpo }));
		});
		r.on('error', rechazar);
		r.end();
	});

beforeAll(async () => {
	if (!existsSync('dist/server/entry.mjs')) throw new Error('Falta compilar: npm run build');
	usarBase(abrirBase(join(datos, 'hermesfar.db')));
	const b = db();
	libroId = Number(b.prepare("INSERT INTO libros (titulo, autor, editorial, anio, pais) VALUES ('Rayuela', 'Cortázar, J.', 'Sudamericana', 1963, 'Argentina')").run().lastInsertRowid);
	b.prepare("INSERT INTO libros (titulo, autor, editorial, anio, pais) VALUES ('Ficciones', 'Borges, J. L.', 'Sur', 1944, 'Argentina')").run();
	b.prepare("UPDATE meta SET valor = CAST(valor AS INTEGER) + 1 WHERE clave = 'version_contenido'").run();
	const admin = crearUsuario({ nombre: 'Hermes Prueba', rol: 'admin', invitadoPor: null, idWebauthn: nuevoIdWebauthn() }).id;
	cookieAdmin = `__Host-hf_sesion=${crearSesion(admin, { ip: '127.0.0.1', agente: 'pruebas' }).id}`;

	servidor = spawn(process.execPath, ['dist/server/entry.mjs'], {
		env: {
			...process.env,
			NODE_ENV: 'production',
			HOST: '127.0.0.1',
			PORT: String(PUERTO),
			HERMESFAR_DATOS: datos,
			HERMESFAR_ORIGEN: `http://${PRINCIPAL}`,
			HERMESFAR_VBIBLIO_HOST: VIBLIO,
			HERMESFAR_DETRAS_DE_PROXY: '1',
		},
		stdio: 'ignore',
	});
	for (let i = 0; i < 50; i++) {
		try { await pedir(PRINCIPAL, '/cv'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
	}
	throw new Error('El servidor no arrancó');
});

afterAll(() => {
	servidor?.kill();
	rmSync(datos, { recursive: true, force: true });
});

describe('la vBiblioteca en su subdominio', () => {
	it('se ve en la raíz del subdominio, y un libro en /<id>', async () => {
		const portada = await pedir(VIBLIO, '/');
		expect(portada.estado).toBe(200);
		expect(portada.cuerpo).toContain('Rayuela');
		expect(portada.cuerpo).toContain(`href="http://${VIBLIO}/${libroId}"`);
		expect(portada.cuerpo).toContain(`<link rel="canonical" href="http://${VIBLIO}/"`);
		const libro = await pedir(VIBLIO, `/${libroId}`);
		expect(libro.estado).toBe(200);
		expect(libro.cuerpo).toContain('Rayuela');
		expect(libro.cuerpo).toContain(`<link rel="canonical" href="http://${VIBLIO}/${libroId}"`);
		expect((await pedir(VIBLIO, '/999999')).estado).toBe(404);
	});

	it('los filtros y el orden funcionan en el subdominio, con sus enlaces ahí', async () => {
		const lista = await pedir(VIBLIO, '/?modo=lista&orden=titulo&dir=desc');
		expect(lista.estado).toBe(200);
		expect(lista.cuerpo.indexOf('Rayuela')).toBeLessThan(lista.cuerpo.indexOf('Ficciones'));
		expect(lista.cuerpo).toContain(`action="http://${VIBLIO}/"`);
		expect(lista.cuerpo).toMatch(new RegExp(`href="http://${VIBLIO}/\\?modo=lista&amp;orden=titulo"`));
	});

	it('los enlaces al resto del sitio van al dominio principal', async () => {
		const { cuerpo } = await pedir(VIBLIO, '/');
		expect(cuerpo).toContain(`href="http://${PRINCIPAL}/cv"`);
		expect(cuerpo).toContain(`href="http://${PRINCIPAL}/ingresar"`);
		expect(cuerpo).toContain(`class="marca" href="http://${PRINCIPAL}/"`);
		expect(cuerpo).toContain('data-dominio-tema=');
	});

	it('hermesf.ar/vbiblioteca redirige al subdominio con un 301, con el libro y los filtros', async () => {
		const portada = await pedir(PRINCIPAL, '/vbiblioteca');
		expect(portada.estado).toBe(301);
		expect(portada.cabeceras.location).toBe(`http://${VIBLIO}/`);
		const libro = await pedir(PRINCIPAL, `/vbiblioteca/${libroId}?x=1`);
		expect(libro.cabeceras.location).toBe(`http://${VIBLIO}/${libroId}?x=1`);
		const filtros = await pedir(PRINCIPAL, '/vbiblioteca?pais=Argentina');
		expect(filtros.cabeceras.location).toBe(`http://${VIBLIO}/?pais=Argentina`);
	});

	it('la dirección canónica sale del origen del entorno, no del que había al compilar', async () => {
		const { cuerpo } = await pedir(PRINCIPAL, '/cv');
		expect(cuerpo).toContain(`<link rel="canonical" href="http://${PRINCIPAL}/cv"`);
	});

	it('las redirecciones al subdominio llevan las cabeceras de seguridad', async () => {
		const r = await pedir(PRINCIPAL, '/vbiblioteca');
		expect(r.estado).toBe(301);
		expect(r.cabeceras['x-content-type-options']).toBe('nosniff');
		expect(r.cabeceras['x-frame-options']).toBe('DENY');
	});

	it('el inicio del sitio enlaza la vBiblioteca en el subdominio', async () => {
		const { cuerpo } = await pedir(PRINCIPAL, '/');
		expect(cuerpo).toContain(`href="http://${VIBLIO}/"`);
		expect(cuerpo).not.toContain('href="/vbiblioteca');
	});

	it('en el subdominio, lo que no es la vBiblioteca redirige al sitio principal', async () => {
		for (const ruta of ['/cv', '/panel', '/ingresar', '/escritos?x=1']) {
			const r = await pedir(VIBLIO, ruta);
			expect(r.estado).toBe(301);
			expect(r.cabeceras.location).toBe(`http://${PRINCIPAL}${ruta}`);
		}
		const vieja = await pedir(VIBLIO, `/vbiblioteca/${libroId}`);
		expect(vieja.estado).toBe(301);
		expect(vieja.cabeceras.location).toBe(`/${libroId}`);
	});

	it('el subdominio es de solo lectura y no ve la sesión de hermesf.ar', async () => {
		// Lo rechaza el control de origen de Astro (403) o el subdominio mismo (405): nunca llega a una página.
		expect([403, 405]).toContain((await pedir(VIBLIO, '/', { metodo: 'POST' })).estado);
		// Aun si el navegador mandara la cookie (no la manda: es __Host-), la página es la pública, sin «Panel».
		const { cuerpo } = await pedir(VIBLIO, '/', { cookie: cookieAdmin });
		expect(cuerpo).not.toContain('>Panel<');
	});

	it('el subdominio lleva las mismas cabeceras de seguridad', async () => {
		const { cabeceras } = await pedir(VIBLIO, '/');
		expect(String(cabeceras['content-security-policy'])).toContain("default-src 'self'");
		expect(cabeceras['x-frame-options']).toBe('DENY');
	});

	it('el panel enlaza la ficha en el subdominio', async () => {
		const { cuerpo } = await pedir(PRINCIPAL, `/panel/biblioteca/${libroId}`, { cookie: cookieAdmin });
		expect(cuerpo).toContain(`href="http://${VIBLIO}/${libroId}">Ver en el sitio`);
	});
});
