/**
 * Las alertas para Hermes: por email, Telegram o Signal (uno o varios), configuradas por variables de entorno. Las
 * claves viven en /etc/hermesfar/env, nunca en el repo. La guía de cada canal: docs/alertas.md.
 *
 * - HERMESFAR_ALERTAS: los canales, separados por coma: email, telegram, signal, archivo. Vacía, no se manda nada y no
 *   es un error: la alerta queda en el registro.
 * - HERMESFAR_ALERTAS_NIVEL: desde qué nivel se manda: info (todo), aviso o error. Por omisión, info.
 * - HERMESFAR_ALERTAS_SILENCIO: minutos en que la misma alerta (la misma clave) no se repite. Por omisión, 60.
 * - email: HERMESFAR_SMTP_HOST, HERMESFAR_SMTP_PUERTO (587), HERMESFAR_SMTP_USUARIO, HERMESFAR_SMTP_CLAVE,
 *   HERMESFAR_SMTP_DE, HERMESFAR_SMTP_PARA.
 * - telegram: HERMESFAR_TELEGRAM_TOKEN (del bot), HERMESFAR_TELEGRAM_CHAT (el id del chat con Hermes).
 * - signal: HERMESFAR_SIGNAL_URL (la API REST de signal-cli), HERMESFAR_SIGNAL_DE y HERMESFAR_SIGNAL_PARA (números).
 * - archivo: HERMESFAR_ALERTAS_ARCHIVO, un archivo donde se agrega una línea JSON por alerta (el canal falso de las
 *   pruebas, y un registro local).
 *
 * Mandar una alerta nunca tira error: si un canal falla, se anota en el log y se sigue con los demás.
 */

import { appendFileSync } from 'node:fs';
import { hostname } from 'node:os';
import nodemailer from 'nodemailer';
import { ahora, db } from './db.ts';

export type Nivel = 'info' | 'aviso' | 'error';
export type Alerta = {
	nivel: Nivel;
	asunto: string;
	detalle?: string;
	/** Alertas con la misma clave no se repiten dentro del silencio. Sin clave, se usa el asunto. */
	clave?: string;
	/**
	 * La prueba de los canales (alertar.ts --probar): dice «Prueba», no «Error» (Hermes creyó que algo había fallado), y
	 * sale aunque HERMESFAR_ALERTAS_NIVEL pida solo errores.
	 */
	prueba?: boolean;
};
export type Resultado = { enviadas: string[]; fallos: string[]; omitida?: 'nivel' | 'silencio' | 'sin-canales' };

const ORDEN: Record<Nivel, number> = { info: 0, aviso: 1, error: 2 };
const ETIQUETA: Record<Nivel, string> = { info: 'Novedad', aviso: 'Aviso', error: 'Error' };
const etiquetaDe = (a: Alerta): string => (a.prueba ? 'Prueba' : ETIQUETA[a.nivel]);
const ESPERA_MS = 10_000;

const entorno = (nombre: string): string => (process.env[nombre] || '').trim();

export const canalesConfigurados = (): string[] =>
	entorno('HERMESFAR_ALERTAS').split(',').map((c) => c.trim().toLowerCase()).filter((c) => ['email', 'telegram', 'signal', 'archivo'].includes(c));

/** El texto de la alerta, igual en todos los canales. */
export const textoDe = (a: Alerta): string =>
	`${etiquetaDe(a)} · hermesf.ar\n${a.asunto}${a.detalle ? `\n\n${a.detalle}` : ''}\n\n${new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} · ${hostname()}`;

// --- Los canales ----------------------------------------------------------------------------------------------

const porEmail = async (a: Alerta): Promise<void> => {
	const host = entorno('HERMESFAR_SMTP_HOST');
	const para = entorno('HERMESFAR_SMTP_PARA');
	if (!host || !para) throw new Error('faltan HERMESFAR_SMTP_HOST o HERMESFAR_SMTP_PARA');
	const puerto = Number(entorno('HERMESFAR_SMTP_PUERTO') || 587);
	const usuario = entorno('HERMESFAR_SMTP_USUARIO');
	const transporte = nodemailer.createTransport({
		host,
		port: puerto,
		secure: puerto === 465,
		requireTLS: puerto === 587,
		auth: usuario ? { user: usuario, pass: entorno('HERMESFAR_SMTP_CLAVE') } : undefined,
		connectionTimeout: ESPERA_MS,
		greetingTimeout: ESPERA_MS,
		socketTimeout: ESPERA_MS,
	});
	await transporte.sendMail({
		from: entorno('HERMESFAR_SMTP_DE') || usuario || `hermesfar@${hostname()}`,
		to: para,
		subject: `[hermesf.ar] ${etiquetaDe(a)}: ${a.asunto}`.slice(0, 200),
		text: textoDe(a),
	});
};

const porHttp = async (url: string, cuerpo: unknown, canal: string): Promise<void> => {
	const r = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(cuerpo),
		signal: AbortSignal.timeout(ESPERA_MS),
	});
	if (!r.ok) throw new Error(`${canal} respondió ${r.status}`);
};

const porTelegram = async (a: Alerta): Promise<void> => {
	const token = entorno('HERMESFAR_TELEGRAM_TOKEN');
	const chat = entorno('HERMESFAR_TELEGRAM_CHAT');
	if (!token || !chat) throw new Error('faltan HERMESFAR_TELEGRAM_TOKEN o HERMESFAR_TELEGRAM_CHAT');
	const base = entorno('HERMESFAR_TELEGRAM_API') || 'https://api.telegram.org';
	await porHttp(`${base}/bot${token}/sendMessage`, { chat_id: chat, text: textoDe(a).slice(0, 4000), disable_web_page_preview: true }, 'Telegram');
};

