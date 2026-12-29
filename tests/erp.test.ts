/**
 * La puerta de ERP-H (src/lib/acceso/erp.ts) contra el servidor compilado en modo producción. erp.hermesf.ar se simula
 * con la cabecera Host, y forward_auth de Caddy con X-Forwarded-Method y X-Forwarded-Uri. Corre `npm run build` antes.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBase, db, usarBase } from '../src/lib/db.ts';
import { crearSesion } from '../src/lib/acceso/sesiones.ts';
import { crearUsuario, nuevoIdWebauthn } from '../src/lib/acceso/usuarios.ts';
import { sha256 } from '../src/lib/acceso/cripto.ts';
import { guardarPermisos } from '../src/lib/acceso/permisos.ts';
import { crearCodigoTelegram } from '../src/lib/acceso/erp.ts';

const PUERTO = 4394;
const WEB = `localhost:${PUERTO}`;
const ERP = `erp.localhost:${PUERTO}`;
const datos = mkdtempSync(join(tmpdir(), 'hermesfar-erp-'));
const SECRETO = 'x'.repeat(40);
const GRUPOS = 'g'.repeat(40);
let servidor: ChildProcess;
let erpFalso: Server;
let novia = { id: 0, usuario: '', cookie: '' };
const desde = { ip: '127.0.0.1', agente: 'pruebas' };
let hermes = { usuario: '', cookie: '', hash: '' };
let editora = { cookie: '' };

type Respuesta = { estado: number; cabeceras: Record<string, string | string[] | undefined>; cuerpo: string };
const pedir = (host: string, ruta: string, cabeceras: Record<string, string> = {}, metodo = 'GET'): Promise<Respuesta> =>
	new Promise((resolver, rechazar) => {
		const r = request({ host: '127.0.0.1', port: PUERTO, path: ruta, method: metodo, headers: { Host: host, ...(metodo === 'POST' ? { 'Content-Length': '0' } : {}), ...cabeceras } }, (res) => {
			let cuerpo = '';
			res.setEncoding('utf8');
			res.on('data', (c) => { cuerpo += c; });
			res.on('end', () => resolver({ estado: res.statusCode || 0, cabeceras: res.headers, cuerpo }));
		});
		r.on('error', rechazar);
		r.end();
	});

/** Lo que haría Caddy con forward_auth para un pedido a erp.hermesf.ar. */
const verificar = (uri: string, cabeceras: Record<string, string> = {}, metodo = 'GET') =>
	pedir(ERP, '/hf-acceso/verificar', { 'X-Forwarded-Method': metodo, 'X-Forwarded-Uri': uri, ...cabeceras });

/** El recorrido entero: la web da el pase, erp.hermesf.ar lo canjea. Devuelve la cookie de ERP. */
const entrar = async (cookieWeb: string, volver = '/'): Promise<string> => {
	const web = await pedir(WEB, `/acceso/erp?volver=${encodeURIComponent(volver)}`, { Cookie: cookieWeb });
	const destino = new URL(String(web.cabeceras.location));
	const r = await pedir(ERP, destino.pathname + destino.search);
	return String(r.cabeceras['set-cookie']).split(';')[0];
};

