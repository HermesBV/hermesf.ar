/**
 * La configuración del sitio, de las variables de entorno. En el VPS viven en /etc/hermesfar/env, nunca en git.
 *
 * - HERMESFAR_DATOS: la carpeta de la base y de los archivos (en local, ./datos).
 * - HERMESFAR_ORIGEN: los orígenes públicos, separados por coma; el primero es el canónico (en el VPS,
 *   «https://hermesf.ar»).
 * - HERMESFAR_RP_ID: el dominio de las llaves de acceso (por omisión, el del origen canónico). Con «hermesf.ar», una
 *   llave sirve en hermesf.ar y en cualquiera de sus subdominios.
 * - HERMESFAR_VBIBLIO_HOST: el nombre de la vBiblioteca en su propio subdominio (en el VPS, «viblio.hermesf.ar»). Ahí
 *   se ve en la raíz, y hermesf.ar/vbiblioteca redirige. Sin la variable, la vBiblioteca vive en /vbiblioteca.
 * - HERMESFAR_ERP_HOST: el nombre de ERP-H (en el VPS, «erp.hermesf.ar»). hermesf.ar atiende ahí solo la puerta
 *   (/hf-acceso/…); el resto lo atiende ERP-H detrás de Caddy. Sin la variable, la puerta está apagada.
 * - HERMESFAR_CLAVE: 32 bytes en base64 que cifran los secretos TOTP. En local, si falta, se genera una y se guarda en
 *   la carpeta de datos.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const carpetaDatos = resolve(process.env.HERMESFAR_DATOS || 'datos');
export const carpetaMedia = join(carpetaDatos, 'media');

export const enProduccion = process.env.NODE_ENV === 'production';

// En producción, sin el origen el sitio arrancaría creyéndose localhost (y las llaves y los links fallarían): mejor no arrancar.
if (enProduccion && !process.env.HERMESFAR_ORIGEN) throw new Error('Falta HERMESFAR_ORIGEN en el entorno (ver deploy/env.ejemplo)');

export const origenes = (process.env.HERMESFAR_ORIGEN || 'http://localhost:4321')
	.split(',')
	.map((o) => o.trim().replace(/\/$/, ''))
	.filter(Boolean);

export const origenCanonico = origenes[0];
export const rpId = process.env.HERMESFAR_RP_ID || new URL(origenCanonico).hostname;
export const rpNombre = 'hermesf.ar';

/** El subdominio de la vBiblioteca (con el puerto, si lo tiene), en minúsculas; vacío si vive en /vbiblioteca. */
export const vbiblioHost = (process.env.HERMESFAR_VBIBLIO_HOST || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
/** El origen de la vBiblioteca en su subdominio, con el mismo protocolo que el sitio. */
export const vbiblioOrigen = vbiblioHost ? `${new URL(origenCanonico).protocol}//${vbiblioHost}` : '';

/** El nombre de ERP-H (con el puerto, si lo tiene), en minúsculas; vacío si la puerta está apagada. */
export const erpHost = (process.env.HERMESFAR_ERP_HOST || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
export const erpOrigen = erpHost ? `${new URL(origenCanonico).protocol}//${erpHost}` : '';
/**
 * Un secreto por cada par que se habla por adentro (127.0.0.1); ninguno es el que Caddy le pasa a ERP-H con la identidad,
 * que hermesf.ar no tiene. Sin el secreto (o con menos de 32 caracteres), esa consulta no existe.
 * - HERMESFAR_ERP_BOT_SECRETO (= ERP_H_BOT_SECRET de ERP-H): el bot de ERP-H le pregunta a hermesf.ar de quién es un
 *   chat (/hf-interno).
 * - HERMESFAR_ERP_GRUPOS_SECRETO (= ERP_H_GRUPOS_SECRET de ERP-H): el panel le pide a ERP-H sus grupos para las casillas
 *   (HERMESFAR_ERP_INTERNO, por omisión http://127.0.0.1:8765).
 */
const secreto = (nombre: string): string => { const s = (process.env[nombre] || '').trim(); return s.length >= 32 ? s : ''; };
export const erpBotSecreto = secreto('HERMESFAR_ERP_BOT_SECRETO');
export const erpGruposSecreto = secreto('HERMESFAR_ERP_GRUPOS_SECRETO');
export const erpInterno = (process.env.HERMESFAR_ERP_INTERNO || 'http://127.0.0.1:8765').replace(/\/$/, '');

/** Prepara las carpetas de datos (la base, media/ y sus variantes). */
export const prepararCarpetas = (): void => {
	for (const carpeta of [carpetaDatos, carpetaMedia]) mkdirSync(carpeta, { recursive: true, mode: 0o750 });
};

let claveCache: Buffer | null = null;

/** La clave que cifra los secretos TOTP. */
export const claveCifrado = (): Buffer => {
	if (claveCache) return claveCache;
	const deEntorno = process.env.HERMESFAR_CLAVE;
	if (deEntorno) {
		const clave = Buffer.from(deEntorno, 'base64');
		if (clave.length !== 32) throw new Error('HERMESFAR_CLAVE tiene que ser de 32 bytes en base64');
		claveCache = clave;
		return clave;
	}
	if (enProduccion) throw new Error('Falta HERMESFAR_CLAVE en el entorno');
	prepararCarpetas();
	const ruta = join(carpetaDatos, 'clave-local');
	if (!existsSync(ruta)) writeFileSync(ruta, randomBytes(32).toString('base64'), { mode: 0o600 });
	claveCache = Buffer.from(readFileSync(ruta, 'utf8').trim(), 'base64');
	return claveCache;
};
