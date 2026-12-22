/**
 * Las llaves de acceso en el navegador. Cada botón dice qué hace con un atributo data-*; el aviso de error va al
 * elemento [data-aviso] más cercano. Si el navegador no tiene llaves, se esconden los botones y se abre el respaldo.
 */

import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, startAuthentication, startRegistration } from '@simplewebauthn/browser';

const token = (): string => document.querySelector<HTMLMetaElement>('meta[name="token-formularios"]')?.content || '';

const pedir = async (url: string, cuerpo: unknown): Promise<Record<string, any>> => {
	const r = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'X-Token': token() },
		body: JSON.stringify(cuerpo),
		credentials: 'same-origin',
	});
	const datos = await r.json().catch(() => ({}));
	// Lo delicado pide confirmar la identidad: el servidor dice adónde ir.
	if (r.status === 403 && typeof datos.reautenticar === 'string' && datos.reautenticar.startsWith('/panel/')) {
		location.assign(datos.reautenticar);
		throw new Error(datos.error);
	}
	if (!r.ok) throw new Error(datos.error || 'Algo salió mal. Probá de nuevo.');
	return datos;
};

/** El mensaje para la persona, según cómo falló el navegador. */
const explicar = (e: unknown): string => {
	const nombre = e instanceof Error ? e.name : '';
	if (nombre === 'NotAllowedError' || nombre === 'AbortError') return 'Se canceló, o este dispositivo no tiene una llave para este sitio. Probá de nuevo o usá la contraseña y el código.';
	if (nombre === 'InvalidStateError') return 'Este dispositivo ya tiene una llave para esta cuenta.';
	if (nombre === 'SecurityError') return 'El navegador no permite llaves en esta dirección.';
	return e instanceof Error && e.message ? e.message : 'Algo salió mal. Probá de nuevo.';
};

const avisar = (desde: Element, texto: string): void => {
	const aviso = desde.closest('[data-zona-acceso]')?.querySelector<HTMLElement>('[data-aviso]');
	if (!aviso) return;
	aviso.textContent = texto;
	aviso.hidden = !texto;
};

const conBoton = async (boton: HTMLButtonElement, tarea: () => Promise<void>): Promise<void> => {
	const texto = boton.innerHTML;
	boton.disabled = true;
	boton.setAttribute('aria-busy', 'true');
	avisar(boton, '');
	try { await tarea(); } catch (e) { avisar(boton, explicar(e)); } finally {
		boton.disabled = false;
		boton.removeAttribute('aria-busy');
		boton.innerHTML = texto;
	}
};

const entrar = async (volver: string, autocompletar = false): Promise<void> => {
	const { opciones, desafio } = await pedir('/api/acceso/ingreso/opciones', {});
	const respuesta = await startAuthentication({ optionsJSON: opciones, useBrowserAutofill: autocompletar });
	const { ir } = await pedir('/api/acceso/ingreso', { desafio, respuesta, volver });
	location.assign(ir);
};

export const iniciarAcceso = (): void => {
	if (!browserSupportsWebAuthn()) {
		document.querySelectorAll<HTMLElement>('[data-solo-llaves]').forEach((el) => { el.hidden = true; });
		document.querySelectorAll<HTMLDetailsElement>('[data-respaldo]').forEach((d) => { d.open = true; });
		document.querySelectorAll<HTMLElement>('[data-sin-llaves]').forEach((el) => { el.hidden = false; });
		return;
	}

	// Entrar: el botón, y además las llaves en el autocompletado del campo de usuario.
	document.querySelectorAll<HTMLButtonElement>('[data-entrar-llave]').forEach((b) =>
		b.addEventListener('click', () => conBoton(b, () => entrar(b.dataset.volver || '/panel'))));
	const conAutocompletar = document.querySelector<HTMLElement>('[data-autocompletar-llave]');
	if (conAutocompletar) {
		browserSupportsWebAuthnAutofill().then((si) => {
			if (si) entrar(conAutocompletar.dataset.volver || '/panel', true).catch(() => { /* el autocompletado se cancela solo al usar el botón */ });
		});
	}

	// Aceptar una invitación con una llave nueva.
	document.querySelectorAll<HTMLButtonElement>('[data-crear-llave]').forEach((b) =>
		b.addEventListener('click', () => conBoton(b, async () => {
			const nombre = document.querySelector<HTMLInputElement>('#nombre')?.value || '';
			const { opciones, desafio } = await pedir('/api/acceso/invitacion/opciones', { token: b.dataset.token, nombre });
			const respuesta = await startRegistration({ optionsJSON: opciones });
			const { ir } = await pedir('/api/acceso/invitacion', { desafio, respuesta });
			location.assign(ir);
		})));

	// Agregar otra llave a la cuenta.
	document.querySelectorAll<HTMLButtonElement>('[data-agregar-llave]').forEach((b) =>
		b.addEventListener('click', () => conBoton(b, async () => {
			const nombre = document.querySelector<HTMLInputElement>('#nombre-llave')?.value || '';
			const { opciones, desafio } = await pedir('/api/privada/llaves', {});
			const respuesta = await startRegistration({ optionsJSON: opciones });
			await pedir('/api/privada/llaves', { desafio, respuesta, nombre });
			location.reload();
		})));

	// Reautenticarse con la llave.
	document.querySelectorAll<HTMLButtonElement>('[data-reautenticar-llave]').forEach((b) =>
		b.addEventListener('click', () => conBoton(b, async () => {
			const { opciones, desafio } = await pedir('/api/privada/reautenticar', {});
			const respuesta = await startAuthentication({ optionsJSON: opciones });
			const { ir } = await pedir('/api/privada/reautenticar', { desafio, respuesta, volver: b.dataset.volver });
			location.assign(ir);
		})));

	// Copiar un link o unos códigos.
	document.querySelectorAll<HTMLButtonElement>('[data-copiar]').forEach((b) =>
		b.addEventListener('click', async () => {
			const fuente = document.getElementById(b.dataset.copiar || '');
			if (!fuente) return;
			try { await navigator.clipboard.writeText(fuente.textContent || ''); b.textContent = 'Copiado'; } catch { b.textContent = 'Seleccioná y copiá'; }
		}));
};