beforeAll(async () => {
	if (!existsSync('dist/server/entry.mjs')) throw new Error('Falta compilar: npm run build');
	usarBase(abrirBase(join(datos, 'hermesfar.db')));
	const h = crearUsuario({ nombre: 'Hermes Prueba', rol: 'admin', invitadoPor: null, idWebauthn: nuevoIdWebauthn() });
	const l = crearUsuario({ nombre: 'Lucía Prueba', rol: 'editor', invitadoPor: h.id, idWebauthn: nuevoIdWebauthn() });
	const sh = crearSesion(h.id, desde);
	hermes = { usuario: h.usuario, cookie: `__Host-hf_sesion=${sh.id}`, hash: sha256(sh.id) };
	editora = { cookie: `__Host-hf_sesion=${crearSesion(l.id, desde).id}` };
	const n = crearUsuario({ nombre: 'Novia Prueba', rol: 'editor', invitadoPor: h.id, idWebauthn: nuevoIdWebauthn() });
	novia = { id: n.id, usuario: n.usuario, cookie: `__Host-hf_sesion=${crearSesion(n.id, desde).id}` };
	// Un ERP-H falso que responde sus grupos por adentro, solo con el secreto.
	erpFalso = createServer((req, res) => {
		const ok = req.url === '/api/interno/grupos' && req.headers['x-erph-grupos'] === GRUPOS;
		res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json' });
		res.end(JSON.stringify(ok ? { grupos: [{ id: 'casa', name: 'Casa' }, { id: 'fce', name: 'FCE' }] } : { error: 'no' }));
	}).listen(0, '127.0.0.1');
	await new Promise((r) => erpFalso.once('listening', r));
	const puertoErp = (erpFalso.address() as { port: number }).port;
	servidor = spawn(process.execPath, ['dist/server/entry.mjs'], {
		env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(PUERTO), HERMESFAR_DATOS: datos, HERMESFAR_ORIGEN: `http://${WEB}`, HERMESFAR_ERP_HOST: ERP, HERMESFAR_DETRAS_DE_PROXY: '1', HERMESFAR_ERP_BOT_SECRETO: SECRETO, HERMESFAR_ERP_GRUPOS_SECRETO: GRUPOS, HERMESFAR_ERP_INTERNO: `http://127.0.0.1:${puertoErp}` },
		stdio: 'ignore',
	});
	for (let i = 0; i < 50; i++) {
		try { await pedir(WEB, '/cv'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
	}
	throw new Error('El servidor no arrancó');
});

afterAll(() => {
	servidor?.kill();
	erpFalso?.close();
	rmSync(datos, { recursive: true, force: true });
});

describe('la puerta de ERP-H', () => {
	it('sin sesión de ERP, la página va a hermesf.ar/acceso/erp con la ruta pedida, y la API recibe 401', async () => {
		const pagina = await verificar('/tablero?x=1');
		expect(pagina.estado).toBe(302);
		expect(pagina.cabeceras.location).toBe(`http://${WEB}/acceso/erp?volver=${encodeURIComponent('/tablero?x=1')}`);
		expect(pagina.cabeceras['x-hermesfar-usuario']).toBeUndefined();
		const api = await verificar('/api/state');
		expect(api.estado).toBe(401);
	});

	it('hermesf.ar/acceso/erp sin sesión pide la llave y vuelve; sin el permiso, 403', async () => {
		const sin = await pedir(WEB, '/acceso/erp?volver=/tablero');
		expect(sin.estado).toBe(303);
		expect(sin.cabeceras.location).toBe(`/ingresar?volver=${encodeURIComponent('/acceso/erp?volver=%2Ftablero')}`);
		expect((await pedir(WEB, '/acceso/erp', { Cookie: editora.cookie })).estado).toBe(403);
	});

	it('con la sesión de Hermes: pase, cookie propia de erp.hermesf.ar y la identidad para ERP-H', async () => {
		const web = await pedir(WEB, '/acceso/erp?volver=/tablero', { Cookie: hermes.cookie });
		expect(web.estado).toBe(303);
		const destino = new URL(String(web.cabeceras.location));
		expect(destino.host).toBe(ERP);
		expect(destino.pathname).toBe('/hf-acceso/entrar');
		expect(destino.searchParams.get('pase')).toMatch(/^[\w-]{40,}$/);

		const entrada = await pedir(ERP, destino.pathname + destino.search);
		expect(entrada.estado).toBe(302);
		expect(entrada.cabeceras.location).toBe('/tablero');
		const galleta = String(entrada.cabeceras['set-cookie']);
		expect(galleta).toMatch(/^__Host-hf_erp=[\w-]+; Path=\/; Expires=.+; HttpOnly; SameSite=Lax; Secure$/);
		expect(galleta).not.toContain('Domain');

		// El pase es de un solo uso.
		const otra = await pedir(ERP, destino.pathname + destino.search);
		expect(otra.estado).toBe(302);
		expect(otra.cabeceras['set-cookie']).toBeUndefined();
		expect(String(otra.cabeceras.location)).toContain('/acceso/erp');

		const ok = await verificar('/api/state', { Cookie: galleta.split(';')[0] });
		expect(ok.estado).toBe(200);
		expect(ok.cabeceras['x-hermesfar-usuario']).toBe(hermes.usuario);
	});

	it('lo que escribe tiene que venir de erp.hermesf.ar', async () => {
		const cookie = await entrar(hermes.cookie);
		expect((await verificar('/api/mutate', { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin', Origin: `http://${ERP}` }, 'POST')).estado).toBe(200);
		expect((await verificar('/api/mutate', { Cookie: cookie, 'Sec-Fetch-Site': 'same-site' }, 'POST')).estado).toBe(403);
		expect((await verificar('/api/mutate', { Cookie: cookie, Origin: `http://${WEB}` }, 'POST')).estado).toBe(403);
		expect((await verificar('/api/mutate', { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' }, 'POST')).estado).toBe(403);
	});

	it('el pase se canjea desde la misma red que lo pidió', async () => {
		const web = await pedir(WEB, '/acceso/erp', { Cookie: hermes.cookie, 'X-Forwarded-For': '198.51.100.10' });
		const destino = new URL(String(web.cabeceras.location));
		const otraRed = await pedir(ERP, destino.pathname + destino.search, { 'X-Forwarded-For': '203.0.113.200' });
		expect(otraRed.cabeceras['set-cookie']).toBeUndefined();
		const web2 = await pedir(WEB, '/acceso/erp', { Cookie: hermes.cookie, 'X-Forwarded-For': '2001:db8:5:6::1' });
		const destino2 = new URL(String(web2.cabeceras.location));
		const mismaRed = await pedir(ERP, destino2.pathname + destino2.search, { 'X-Forwarded-For': '2001:db8:5:6:aaaa::2' });
		expect(String(mismaRed.cabeceras['set-cookie'])).toMatch(/^__Host-hf_erp=/);
	});

	it('un pase vencido no sirve', async () => {
		const web = await pedir(WEB, '/acceso/erp', { Cookie: hermes.cookie });
		const destino = new URL(String(web.cabeceras.location));
		db().prepare('UPDATE pases_erp SET vence = ?').run(new Date(Date.now() - 1000).toISOString());
		const r = await pedir(ERP, destino.pathname + destino.search);
		expect(r.cabeceras['set-cookie']).toBeUndefined();
	});

	it('salir de la web corta ERP-H en el acto', async () => {
		const otra = crearSesion((db().prepare("SELECT id FROM usuarios WHERE rol = 'admin'").get() as { id: number }).id, desde);
		const cookie = await entrar(`__Host-hf_sesion=${otra.id}`);
		expect((await verificar('/', { Cookie: cookie })).estado).toBe(200);
		db().prepare('DELETE FROM sesiones WHERE hash_id = ?').run(sha256(otra.id));
		expect((await verificar('/', { Cookie: cookie })).estado).toBe(302);
		expect(db().prepare('SELECT COUNT(*) AS n FROM sesiones_erp WHERE sesion_hash = ?').get(sha256(otra.id))).toEqual({ n: 0 });
	});

	it('si la persona deja de ser admin, deja de entrar', async () => {
		const u = crearUsuario({ nombre: 'Admin Temporal', rol: 'admin', invitadoPor: null, idWebauthn: nuevoIdWebauthn() });
		const cookie = await entrar(`__Host-hf_sesion=${crearSesion(u.id, desde).id}`);
		expect((await verificar('/', { Cookie: cookie })).estado).toBe(200);
		db().prepare("UPDATE usuarios SET rol = 'editor' WHERE id = ?").run(u.id);
		expect((await verificar('/', { Cookie: cookie })).estado).toBe(302);
	});

	it('nunca vuelve a otro sitio', async () => {
		for (const malo of ['//malo.com/x', '/\\malo.com', 'https://malo.com', 'javascript:alert(1)']) {
			const web = await pedir(WEB, `/acceso/erp?volver=${encodeURIComponent(malo)}`, { Cookie: hermes.cookie });
			const destino = new URL(String(web.cabeceras.location));
			expect(destino.searchParams.get('volver')).toBe('/');
			const r = await pedir(ERP, `/hf-acceso/entrar?pase=${destino.searchParams.get('pase')}&volver=${encodeURIComponent(malo)}`);
			expect(r.cabeceras.location).toBe('/');
		}
	});

	it('en erp.hermesf.ar, hermesf.ar no atiende nada más: ni páginas, ni escrituras', async () => {
		for (const ruta of ['/', '/cv', '/panel', '/ingresar', '/acceso/erp']) expect((await pedir(ERP, ruta)).estado).toBe(404);
		expect((await pedir(ERP, '/hf-acceso/entrar', {}, 'POST')).estado).toBe(405);
		const r = await pedir(ERP, '/hf-acceso/verificar');
		expect(r.cabeceras['cache-control']).toBe('no-store');
		expect(String(r.cabeceras['content-security-policy'])).toContain("default-src 'self'");
	});

	it('el panel muestra ERP-H solo a quien puede entrar, y el sitio público no lo nombra', async () => {
		const panelHermes = await pedir(WEB, '/panel', { Cookie: hermes.cookie });
		expect(panelHermes.cuerpo).toContain(`href="http://${ERP}/"`);
		const panelEditora = await pedir(WEB, '/panel', { Cookie: editora.cookie });
		expect(panelEditora.cuerpo).not.toContain(ERP);
		for (const ruta of ['/', '/cv', '/escritos', '/vbiblioteca']) expect((await pedir(WEB, ruta)).cuerpo).not.toContain('erp.');
	});
});

/** Los permisos que la puerta le pasa a ERP-H, decodificados. */
const permisosDe = (r: Respuesta) => JSON.parse(Buffer.from(String(r.cabeceras['x-hermesfar-permisos']), 'base64url').toString());
const formulario = (cookie: string, campos: Array<[string, string]>, token: string) => {
	const cuerpo = new URLSearchParams([['_token', token], ...campos]).toString();
	return { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': String(Buffer.byteLength(cuerpo)), Origin: `http://${WEB}`, cuerpo };
};
const postear = (ruta: string, cabeceras: Record<string, string>, cuerpo: string, host = WEB): Promise<Respuesta> =>
	new Promise((resolver, rechazar) => {
		const r = request({ host: '127.0.0.1', port: PUERTO, path: ruta, method: 'POST', headers: { Host: host, ...cabeceras } }, (res) => {
			let texto = '';
			res.setEncoding('utf8');
			res.on('data', (c) => { texto += c; });
			res.on('end', () => resolver({ estado: res.statusCode || 0, cabeceras: res.headers, cuerpo: texto }));
		});
		r.on('error', rechazar);
		r.end(cuerpo);
	});
const tokenDe = (cookie: string) => {
	const hash = sha256(cookie.split('=')[1]);
	return (db().prepare('SELECT token_formularios AS t FROM sesiones WHERE hash_id = ?').get(hash) as { t: string }).t;
};
const INTERNO = `127.0.0.1:${PUERTO}`;

describe('los permisos por casilla (Hermes: su novia carga compras y pendientes de la casa)', () => {
	it('sin la casilla «Entrar a ERP-H», la novia no entra; con ella, la puerta le pasa a ERP-H solo lo suyo', async () => {
		expect((await pedir(WEB, '/acceso/erp', { Cookie: novia.cookie })).estado).toBe(403);
		guardarPermisos(novia.id, ['usarErp', 'erp.tareas', 'erp.compras', 'erp.bot'], ['casa']);
		const cookie = await entrar(novia.cookie);
		const r = await verificar('/api/state', { Cookie: cookie });
		expect(r.estado).toBe(200);
		expect(r.cabeceras['x-hermesfar-usuario']).toBe(novia.usuario);
		expect(permisosDe(r)).toEqual({ usuario: novia.usuario, nombre: 'Novia Prueba', admin: false, areas: ['tareas', 'compras'], grupos: ['casa'], google: false, bot: true });
		// Hermes tiene todo.
		const deHermes = permisosDe(await verificar('/api/state', { Cookie: await entrar(hermes.cookie) }));
		expect(deHermes).toMatchObject({ admin: true, grupos: '*', google: true });
		// Si le sacan la casilla, deja de entrar en el próximo pedido.
		guardarPermisos(novia.id, ['erp.tareas'], ['casa']);
		expect((await verificar('/api/state', { Cookie: cookie })).estado).toBe(401);
	});

	it('las casillas de la web valen en el servidor; Personas es solo del admin', async () => {
		guardarPermisos(novia.id, [], []);
		expect((await pedir(WEB, '/panel/biblioteca', { Cookie: novia.cookie })).estado).toBe(403);
		expect((await pedir(WEB, '/panel/personas', { Cookie: novia.cookie })).estado).toBe(403);
		expect((await pedir(WEB, `/panel/personas/${novia.id}`, { Cookie: novia.cookie })).estado).toBe(403);
		guardarPermisos(novia.id, ['editarLibros', 'gestionarPersonas', 'verRegistro'], []);  // las dos últimas no son casillas
		expect((await pedir(WEB, '/panel/biblioteca', { Cookie: novia.cookie })).estado).toBe(200);
		expect((await pedir(WEB, '/panel/personas', { Cookie: novia.cookie })).estado).toBe(403);
	});

	it('Hermes marca las casillas en el panel, con los grupos que le da ERP-H', async () => {
		const pagina = await pedir(WEB, `/panel/personas/${novia.id}`, { Cookie: hermes.cookie });
		expect(pagina.estado).toBe(200);
		expect(pagina.cuerpo).toContain('value="casa"');
		expect(pagina.cuerpo).toContain('>Casa<');
		const f = formulario(hermes.cookie, [['permiso', 'usarErp'], ['permiso', 'erp.compras'], ['permiso', 'erp.tareas'], ['permiso', 'erp.bot'], ['permiso', 'gestionarPersonas'], ['grupo', 'casa']], tokenDe(hermes.cookie));
		const { cuerpo, ...cab } = f;
		const r = await postear(`/panel/personas/${novia.id}`, cab, cuerpo);
		expect(r.estado).toBe(200);
		expect(r.cuerpo).toContain('Guardado');
		const filas = (db().prepare('SELECT permiso FROM permisos WHERE usuario_id = ? ORDER BY permiso').all(novia.id) as Array<{ permiso: string }>).map((x) => x.permiso);
		expect(filas).toEqual(['erp.bot', 'erp.compras', 'erp.tareas', 'usarErp']);
		expect(db().prepare('SELECT grupo FROM erp_grupos WHERE usuario_id = ?').all(novia.id)).toEqual([{ grupo: 'casa' }]);
	});

	it('Telegram: el código del panel vincula el chat, y el bot pregunta por adentro qué puede', async () => {
		guardarPermisos(novia.id, ['usarErp', 'erp.compras', 'erp.bot'], ['casa']);
		const sinSecreto = await postear('/hf-interno/vincular', { 'Content-Type': 'application/json', 'Content-Length': '2' }, '{}', INTERNO);
		expect(sinSecreto.estado).toBe(403);
		const codigo = crearCodigoTelegram(novia.id);
		const cuerpo = JSON.stringify({ codigo: codigo.toLowerCase(), chat: 777 });
		// Por Caddy (con el nombre del sitio o el de ERP-H) no existe, aunque traiga el secreto.
		for (const host of ['hermesf.ar', ERP]) {
			const r = await postear('/hf-interno/vincular', { 'X-ERPH-Bot': SECRETO, 'Content-Type': 'application/json', 'Content-Length': String(cuerpo.length) }, cuerpo, host);
			expect([404, 405]).toContain(r.estado);
		}
		const ok = await postear('/hf-interno/vincular', { 'X-ERPH-Bot': SECRETO, 'Content-Type': 'application/json', 'Content-Length': String(cuerpo.length) }, cuerpo, INTERNO);
		expect(ok.estado).toBe(200);
		expect(JSON.parse(ok.cuerpo)).toMatchObject({ usuario: novia.usuario, areas: ['compras'], grupos: ['casa'], bot: true });
		// El código es de un solo uso.
		expect((await postear('/hf-interno/vincular', { 'X-ERPH-Bot': SECRETO, 'Content-Type': 'application/json', 'Content-Length': String(cuerpo.length) }, cuerpo, INTERNO)).estado).toBe(404);
		const chat = await pedir(INTERNO, '/hf-interno/chat?id=777', { 'X-ERPH-Bot': SECRETO });
		expect(chat.estado).toBe(200);
		expect(JSON.parse(chat.cuerpo).usuario).toBe(novia.usuario);
		expect((await pedir(INTERNO, '/hf-interno/chat?id=777', { 'X-ERPH-Bot': 'y'.repeat(40) })).estado).toBe(403);
		expect((await pedir(INTERNO, '/hf-interno/chat?id=778', { 'X-ERPH-Bot': SECRETO })).estado).toBe(404);
		// Solo chats privados: un grupo (id negativo) no se vincula.
		const otro = crearCodigoTelegram(novia.id);
		const grupo = JSON.stringify({ codigo: otro, chat: -100123 });
		expect((await postear('/hf-interno/vincular', { 'X-ERPH-Bot': SECRETO, 'Content-Type': 'application/json', 'Content-Length': String(grupo.length) }, grupo, INTERNO)).estado).toBe(400);
		// Sin la casilla del bot, el chat deja de valer.
		guardarPermisos(novia.id, ['usarErp', 'erp.compras'], ['casa']);
		expect((await pedir(INTERNO, '/hf-interno/chat?id=777', { 'X-ERPH-Bot': SECRETO })).estado).toBe(404);
	});

	it('en Seguridad, cada uno vincula su propio chat (si tiene el bot)', async () => {
		guardarPermisos(novia.id, ['usarErp', 'erp.compras', 'erp.bot'], ['casa']);
		expect((await pedir(WEB, '/panel/seguridad', { Cookie: novia.cookie })).cuerpo).toContain('Telegram');
		const { cuerpo, ...cab } = formulario(novia.cookie, [['accion', 'telegram']], tokenDe(novia.cookie));
		const r = await postear('/panel/seguridad', cab, cuerpo);
		expect(r.cuerpo).toMatch(/\/vincular [A-Z2-9]{8}/);
		guardarPermisos(novia.id, ['usarErp'], ['casa']);
		expect((await pedir(WEB, '/panel/seguridad', { Cookie: novia.cookie })).cuerpo).not.toContain('Vincular mi chat');
	});
});
