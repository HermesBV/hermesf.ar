/**
 * Los permisos y las protecciones, contra el servidor compilado (dist/) en modo producción: lo que importa es lo que
 * responde el servidor, no lo que muestran los botones. Corre `npm run build` antes (lo hace `npm run test:todo`).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { carpetaMedia } from '../src/lib/config.ts';
import { abrirBase, usarBase, db } from '../src/lib/db.ts';
import { crearSesion } from '../src/lib/acceso/sesiones.ts';
import { crearUsuario, nuevoIdWebauthn } from '../src/lib/acceso/usuarios.ts';
import { guardarPermisos } from '../src/lib/acceso/permisos.ts';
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
	b.exec("DELETE FROM sesiones; DELETE FROM prestamos; DELETE FROM prestatarios; DELETE FROM libros; DELETE FROM invitaciones; DELETE FROM llaves; DELETE FROM usuarios;");
	const libro = b.prepare("INSERT INTO libros (titulo, autor, editorial, anio, pais, genero, subgenero) VALUES ('Rayuela', 'Cortázar, J.', 'Sudamericana', 1963, 'Argentina', 'Literatura', 'Novela')").run().lastInsertRowid;
	b.prepare("INSERT INTO libros (titulo, autor, editorial, anio, pais, genero, subgenero) VALUES ('El capital', 'Marx, K.', 'Siglo XXI', 2016, 'Argentina', 'Economía', 'Economía política')").run();
	const persona = b.prepare("INSERT INTO prestatarios (nombre) VALUES ('NombreSecretoDePrueba')").run().lastInsertRowid;
	b.prepare("INSERT INTO prestamos (libro_id, prestatario_id, desde) VALUES (?, ?, '2026-11-01')").run(libro, persona);
	b.prepare("INSERT OR IGNORE INTO redirecciones (desde, hacia) VALUES ('/pages/cv.html', '/cv')").run();
	const h = crearUsuario({ nombre: 'Hermes Prueba', rol: 'admin', invitadoPor: null, idWebauthn: nuevoIdWebauthn() });
	const l = crearUsuario({ nombre: 'Lucía Prueba', rol: 'editor', invitadoPor: h.id, idWebauthn: nuevoIdWebauthn() });
	admin = sesionDe(h.id);
	editor = sesionDe(l.id);

	servidor = spawn(process.execPath, ['dist/server/entry.mjs'], {
		env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '4399', HERMESFAR_DETRAS_DE_PROXY: '1' },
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
		db().prepare('UPDATE sesiones SET reautenticada_en = ?').run(new Date().toISOString());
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

const multipart = (datos: Record<string, string | Blob>, nombreArchivo = 'archivo.pdf') => {
	const f = new FormData();
	for (const [k, v] of Object.entries(datos)) typeof v === 'string' ? f.append(k, v) : f.append(k, v, nombreArchivo);
	return { method: 'POST', body: f, headers: { Origin: BASE } };
};

describe('la biblioteca del panel, por rol', () => {
	it('un visitante no llega a la biblioteca del panel', async () => {
		expect((await pedir('/panel/biblioteca')).status).toBe(303);
		expect((await pedir('/panel/biblioteca', formulario({ accion: 'crear', titulo: 'Intruso' }))).status).toBe(303);
	});

	it('un editor carga un libro y se ve en el estante en la próxima visita (la caché se vacía)', async () => {
		await (await pedir('/vbiblioteca')).text(); // queda en la caché
		const r = await pedir('/panel/biblioteca', { ...formulario({ _token: editor.token, accion: 'crear', titulo: 'Los condenados de la tierra', autor: 'Fanon, F.', anio: '1961', pais: 'Francia' }), como: editor });
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toBe('/panel/biblioteca');
		expect(r.headers.get('set-cookie')).toMatch(/^__Host-hf_aviso=Agregado.*HttpOnly; SameSite=Strict; Secure$/);
		const html = await (await pedir('/vbiblioteca')).text();
		expect(html).toContain('Los condenados de la tierra');
	});

	it('un editor ve a quién se prestó; la importación del Excel ya no existe', async () => {
		expect(await (await pedir('/panel/prestamos', { como: editor })).text()).toContain('NombreSecretoDePrueba');
		expect((await pedir('/panel/biblioteca/importar', { como: admin })).status).toBe(404);
	});

	it('con Biblioteca y sin Préstamos: no ve ni cambia a quién se prestó cada libro', async () => {
		const ana = crearUsuario({ nombre: 'Ana Biblioteca', rol: 'editor', invitadoPor: null, idWebauthn: nuevoIdWebauthn() });
		guardarPermisos(ana.id, ['editarLibros'], []);
		const sesion = sesionDe(ana.id);
		const fila = db().prepare("SELECT p.id, p.libro_id, p.prestatario_id FROM prestamos p JOIN prestatarios q ON q.id = p.prestatario_id WHERE q.nombre = 'NombreSecretoDePrueba'").get() as { id: number; libro_id: number; prestatario_id: number };
		const ficha = await (await pedir(`/panel/biblioteca/${fila.libro_id}`, { como: sesion })).text();
		expect(ficha).toContain('Rayuela');
		expect(ficha).not.toContain('NombreSecretoDePrueba');
		expect(await (await pedir('/panel/biblioteca', { como: sesion })).text()).not.toContain('NombreSecretoDePrueba');
		expect((await pedir('/panel/prestamos', { como: sesion })).status).toBe(403);
		for (const accion of ['editar-prestamo', 'volvio', 'prestar']) {
			const r = await pedir(`/panel/biblioteca/${fila.libro_id}`, { ...formulario({ _token: sesion.token, accion, prestamo: String(fila.id), a_quien: 'Otro nombre', hasta: '2026-12-01' }), como: sesion });
			expect(r.status).toBe(403);
		}
		expect(db().prepare('SELECT q.nombre, p.hasta FROM prestamos p JOIN prestatarios q ON q.id = p.prestatario_id WHERE p.id = ?').get(fila.id)).toEqual({ nombre: 'NombreSecretoDePrueba', hasta: null });
		// Tampoco ve a las personas: ni su página, ni sus nombres sugeridos al cargar un libro.
		expect((await pedir(`/panel/prestamos/personas/${fila.prestatario_id}`, { como: sesion })).status).toBe(403);
		expect(await (await pedir('/panel', { como: sesion })).text()).not.toContain('NombreSecretoDePrueba');
	});
});

describe('las personas de los préstamos', () => {
	it('prestar a alguien nuevo crea la persona, y su página muestra el historial', async () => {
		const id = (db().prepare("SELECT id FROM libros WHERE titulo = 'El capital'").get() as { id: number }).id;
		const ficha = await (await pedir(`/panel/biblioteca/${id}`, { como: editor })).text();
		expect(ficha).toMatch(/<datalist id="prestatarios">.*NombreSecretoDePrueba/s);
		let r = await pedir(`/panel/biblioteca/${id}`, { ...formulario({ _token: editor.token, accion: 'prestar', a_quien: '  Persona   Nueva ', desde: '2026-12-01' }), como: editor });
		expect(r.status).toBe(303);
		const persona = db().prepare("SELECT id FROM prestatarios WHERE nombre = 'Persona Nueva'").get() as { id: number };
		expect(persona).toBeTruthy();
		const prestamo = (db().prepare('SELECT id FROM prestamos WHERE libro_id = ? AND hasta IS NULL').get(id) as { id: number }).id;
		r = await pedir(`/panel/biblioteca/${id}`, { ...formulario({ _token: editor.token, accion: 'volvio', prestamo: String(prestamo), hasta: '2026-12-20' }), como: editor });
		expect(r.status).toBe(303);
		// Otra vez, con el mismo nombre en minúsculas: es la misma persona.
		r = await pedir(`/panel/biblioteca/${id}`, { ...formulario({ _token: editor.token, accion: 'prestar', a_quien: 'persona nueva', desde: '2026-12-28' }), como: editor });
		expect(r.status).toBe(303);
		expect((db().prepare('SELECT COUNT(*) AS n FROM prestatarios').get() as { n: number }).n).toBe(2);
		const pagina = await (await pedir(`/panel/prestamos/personas/${persona.id}`, { como: editor })).text();
		expect(pagina).toContain('El capital');
		expect(pagina).toContain('volvió el 20 dic 2026');
		expect(pagina).toContain('Tiene 1 libro ahora');
		expect(await (await pedir('/panel/prestamos', { como: editor })).text()).toContain(`/panel/prestamos/personas/${persona.id}`);
		expect((await pedir(`/panel/prestamos/personas/${persona.id}`)).status).toBe(303);
	});
});

describe('el género de los libros', () => {
	it('la vBiblioteca filtra por género y la ficha lo muestra', async () => {
		const html = await (await pedir('/vbiblioteca?genero=Econom%C3%ADa&modo=lista')).text();
		expect(html).toContain('El capital');
		expect(html).not.toContain('Rayuela');
		expect(html).toContain('Todos los géneros');
		const id = (db().prepare("SELECT id FROM libros WHERE titulo = 'El capital'").get() as { id: number }).id;
		const ficha = await (await pedir(`/vbiblioteca/${id}`)).text();
		expect(ficha).toContain('<dt>Género</dt>');
		expect(ficha).toContain('Economía política');
		// Un género que no está en la lista se ignora.
		expect(await (await pedir('/vbiblioteca?genero=Inventado&modo=lista')).text()).toContain('Rayuela');
	});

	it('el panel guarda el género solo si el subgénero es de ese género, y sin género queda en NULL', async () => {
		const id = (db().prepare("SELECT id FROM libros WHERE titulo = 'Rayuela'").get() as { id: number }).id;
		const datos = { _token: editor.token, accion: 'editar', titulo: 'Rayuela', autor: 'Cortázar, J.', editorial: 'Sudamericana', anio: '1963', pais: 'Argentina' };
		const mal = await (await pedir(`/panel/biblioteca/${id}`, { ...formulario({ ...datos, genero: 'Literatura', subgenero: 'Macroeconomía' }), como: editor })).text();
		expect(mal).toContain('no es un subgénero de Literatura');
		// Al cargar uno nuevo, lo escrito no se pierde.
		const nuevo = await (await pedir('/panel/biblioteca', { ...formulario({ _token: editor.token, accion: 'crear', titulo: 'Un título que no se pierde', genero: 'Economía', subgenero: 'Novela' }), como: editor })).text();
		expect(nuevo).toContain('no es un subgénero de Economía');
		expect(nuevo).toContain('value="Un título que no se pierde"');
		const r = await pedir(`/panel/biblioteca/${id}`, { ...formulario({ ...datos, genero: 'Literatura', subgenero: 'Novela', subgenero2: 'Fantástico y terror' }), como: editor });
		expect(r.status).toBe(303);
		expect(db().prepare('SELECT genero, subgenero, subgenero2 FROM libros WHERE id = ?').get(id)).toEqual({ genero: 'Literatura', subgenero: 'Novela', subgenero2: 'Fantástico y terror' });
		expect((await pedir(`/panel/biblioteca/${id}`, { ...formulario({ ...datos, genero: '' }), como: editor })).status).toBe(303);
		expect(db().prepare('SELECT genero, subgenero, subgenero2 FROM libros WHERE id = ?').get(id)).toEqual({ genero: null, subgenero: null, subgenero2: null });
	});
});

describe('la edición del contenido, solo para el admin', () => {
	it('un editor no puede editar textos, ajustes, el CV, los escritos ni subir imágenes', async () => {
		for (const ruta of ['/panel/contenido', '/panel/contenido/inicio', '/panel/cv', '/panel/escritos', '/panel/archivos']) {
			expect((await pedir(ruta, { como: editor })).status, ruta).toBe(403);
		}
		const antes = (db().prepare("SELECT COUNT(*) AS n FROM paginas_versiones").get() as { n: number }).n;
		expect((await pedir('/panel/contenido/inicio', { ...formulario({ _token: editor.token, accion: 'guardar', titulo: 'Hackeado', cuerpo: 'x' }), como: editor })).status).toBe(403);
		expect((await pedir('/panel/contenido', { ...formulario({ _token: editor.token, accion: 'ajustes', correo: 'malo@ejemplo.com' }), como: editor })).status).toBe(403);
		expect((db().prepare("SELECT COUNT(*) AS n FROM paginas_versiones").get() as { n: number }).n).toBe(antes);
		const vista = await pedir('/api/privada/vista-previa', { method: 'POST', body: JSON.stringify({ markdown: '# x' }), headers: { Origin: BASE, 'Content-Type': 'application/json', 'X-Token': editor.token }, como: editor });
		expect(vista.status).toBe(403);
		// Tampoco puede marcar «Leyendo ahora» (cambia el inicio).
		const id = (db().prepare('SELECT id FROM libros LIMIT 1').get() as { id: number }).id;
		expect((await pedir(`/panel/biblioteca/${id}`, { ...formulario({ _token: editor.token, accion: 'leyendo' }), como: editor })).status).toBe(403);
	});

	it('el admin edita el texto del inicio y se ve al guardar', async () => {
		await (await pedir('/')).text();
		const r = await pedir('/panel/contenido/inicio', { ...formulario({ _token: admin.token, accion: 'guardar', titulo: 'Hermes Fernández', cuerpo: 'Texto **nuevo** del inicio, recién guardado.' }), como: admin });
		expect(r.status).toBe(303);
		expect(await (await pedir('/')).text()).toContain('<strong>nuevo</strong> del inicio, recién guardado.');
	});

	it('la vista previa devuelve el mismo Markdown saneado', async () => {
		const r = await pedir('/api/privada/vista-previa', { method: 'POST', body: JSON.stringify({ markdown: 'Hola <script>alert(1)</script> **mundo**' }), headers: { Origin: BASE, 'Content-Type': 'application/json', 'X-Token': admin.token }, como: admin });
		const { html } = await r.json();
		expect(html).toContain('<strong>mundo</strong>');
		expect(html).not.toContain('<script');
	});

	it('el admin sube un PDF y queda publicado con su dirección', async () => {
		const pdf = new Blob(['%PDF-1.4\n% prueba\n'], { type: 'application/pdf' });
		const r = await pedir('/panel/escritos', { ...multipart({ _token: admin.token, tipo: 'escrito', titulo: 'Un escrito de prueba', fecha: '2026-12', lugar: 'Pruebas', publicada: 'si', archivo: pdf }, 'prueba.pdf'), como: admin });
		expect(r.status).toBe(303);
		expect(await (await pedir('/escritos')).text()).toContain('Un escrito de prueba');
		const archivo = await pedir('/escritos/un-escrito-de-prueba.pdf');
		expect(archivo.status).toBe(200);
		expect(archivo.headers.get('content-type')).toBe('application/pdf');
		expect(archivo.headers.get('content-disposition')).toContain('prueba.pdf');
	});

	it('/media sirve el archivo de una obra solo mientras se ve, y borrar la obra borra el archivo', async () => {
		const pdf = new Blob(['%PDF-1.4\n% una obra que se va a ocultar\n'], { type: 'application/pdf' });
		expect((await pedir('/panel/escritos', { ...multipart({ _token: admin.token, tipo: 'escrito', titulo: 'Obra que se oculta', fecha: '2026-12', lugar: 'Pruebas', publicada: 'si', archivo: pdf }, 'oculta.pdf'), como: admin })).status).toBe(303);
		const o = db().prepare("SELECT o.id, a.sha256 FROM obras o JOIN archivos a ON a.id = o.archivo_id WHERE o.titulo = 'Obra que se oculta'").get() as { id: number; sha256: string };
		const media = `/media/${o.sha256}.pdf`;
		expect((await pedir(media)).status).toBe(200);
		expect((await pedir(media)).headers.get('cache-control')).toContain('max-age=0');
		// Oculta: el visitante no la baja; el admin, sí.
		const datos = { _token: admin.token, accion: 'guardar', tipo: 'escrito', titulo: 'Obra que se oculta', fecha: '2026-12', lugar: 'Pruebas' };
		expect((await pedir(`/panel/escritos/${o.id}`, { ...formulario(datos), como: admin })).status).toBe(303);
		expect((db().prepare('SELECT publicada FROM obras WHERE id = ?').get(o.id) as { publicada: number }).publicada).toBe(0);
		expect((await pedir(media)).status).toBe(404);
		expect((await pedir(media, { como: admin })).status).toBe(200);
		// Borrada: no la baja nadie, y el archivo ya no está ni en la base ni en el disco.
		expect((await pedir(`/panel/escritos/${o.id}`, { ...formulario({ _token: admin.token, accion: 'borrar' }), como: admin })).status).toBe(303);
		expect((await pedir(media, { como: admin })).status).toBe(404);
		expect(db().prepare('SELECT 1 FROM archivos WHERE sha256 = ?').get(o.sha256)).toBeUndefined();
		expect(existsSync(join(carpetaMedia, `${o.sha256}.pdf`))).toBe(false);
	});

	it('una imagen que en realidad es SVG o HTML se rechaza y no se guarda', async () => {
		const antes = (db().prepare('SELECT COUNT(*) AS n FROM archivos').get() as { n: number }).n;
		const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], { type: 'image/png' });
		const html = await (await pedir('/panel/archivos', { ...multipart({ _token: admin.token, imagen: svg }, 'foto.png'), como: admin })).text();
		expect(html).toMatch(/no permitido/);
		const pdfComoFoto = new Blob(['%PDF-1.4\n'], { type: 'image/jpeg' });
		expect(await (await pedir('/panel/contenido', { ...multipart({ _token: admin.token, accion: 'foto', foto: pdfComoFoto }, 'foto.jpg'), como: admin })).text()).toMatch(/una imagen/);
		expect((db().prepare('SELECT COUNT(*) AS n FROM archivos').get() as { n: number }).n).toBe(antes);
	});
});

describe('los cambios que pidió Hermes', () => {
	it('el gráfico de la vBiblioteca sigue al color elegido', async () => {
		const porDecada = await (await pedir('/vbiblioteca')).text();
		const porPais = await (await pedir('/vbiblioteca?color=pais')).text();
		expect(porDecada).toContain('aria-label="Libros por década de edición"');
		expect(porPais).toContain('aria-label="Libros por país"');
		expect(porPais).toMatch(/title="Argentina: \d+"/);
		expect(porDecada).not.toMatch(/title="Argentina/);
	});

	it('sin HERMESFAR_ERP_HOST, la puerta de ERP-H no existe y el panel no la nombra', async () => {
		expect((await pedir('/acceso/erp', { como: admin })).status).toBe(404);
		expect(await (await pedir('/panel', { como: admin })).text()).not.toContain('ERP-H');
	});

	it('los títulos de la tabla ordenan, y otro clic invierte', async () => {
		const html = await (await pedir('/vbiblioteca?modo=lista&orden=anio')).text();
		expect(html).toMatch(/<th aria-sort="ascending"><a class="orden" href="\/vbiblioteca\?modo=lista&amp;orden=anio&amp;dir=desc"/);
		// El orden invertido es otra página para la caché: un visitante no recibe la del orden anterior.
		const invertida = await (await pedir('/vbiblioteca?modo=lista&orden=anio&dir=desc')).text();
		expect(invertida).toMatch(/<th aria-sort="descending">/);
	});

	it('la ficha de un libro lleva un mail listo para pedirlo, con el hueco para «Soy ____»', async () => {
		const id = (db().prepare('SELECT id FROM libros LIMIT 1').get() as { id: number }).id;
		db().prepare("INSERT OR REPLACE INTO ajustes (clave, valor) VALUES ('contacto', ?)").run(JSON.stringify({ correo: 'hermes@ejemplo.com', linkedin: '', github: '' }));
		db().prepare("UPDATE meta SET valor = CAST(valor AS INTEGER) + 1 WHERE clave = 'version_contenido'").run();
		const html = await (await pedir(`/vbiblioteca/${id}`)).text();
		const mailto = html.match(/href="(mailto:[^"]+)"/)?.[1].replace(/&amp;/g, '&');
		expect(mailto).toBeTruthy();
		const cuerpo = decodeURIComponent(new URL(mailto!).searchParams.get('body') || '');
		expect(cuerpo).toBe('Hola Hermes, quiero pedirte prestado el libro "Rayuela" de Cortázar, J. cuando vuelva. Soy ____.');
	});

	it('la barra lleva a Series Macro', async () => {
		expect(await (await pedir('/cv')).text()).toContain('href="https://series.economicas.uba.ar"');
	});
});

describe('lo que encontró la revisión de seguridad', () => {
	it('agregar una llave pide haber confirmado la identidad hace poco', async () => {
		db().prepare("UPDATE sesiones SET reautenticada_en = '2000-01-01T00:00:00.000Z'").run();
		const r = await pedir('/api/privada/llaves', { method: 'POST', body: '{}', headers: { Origin: BASE, 'Content-Type': 'application/json', 'X-Token': admin.token }, como: admin });
		expect(r.status).toBe(403);
		expect((await r.json()).reautenticar).toMatch(/^\/panel\/reautenticar/);
	});

	it('un cuerpo grande se rechaza antes de leerlo', async () => {
		const grande = 'x'.repeat(300 * 1024);
		const r = await pedir('/api/acceso/ingreso', { method: 'POST', body: grande, headers: { Origin: BASE, 'Content-Type': 'application/json' } });
		expect(r.status).toBe(413);
	});

	it('una subida de más de 46 MB (un archivo de más de 45) se rechaza antes de leerla', async () => {
		const { request } = await import('node:http');
		const estado = await new Promise<number>((listo, falla) => {
			const r = request({ host: '127.0.0.1', port: 4399, path: '/panel/escritos', method: 'POST', headers: { 'Content-Length': String(47 * 1024 * 1024), Origin: BASE, 'Content-Type': 'multipart/form-data; boundary=x' } }, (res) => { res.resume(); listo(res.statusCode || 0); });
			r.on('error', falla);
			r.write('--x');
		});
		expect(estado).toBe(413);
	});

	it('un % suelto en la ruta no da 500', async () => {
		for (const ruta of ['/%25', '/%E0%A4%A', '/pages/%ZZ.html']) expect((await pedir(ruta)).status, ruta).toBeLessThan(500);
	});

	it('la IP del registro es la que agrega Caddy (la última de X-Forwarded-For), no la que inventa el visitante', async () => {
		await pedir('/ingresar', { ...formulario({ usuario: 'nadie-xff', clave: 'una clave cualquiera', codigo: '123456' }), headers: { ...formulario({}).headers, 'X-Forwarded-For': '6.6.6.6, 203.0.113.50' } });
		const fila = db().prepare("SELECT ip FROM accesos WHERE nombre_intentado = 'nadie-xff' ORDER BY id DESC").get() as { ip: string };
		expect(fila.ip).toBe('203.0.113.50');
	});

	it('parámetros inventados no crean entradas nuevas en la caché', async () => {
		await pedir('/vbiblioteca?x=1');
		expect((await pedir('/vbiblioteca?x=2')).headers.get('x-cache')).toBe('HIT');
		expect((await pedir('/vbiblioteca?q=rayuela&x=3')).headers.get('x-cache')).toBe('MISS');
	});

	it('un ?aviso= en el link no se muestra como aviso del panel', async () => {
		expect(await (await pedir('/panel?aviso=Tu%20cuenta%20fue%20comprometida', { como: admin })).text()).not.toContain('comprometida');
	});

	it('/salud dice la versión y si la base responde, sin datos privados', async () => {
		const r = await pedir('/salud');
		expect(r.status).toBe(200);
		expect(await r.json()).toEqual({ ok: true, commit: 'local' });
	});
});

describe('los límites de lo que se usa sin sesión', () => {
	const opciones = (ip: string) => pedir('/api/acceso/ingreso/opciones', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', Origin: BASE, 'X-Forwarded-For': ip } });

	it('las opciones de la llave tienen un cupo por IP: una IP no agota el de las demás', async () => {
		const estados: number[] = [];
		for (let i = 0; i < 25; i++) estados.push((await opciones('203.0.113.77')).status);
		expect(estados.slice(0, 20).every((e) => e === 200)).toBe(true);
		expect(estados.slice(20).every((e) => e === 503 || e === 429)).toBe(true);
		expect((await opciones('198.51.100.5')).status).toBe(200);
	});

	it('el ingreso tiene un ritmo por IP, y nunca da 500', async () => {
		const estados: number[] = [];
		for (let i = 0; i < 35; i++) {
			const r = await pedir('/ingresar', { ...formulario({ usuario: 'nadie-ritmo', clave: 'una clave cualquiera', codigo: '123456' }), headers: { ...formulario({}).headers, 'X-Forwarded-For': '203.0.113.90' } });
			estados.push(r.status);
		}
		expect(estados.some((e) => e === 429)).toBe(true);
		expect(estados.every((e) => e < 500)).toBe(true);
	});

	it('un formulario roto es un 400, no un 500; los métodos que no se usan, 405; todo con sus cabeceras', async () => {
		for (const ruta of ['/ingresar', '/panel/personas', '/panel/seguridad']) {
			const r = await pedir(ruta, { method: 'POST', body: '--x\r\nbasura', headers: { 'Content-Type': 'multipart/form-data; boundary=otro', Origin: BASE }, como: admin });
			expect(r.status, ruta).toBeLessThan(500);
		}
		const put = await pedir('/', { method: 'PUT', body: 'x', headers: { Origin: BASE } });
		expect(put.status).toBe(405);
		expect(put.headers.get('x-content-type-options')).toBe('nosniff');
		const sinLargo = await pedir('/ingresar', { method: 'POST', headers: { Origin: BASE }, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('x=1')); c.close(); } }), duplex: 'half' } as RequestInit);
		expect(sinLargo.status).toBe(411);
		expect(sinLargo.headers.get('content-security-policy')).toContain("default-src 'self'");
	});
});

describe('entrar y salir por HTTP, con contraseña y código', () => {
	it('abre la sesión con una cookie HttpOnly, Secure y SameSite, y salir la borra', async () => {
		const secreto = nuevoSecretoTotp();
		const u = crearUsuario({ nombre: 'Martín Prueba', rol: 'editor', invitadoPor: null, idWebauthn: nuevoIdWebauthn(), hashClave: await hashClave('una frase larga de prueba'), totpCifrado: cifrarSecreto(secreto) });
		const codigo = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secreto), digits: 6, period: 30 }).generate();
		// Un solo formulario: usuario, contraseña y código (Hermes, 29/12/2026). Con el código mal, no entra y lo dice.
		const mal = await pedir('/ingresar', formulario({ usuario: u.usuario, clave: 'una frase larga de prueba', codigo: codigo === '000000' ? '111111' : '000000' }));
		expect(mal.status).toBe(200);
		// El mismo mensaje con el código mal que con la contraseña mal: no dice cuál estaba bien.
		expect(await mal.text()).toContain('El usuario, la contraseña o el código no coinciden.');
		const sinCodigo = await pedir('/ingresar', formulario({ usuario: u.usuario, clave: 'otra clave', codigo }));
		expect(await sinCodigo.text()).toContain('El usuario, la contraseña o el código no coinciden.');
		const r = await pedir('/ingresar', formulario({ usuario: u.usuario, clave: 'una frase larga de prueba', codigo, volver: '/panel/seguridad' }));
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
