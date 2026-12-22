/**
 * Prueba de punta a punta en un Chrome real, sin pantalla, con su autenticador virtual (WebAuthn de DevTools):
 * acepta una invitación creando una llave, sale, vuelve a entrar con la llave y recorre el panel. Saca capturas.
 *
 *   node tests/e2e/llaves-navegador.mjs <url de invitación> <carpeta de capturas> [ruta de chrome]
 *
 * El servidor tiene que estar corriendo en http://localhost:<puerto> (WebAuthn exige localhost o https).
 * Sin dependencias: habla con Chrome por su protocolo de DevTools.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [invitacion, salida, chrome = 'google-chrome'] = process.argv.slice(2);
if (!invitacion || !salida) { console.error('Uso: node tests/e2e/llaves-navegador.mjs <url de invitación> <carpeta>'); process.exit(2); }
const base = new URL(invitacion).origin;
mkdirSync(salida, { recursive: true });

const perfil = mkdtempSync(join(tmpdir(), 'hermesfar-chrome-'));
const PUERTO = 9300 + Math.floor(Math.random() * 500);
const navegador = spawn(chrome, ['--headless=new', `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let n = 0;
const pendientes = new Map();
const eventos = [];

const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
	const id = ++n;
	pendientes.set(id, { resolve, reject });
	ws.send(JSON.stringify({ id, method, params, sessionId }));
});

const fallar = (texto) => { throw new Error(texto); };

try {
	let info;
	for (let i = 0; i < 50 && !info; i++) {
		try { info = await (await fetch(`http://127.0.0.1:${PUERTO}/json/version`)).json(); } catch { await esperar(100); }
	}
	ws = new WebSocket(info.webSocketDebuggerUrl);
	await new Promise((r) => ws.addEventListener('open', r));
	ws.addEventListener('message', (m) => {
		const d = JSON.parse(m.data);
		if (d.id && pendientes.has(d.id)) {
			const p = pendientes.get(d.id); pendientes.delete(d.id);
			d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result);
		} else if (d.method) eventos.push(d);
	});

	const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
	const { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true });
	await cdp('Page.enable', {}, s);
	await cdp('Runtime.enable', {}, s);
	await cdp('WebAuthn.enable', {}, s);
	const { authenticatorId } = await cdp('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }, s);
	// La «presencia» automática acepta cualquier pedido de llave, también el del autocompletado de /ingresar, que en un
	// navegador real espera a que la persona elija la llave. Se apaga donde hace falta.
	const presencia = (enabled) => cdp('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled }, s);

	const evaluar = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result.value;
	const ir = async (url) => { await cdp('Page.navigate', { url }, s); await esperar(900); };
	const esperarRuta = async (prefijo, ms = 8000) => {
		for (let t = 0; t < ms; t += 200) {
			const ruta = await evaluar('location.pathname + location.search');
			if (ruta.startsWith(prefijo)) return ruta;
			await esperar(200);
		}
		const aviso = await evaluar("document.querySelector('[data-aviso]')?.textContent || ''");
		fallar(`No llegó a ${prefijo}. Está en ${await evaluar('location.href')}. Aviso: «${aviso}»`);
	};
	const capturar = async (nombre, ancho, alto = 900) => {
		await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: ancho < 500 }, s);
		await esperar(400);
		const { data } = await cdp('Page.captureScreenshot', { format: 'png' }, s);
		writeFileSync(join(salida, `${nombre}-${ancho}.png`), Buffer.from(data, 'base64'));
	};

	// 1. La invitación: el nombre y «Crear mi llave de acceso».
	await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
	await ir(invitacion);
	await capturar('e2e-01-invitacion', 1280);
	await evaluar("document.querySelector('#nombre').value = 'Hermes Fernández'");
	await evaluar("document.querySelector('[data-crear-llave]').click()");
	await esperarRuta('/panel');
	console.log('✓ aceptó la invitación con una llave nueva y abrió el panel');
	await capturar('e2e-02-panel-bienvenida', 1280);

	// 2. Seguridad, Personas (con un link nuevo) y el teléfono.
	await ir(`${base}/panel/seguridad`);
	const llaves = await evaluar("document.querySelectorAll('.renglon__form').length");
	if (llaves !== 1) fallar(`Esperaba 1 llave en Seguridad y hay ${llaves}`);
	console.log('✓ Seguridad muestra la llave');
	await capturar('e2e-03-seguridad', 1280);
	await capturar('e2e-03-seguridad', 390, 844);
	await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
	await ir(`${base}/panel/personas`);
	await evaluar("document.querySelector('input[name=nota]').value = 'Lucía, para la mudanza'; document.querySelector('form.formulario').submit()");
	await esperar(1200);
	const link = await evaluar("document.querySelector('#link-nuevo')?.textContent || ''");
	if (!/\/invitacion\/[A-Za-z0-9_-]{43}$/.test(link)) fallar(`No apareció el link nuevo: «${link}»`);
	console.log('✓ Personas genera un link de invitación');
	await capturar('e2e-04-personas', 1280);
	await capturar('e2e-04-personas', 390, 844);

	// 3. Salir y volver a entrar con la llave.
	await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
	await presencia(false);
	await evaluar("document.querySelector('.panel__salir').submit()");
	await esperar(900);
	await ir(`${base}/panel`);
	await esperarRuta('/ingresar');
	console.log('✓ salir cierra la sesión: el panel manda a ingresar');
	await capturar('e2e-05-ingresar', 1280);
	await capturar('e2e-05-ingresar', 390, 844);
	await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
	await presencia(true);
	await evaluar("document.querySelector('[data-entrar-llave]').click()");
	await esperarRuta('/panel');
	console.log('✓ volvió a entrar con la llave');
	await capturar('e2e-06-panel', 390, 844);

	// 4. Las pantallas del panel de biblioteca y contenido: cargan sin errores y sin desbordar.
	const PANTALLAS = [
		['e2e-07-biblioteca', '/panel/biblioteca'], ['e2e-08-prestamos', '/panel/prestamos'], ['e2e-09-libro', '/panel/biblioteca/4'],
		['e2e-10-texto', '/panel/contenido/inicio'], ['e2e-11-contenido', '/panel/contenido'], ['e2e-12-cv', '/panel/cv'],
		['e2e-13-escritos', '/panel/escritos'], ['e2e-14-importar', '/panel/biblioteca/importar'],
	];
	for (const [nombre, ruta] of PANTALLAS) {
		await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
		await ir(`${base}${ruta}`);
		const estado = await evaluar('document.title');
		if (/404|No está/.test(estado)) fallar(`${ruta} no cargó (${estado})`);
		await capturar(nombre, 1280);
		await capturar(nombre, 390, 844);
		const desborde = await evaluar('document.documentElement.scrollWidth > window.innerWidth + 1');
		if (desborde) fallar(`${ruta} se desborda a lo ancho en el teléfono`);
	}
	console.log('✓ las pantallas del panel cargan y no se desbordan en el teléfono');

	// 5. La vista previa del editor se actualiza al escribir.
	await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
	await ir(`${base}/panel/contenido/inicio`);
	await evaluar("const a = document.querySelector('#cuerpo'); a.value = 'Vista **previa** viva'; a.dispatchEvent(new Event('input'))");
	await esperar(1200);
	const vista = await evaluar("document.querySelector('[data-vista-previa]').innerHTML");
	if (!vista.includes('<strong>previa</strong>')) fallar(`La vista previa no se actualizó: «${vista.slice(0, 120)}»`);
	console.log('✓ la vista previa del editor se actualiza al escribir');

	const errores = eventos.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text);
	if (errores.length) fallar(`Errores en la consola:\n${errores.join('\n')}`);
	console.log('✓ sin errores de JavaScript');
} catch (e) {
	console.error('✗', e.message);
	process.exitCode = 1;
} finally {
	try { ws?.close(); } catch {}
	navegador.kill();
	await esperar(300);
	rmSync(perfil, { recursive: true, force: true });
}
