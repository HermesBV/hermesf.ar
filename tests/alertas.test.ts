/**
 * Las alertas con canales falsos: un archivo, un «Telegram» y un «Signal» locales (servidores HTTP de prueba) y un
 * servidor SMTP mínimo. Nada sale a internet.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createServer as servidorHttp, type Server } from 'node:http';
import { createServer as servidorTcp, type Server as ServidorTcp } from 'node:net';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBase, usarBase } from '../src/lib/db.ts';
import { avisar, avisarSinEsperar, enviarPendientes, textoDe } from '../src/lib/alertas.ts';

const carpeta = mkdtempSync(join(tmpdir(), 'hermesfar-alertas-'));
const archivo = join(carpeta, 'alertas.jsonl');
let http: Server;
let smtp: ServidorTcp;
let puertoHttp = 0;
let puertoSmtp = 0;
const recibidos: Array<{ ruta: string; cuerpo: any }> = [];
const correos: string[] = [];
let fallarHttp = false;

beforeAll(async () => {
	http = servidorHttp((req, res) => {
		let datos = '';
		req.on('data', (c) => { datos += c; });
		req.on('end', () => {
			recibidos.push({ ruta: req.url || '', cuerpo: JSON.parse(datos || '{}') });
			res.writeHead(fallarHttp ? 500 : 200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
		});
	});
	await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
	puertoHttp = (http.address() as { port: number }).port;

	// Un SMTP mínimo: contesta lo justo para que nodemailer entregue, y guarda el mensaje.
	smtp = servidorTcp((s) => {
		let enDatos = false;
		let mensaje = '';
		s.write('220 prueba ESMTP\r\n');
		s.on('data', (b) => {
			for (const linea of b.toString().split('\r\n')) {
				if (enDatos) {
					if (linea === '.') { enDatos = false; correos.push(mensaje); s.write('250 OK\r\n'); } else mensaje += linea + '\n';
					continue;
				}
				if (!linea) continue;
				const orden = linea.slice(0, 4).toUpperCase();
				if (orden === 'EHLO' || orden === 'HELO') s.write('250 prueba\r\n');
				else if (orden === 'DATA') { enDatos = true; mensaje = ''; s.write('354 dale\r\n'); }
				else if (orden === 'QUIT') { s.write('221 chau\r\n'); s.end(); }
				else s.write('250 OK\r\n');
			}
		});
	});
	await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
	puertoSmtp = (smtp.address() as { port: number }).port;
});

afterAll(() => { http?.close(); smtp?.close(); rmSync(carpeta, { recursive: true, force: true }); });

beforeEach(() => {
	usarBase(abrirBase(':memory:'));
	recibidos.length = 0;
	correos.length = 0;
	fallarHttp = false;
	if (existsSync(archivo)) rmSync(archivo);
	for (const k of Object.keys(process.env)) if (k.startsWith('HERMESFAR_ALERTAS') || k.startsWith('HERMESFAR_SMTP') || k.startsWith('HERMESFAR_TELEGRAM') || k.startsWith('HERMESFAR_SIGNAL')) delete process.env[k];
});

describe('las alertas', () => {
	it('sin canales configurados no manda nada ni tira error', async () => {
		expect(await avisar({ nivel: 'error', asunto: 'algo' })).toEqual({ enviadas: [], fallos: [], omitida: 'sin-canales' });
		process.env.HERMESFAR_ALERTAS = '';
		expect(await avisar({ nivel: 'error', asunto: 'algo más' })).toEqual({ enviadas: [], fallos: [], omitida: 'sin-canales' });
	});

	it('la prueba de los canales dice «Prueba», no «Error», y sale aunque el nivel pida solo errores', () => {
		const env = { ...process.env, HERMESFAR_ALERTAS: 'archivo', HERMESFAR_ALERTAS_ARCHIVO: archivo, HERMESFAR_ALERTAS_NIVEL: 'error' };
		const r = spawnSync(process.execPath, ['scripts/alertar.ts', '--probar'], { env, encoding: 'utf8' });
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('Enviada por: archivo');
		const linea = JSON.parse(readFileSync(archivo, 'utf8').trim().split('\n').at(-1)!);
		expect(linea).toMatchObject({ prueba: true, asunto: 'Prueba de alertas' });
		expect(textoDe(linea).startsWith('Prueba · hermesf.ar\nPrueba de alertas')).toBe(true);
		expect(textoDe({ nivel: 'error', asunto: 'x' }).startsWith('Error · hermesf.ar')).toBe(true);
	});

	it('con HERMESFAR_ALERTAS_DIFERIDAS, el sitio no manda: deja la alerta para la vigilancia', async () => {
		Object.assign(process.env, { HERMESFAR_ALERTAS: 'archivo', HERMESFAR_ALERTAS_ARCHIVO: archivo, HERMESFAR_ALERTAS_DIFERIDAS: '1' });
		try {
			avisarSinEsperar({ nivel: 'aviso', asunto: 'Alguien aceptó una invitación', clave: `diferida-${Date.now()}` });
			await new Promise((r) => setTimeout(r, 50));
			expect(existsSync(archivo)).toBe(false);
			expect(await enviarPendientes()).toBe(1);
			expect(readFileSync(archivo, 'utf8')).toContain('Alguien aceptó una invitación');
			expect(await enviarPendientes()).toBe(0);
		} finally {
			delete process.env.HERMESFAR_ALERTAS_DIFERIDAS;
		}
	});

	it('sin canal, el script de alertas (y su prueba) sale bien: es lo de fábrica hasta que Hermes elija uno', () => {
		const env = { ...process.env, HERMESFAR_ALERTAS: '' };
		const probar = spawnSync(process.execPath, ['scripts/alertar.ts', '--probar'], { env, encoding: 'utf8' });
		expect(probar.status).toBe(0);
		expect(probar.stdout).toContain('No hay ningún canal elegido');
		const falla = spawnSync(process.execPath, ['scripts/alertar.ts', 'error', 'Falló hermesfar-respaldo.service'], { env, encoding: 'utf8' });
		expect(falla.status).toBe(0);
		expect(falla.stderr).toBe('');
	});

	it('el canal falso (archivo) anota una línea JSON por alerta', async () => {
		Object.assign(process.env, { HERMESFAR_ALERTAS: 'archivo', HERMESFAR_ALERTAS_ARCHIVO: archivo });
		const r = await avisar({ nivel: 'error', asunto: 'El respaldo falló', detalle: 'integrity_check: malformed' });
		expect(r.enviadas).toEqual(['archivo']);
		const linea = JSON.parse(readFileSync(archivo, 'utf8').trim());
		expect(linea).toMatchObject({ nivel: 'error', asunto: 'El respaldo falló', detalle: 'integrity_check: malformed' });
	});

	it('Telegram y Signal reciben el pedido que corresponde', async () => {
		Object.assign(process.env, {
			HERMESFAR_ALERTAS: 'telegram,signal',
			HERMESFAR_TELEGRAM_API: `http://127.0.0.1:${puertoHttp}`, HERMESFAR_TELEGRAM_TOKEN: '123:ABC', HERMESFAR_TELEGRAM_CHAT: '42',
			HERMESFAR_SIGNAL_URL: `http://127.0.0.1:${puertoHttp}/`, HERMESFAR_SIGNAL_DE: '+5491100000000', HERMESFAR_SIGNAL_PARA: '+5491111111111',
		});
		const r = await avisar({ nivel: 'aviso', asunto: 'Se publicó el informe N° 21' });
		expect(r.enviadas.sort()).toEqual(['signal', 'telegram']);
		const tg = recibidos.find((x) => x.ruta === '/bot123:ABC/sendMessage')!;
		expect(tg.cuerpo).toMatchObject({ chat_id: '42' });
		expect(tg.cuerpo.text).toContain('Se publicó el informe N° 21');
		const sg = recibidos.find((x) => x.ruta === '/v2/send')!;
		expect(sg.cuerpo).toMatchObject({ number: '+5491100000000', recipients: ['+5491111111111'] });
	});

	it('el email sale por SMTP con el asunto marcado', async () => {
		Object.assign(process.env, {
			HERMESFAR_ALERTAS: 'email', HERMESFAR_SMTP_HOST: '127.0.0.1', HERMESFAR_SMTP_PUERTO: String(puertoSmtp),
			HERMESFAR_SMTP_DE: 'sitio@hermesf.ar', HERMESFAR_SMTP_PARA: 'hermes@ejemplo.com',
		});
		const r = await avisar({ nivel: 'error', asunto: 'El sitio no responde' });
		expect(r).toMatchObject({ enviadas: ['email'], fallos: [] });
		expect(correos[0]).toMatch(/Subject: \[hermesf\.ar\] Error: El sitio no responde/);
		expect(correos[0]).toMatch(/To: hermes@ejemplo\.com/);
	});

	it('un canal que falla no frena a los demás ni tira error', async () => {
		fallarHttp = true;
		Object.assign(process.env, {
			HERMESFAR_ALERTAS: 'telegram,archivo', HERMESFAR_ALERTAS_ARCHIVO: archivo,
			HERMESFAR_TELEGRAM_API: `http://127.0.0.1:${puertoHttp}`, HERMESFAR_TELEGRAM_TOKEN: 'x', HERMESFAR_TELEGRAM_CHAT: '1',
		});
		const r = await avisar({ nivel: 'error', asunto: 'algo' });
		expect(r).toEqual({ enviadas: ['archivo'], fallos: ['telegram'] });
	});

	it('la misma alerta no se repite dentro del silencio, y el nivel mínimo filtra', async () => {
		Object.assign(process.env, { HERMESFAR_ALERTAS: 'archivo', HERMESFAR_ALERTAS_ARCHIVO: archivo, HERMESFAR_ALERTAS_NIVEL: 'aviso' });
		expect((await avisar({ nivel: 'error', asunto: 'El sitio no responde', clave: 'caido' })).enviadas).toEqual(['archivo']);
		expect((await avisar({ nivel: 'error', asunto: 'El sitio no responde', clave: 'caido' })).omitida).toBe('silencio');
		expect((await avisar({ nivel: 'info', asunto: 'Una novedad' })).omitida).toBe('nivel');
		expect(readFileSync(archivo, 'utf8').trim().split('\n')).toHaveLength(1);
	});
});