const porSignal = async (a: Alerta): Promise<void> => {
	const url = entorno('HERMESFAR_SIGNAL_URL');
	const de = entorno('HERMESFAR_SIGNAL_DE');
	const para = entorno('HERMESFAR_SIGNAL_PARA');
	if (!url || !de || !para) throw new Error('faltan HERMESFAR_SIGNAL_URL, HERMESFAR_SIGNAL_DE o HERMESFAR_SIGNAL_PARA');
	await porHttp(`${url.replace(/\/$/, '')}/v2/send`, { message: textoDe(a), number: de, recipients: para.split(',').map((x) => x.trim()) }, 'Signal');
};

const porArchivo = async (a: Alerta): Promise<void> => {
	const ruta = entorno('HERMESFAR_ALERTAS_ARCHIVO');
	if (!ruta) throw new Error('falta HERMESFAR_ALERTAS_ARCHIVO');
	appendFileSync(ruta, JSON.stringify({ cuando: ahora(), ...a }) + '\n', { mode: 0o600 });
};

const CANALES: Record<string, (a: Alerta) => Promise<void>> = { email: porEmail, telegram: porTelegram, signal: porSignal, archivo: porArchivo };

// --- Mandar ---------------------------------------------------------------------------------------------------

let avisadoSinCanales = false;

/** Manda la alerta por los canales configurados. Nunca tira error. */
export const avisar = async (a: Alerta): Promise<Resultado> => {
	const canales = canalesConfigurados();
	if (!canales.length) {
		// Sin canal no es un error (Hermes todavía no eligió uno): la alerta queda en el registro y nada más.
		if (!avisadoSinCanales) { console.log('[alertas] sin canal (HERMESFAR_ALERTAS vacío): las alertas quedan solo en el registro.'); avisadoSinCanales = true; }
		console.log(`[alertas] ${a.nivel}: ${a.asunto}`);
		return { enviadas: [], fallos: [], omitida: 'sin-canales' };
	}
	const minimo = (entorno('HERMESFAR_ALERTAS_NIVEL') || 'info') as Nivel;
	if (!a.prueba && ORDEN[a.nivel] < (ORDEN[minimo] ?? 0)) return { enviadas: [], fallos: [], omitida: 'nivel' };

	// La misma alerta no se repite dentro del silencio (un servicio que se cae y vuelve no manda cien mensajes).
	const clave = (a.clave || a.asunto).slice(0, 200);
	const silencio = Number(entorno('HERMESFAR_ALERTAS_SILENCIO') || 60) * 60_000;
	try {
		const previa = db().prepare('SELECT ultima FROM alertas_enviadas WHERE clave = ?').get(clave) as { ultima: string } | undefined;
		if (previa && Date.now() - new Date(previa.ultima).getTime() < silencio) {
			db().prepare('UPDATE alertas_enviadas SET veces = veces + 1 WHERE clave = ?').run(clave);
			return { enviadas: [], fallos: [], omitida: 'silencio' };
		}
		db().prepare('INSERT INTO alertas_enviadas (clave, ultima, veces) VALUES (?, ?, 1) ON CONFLICT(clave) DO UPDATE SET ultima = excluded.ultima, veces = 1').run(clave, ahora());
	} catch (e) {
		// Sin base (por ejemplo, el disco lleno) la alerta igual sale: importa más avisar que no repetir.
		console.error('[alertas] no se pudo anotar la alerta:', e instanceof Error ? e.message : e);
	}

	const resultado: Resultado = { enviadas: [], fallos: [] };
	await Promise.all(canales.map(async (canal) => {
		try {
			await CANALES[canal](a);
			resultado.enviadas.push(canal);
		} catch (e) {
			resultado.fallos.push(canal);
			console.error(`[alertas] el canal ${canal} falló:`, e instanceof Error ? e.message : e);
		}
	}));
	return resultado;
};

/**
 * Para el servidor: avisa sin demorar la página. En el VPS (HERMESFAR_ALERTAS_DIFERIDAS=1) el sitio no sale a internet:
 * la alerta queda en la base y la manda la vigilancia, que corre cada 5 minutos (enviarPendientes).
 */
export const avisarSinEsperar = (a: Alerta): void => {
	if (process.env.HERMESFAR_ALERTAS_DIFERIDAS === '1') {
		try {
			db().prepare('INSERT INTO alertas_pendientes (alerta) VALUES (?)').run(JSON.stringify(a));
		} catch (e) {
			console.error('[alertas] no se pudo dejar la alerta para la vigilancia:', e instanceof Error ? e.message : e);
		}
		return;
	}
	void avisar(a).catch(() => {});
};

/** Manda las alertas que dejó el sitio (la vigilancia). Cada una se saca de la base antes de mandarla. */
export const enviarPendientes = async (): Promise<number> => {
	const filas = db().prepare('SELECT id, alerta FROM alertas_pendientes ORDER BY id LIMIT 50').all() as Array<{ id: number; alerta: string }>;
	for (const f of filas) {
		db().prepare('DELETE FROM alertas_pendientes WHERE id = ?').run(f.id);
		try { await avisar(JSON.parse(f.alerta) as Alerta); } catch { /* avisar no tira; una fila rota se descarta */ }
	}
	return filas.length;
};
