/**
 * Los flujos de acceso, de punta a punta y sin HTTP (las páginas y la API los llaman; las pruebas también). Cada uno
 * respeta el límite de intentos y deja su línea en el registro de accesos.
 */

import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { avisarSinEsperar } from '../alertas.ts';
import { db } from '../db.ts';
import { tomarDesafio, guardarDesafio } from './desafios.ts';
import { anotarQuienLaUso, consumirInvitacion, invitacionVigente } from './invitaciones.ts';
import { guardarLlave, llavesDe, nombreSugerido, opcionesIngreso, opcionesRegistro, verificarIngreso, verificarRegistro } from './llaves.ts';
import { mensajeFrenado, ocuparIntento, registrar, segundosFrenado } from './registro.ts';
import { claveCorrecta, cifrarSecreto, datosParaApp, generarCodigos, guardarRespaldo, hashClave, nuevoSecretoTotp, pasoDelCodigo, usarCodigo, validarClave, verificarTotp } from './respaldo.ts';
import { crearUsuario, nuevoIdWebauthn, usuarioPorId, usuarioPorNombre, validarNombre } from './usuarios.ts';
import type { Origen, Resultado, UsuarioActivo } from './tipos.ts';

export const LINK_INVALIDO = 'Este link ya no sirve: venció, ya se usó o fue anulado. Pedile a Hermes uno nuevo.';
const VIDA_PASO = 5 * 60;

const frenado = (origen: Origen, nombre?: string | null): Resultado<never> | null => {
	const s = segundosFrenado(origen, nombre);
	return s > 0 ? { ok: false, error: mensajeFrenado(s) } : null;
};

// --- Entrar -----------------------------------------------------------------------------------------------------

/** Las opciones de la llave para entrar. `ip` (agrupada por claveIp) cuenta para el cupo por IP. */
export const empezarIngresoConLlave = (ip: string) => opcionesIngreso('ingreso', null, ip);

export const ingresarConLlave = async (respuesta: AuthenticationResponseJSON, desafio: unknown, origen: Origen): Promise<Resultado<UsuarioActivo>> => {
	const f = frenado(origen);
	if (f) { registrar({ evento: 'ingreso-llave', resultado: 'frenado', origen }); return f; }
	const r = await verificarIngreso(respuesta, desafio, 'ingreso');
	registrar({ evento: 'ingreso-llave', resultado: r.ok ? 'ok' : 'fallo', origen, usuarioId: r.ok ? r.valor.id : null });
	return r;
};

export type PasoClave = { segundoPaso: string; usuario: string };

/** Primer paso del respaldo: usuario y contraseña. Si están bien, falta el código (devuelve el id del paso). */
export const ingresarConClave = async (nombreUsuario: unknown, clave: unknown, origen: Origen): Promise<Resultado<PasoClave>> => {
	const usuario = typeof nombreUsuario === 'string' ? nombreUsuario.trim().toLowerCase().slice(0, 60) : '';
	const f = frenado(origen, usuario);
	if (f) { registrar({ evento: 'ingreso-clave', resultado: 'frenado', origen, nombreIntentado: usuario }); return f; }
	// El lugar se ocupa antes de esperar a argon2: una ráfaga de pedidos no pasa entera el límite.
	const liberar = ocuparIntento(origen, usuario);
	if (!liberar) return { ok: false, error: 'Esperá a que termine el intento anterior.' };
	const u = usuario ? usuarioPorNombre(usuario) : null;
	let bien = false;
	try { bien = await claveCorrecta(u?.activo ? u.hash_clave : null, typeof clave === 'string' ? clave : ''); } finally { liberar(); }
	if (!u || !u.activo || !bien || !u.totp_cifrado) {
		registrar({ evento: 'ingreso-clave', resultado: 'fallo', origen, nombreIntentado: usuario, usuarioId: u?.id ?? null });
		return { ok: false, error: 'El usuario o la contraseña no coinciden.' };
	}
	registrar({ evento: 'ingreso-clave', resultado: 'info', origen, usuarioId: u.id, detalle: 'contraseña bien; falta el código' });
	return { ok: true, valor: { segundoPaso: guardarDesafio('segundo-paso', '', VIDA_PASO, u.id), usuario: u.usuario } };
};

/** Segundo paso: el código de la app o uno de recuperación. */
export const terminarIngresoConClave = (segundoPaso: unknown, codigo: unknown, origen: Origen): Resultado<UsuarioActivo> => {
	const paso = tomarDesafio(segundoPaso, 'segundo-paso');
	const u = paso?.usuarioId ? usuarioPorId(paso.usuarioId) : null;
	if (!u || !u.activo) return { ok: false, error: 'Pasó demasiado tiempo. Empezá de nuevo.' };
	const f = frenado(origen, u.usuario);
	if (f) { registrar({ evento: 'ingreso-codigo', resultado: 'frenado', origen, usuarioId: u.id, nombreIntentado: u.usuario }); return f; }
	const texto = typeof codigo === 'string' ? codigo.trim() : '';
	const esRecuperacion = /[a-z]/i.test(texto);
	const bien = esRecuperacion ? usarCodigo(u.id, texto) : verificarTotp(u.id, u.usuario, u.totp_cifrado, u.totp_ultimo_paso, texto);
	const evento = esRecuperacion ? 'ingreso-recuperacion' : 'ingreso-codigo';
	registrar({ evento, resultado: bien ? 'ok' : 'fallo', origen, usuarioId: u.id, nombreIntentado: u.usuario });
	if (!bien) {
		// Un intento más dentro del mismo paso, mientras no esté frenado.
		return { ok: false, error: `${esRecuperacion ? 'Ese código de recuperación no sirve' : 'El código no coincide'}. Empezá de nuevo.` };
	}
	return { ok: true, valor: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol } };
};

// --- Aceptar una invitación -------------------------------------------------------------------------------------

type DatosAltaLlave = { token: string; nombre: string; idWebauthn: string };

export const empezarInvitacionConLlave = async (token: unknown, nombre: unknown, origen: Origen) => {
	const f = frenado(origen);
	if (f) return f;
	const inv = invitacionVigente(token);
	if (!inv) { registrar({ evento: 'invitacion-invalida', resultado: 'fallo', origen }); return { ok: false as const, error: LINK_INVALIDO }; }
	const n = validarNombre(nombre);
	if (!n.ok) return n;
	const idWebauthn = nuevoIdWebauthn();
	const r = await opcionesRegistro({ idWebauthn, usuario: n.valor, nombre: n.valor, excluir: [] }, 'registro', null,
		{ token, nombre: n.valor, idWebauthn: idWebauthn.toString('base64url') } satisfies DatosAltaLlave);
	return { ok: true as const, valor: r };
};

export const terminarInvitacionConLlave = async (desafio: unknown, respuesta: RegistrationResponseJSON, origen: Origen): Promise<Resultado<UsuarioActivo>> => {
	const d = tomarDesafio<DatosAltaLlave>(desafio, 'registro');
	if (!d) return { ok: false, error: 'Pasó demasiado tiempo. Empezá de nuevo.' };
	const llave = await verificarRegistro(respuesta, d.valor);
	if (!llave.ok) { registrar({ evento: 'cuenta-creada', resultado: 'fallo', origen, detalle: 'la llave no se verificó' }); return llave; }
	// El link se consume en la misma transacción que crea la cuenta: dos personas con el mismo link no entran las dos.
	const usuario = db().transaction((): UsuarioActivo | null => {
		const inv = consumirInvitacion(d.datos.token);
		if (!inv) return null;
		const u = crearUsuario({ nombre: d.datos.nombre, rol: inv.rol, invitadoPor: inv.creada_por, idWebauthn: Buffer.from(d.datos.idWebauthn, 'base64url') });
		guardarLlave(u.id, llave.valor, nombreSugerido(origen.agente));
		anotarQuienLaUso(inv.id, u.id);
		return u;
	})();
	if (!usuario) { registrar({ evento: 'invitacion-invalida', resultado: 'fallo', origen }); return { ok: false, error: LINK_INVALIDO }; }
	registrar({ evento: 'invitacion-usada', resultado: 'ok', origen, usuarioId: usuario.id, detalle: `rol ${usuario.rol}, con llave` });
	avisarSinEsperar({ nivel: 'aviso', asunto: `${usuario.nombre} aceptó una invitación`, detalle: `Ahora puede ${usuario.rol === 'admin' ? 'administrar todo el sitio' : 'editar la biblioteca'}. Si no la invitaste vos, quitale el acceso en Personas.` });
	return { ok: true, valor: usuario };
};

type DatosAltaClave = { token: string; nombre: string; hash: string; secreto: string };

/** Alta con contraseña: valida y guarda todo a medio camino; falta confirmar con el primer código de la app. */
export const empezarInvitacionConClave = async (token: unknown, nombre: unknown, clave: unknown, origen: Origen) => {
	const f = frenado(origen);
	if (f) return f;
	if (!invitacionVigente(token)) { registrar({ evento: 'invitacion-invalida', resultado: 'fallo', origen }); return { ok: false as const, error: LINK_INVALIDO }; }
	const n = validarNombre(nombre);
	if (!n.ok) return n;
	const c = validarClave(clave, '');
	if (!c.ok) return c;
	const secreto = nuevoSecretoTotp();
	const paso = guardarDesafio('alta-clave', '', 15 * 60, null, { token: token as string, nombre: n.valor, hash: await hashClave(c.valor), secreto } satisfies DatosAltaClave);
	return { ok: true as const, valor: { paso, ...(await datosParaApp(secreto, n.valor)) } };
};

export type CuentaNueva = { usuario: UsuarioActivo; codigos: string[] };

export type Reintento = { paso: string; qrSvg: string; secretoLegible: string };

export const terminarInvitacionConClave = async (paso: unknown, codigo: unknown, origen: Origen): Promise<Resultado<CuentaNueva> & { reintento?: Reintento }> => {
	const d = tomarDesafio<DatosAltaClave>(paso, 'alta-clave');
	if (!d) return { ok: false, error: 'Pasó demasiado tiempo. Empezá de nuevo desde el link.' };
	if (pasoDelCodigo(d.datos.secreto, d.datos.nombre, typeof codigo === 'string' ? codigo : '') === null) {
		// El código está mal: se guarda el paso otra vez y se vuelve a armar el QR desde el secreto guardado.
		const nuevo = guardarDesafio('alta-clave', '', 15 * 60, null, d.datos);
		return {
			ok: false,
			error: 'El código no coincide. Fijate que la hora del teléfono esté bien y probá con el código nuevo.',
			reintento: { paso: nuevo, ...(await datosParaApp(d.datos.secreto, d.datos.nombre)) },
		};
	}
	const cuenta = db().transaction((): CuentaNueva | null => {
		const inv = consumirInvitacion(d.datos.token);
		if (!inv) return null;
		const u = crearUsuario({ nombre: d.datos.nombre, rol: inv.rol, invitadoPor: inv.creada_por, idWebauthn: nuevoIdWebauthn(), hashClave: d.datos.hash, totpCifrado: cifrarSecreto(d.datos.secreto) });
		anotarQuienLaUso(inv.id, u.id);
		return { usuario: u, codigos: generarCodigos(u.id) };
	})();
	if (!cuenta) { registrar({ evento: 'invitacion-invalida', resultado: 'fallo', origen }); return { ok: false, error: LINK_INVALIDO }; }
	registrar({ evento: 'invitacion-usada', resultado: 'ok', origen, usuarioId: cuenta.usuario.id, detalle: `rol ${cuenta.usuario.rol}, con contraseña y código` });
	avisarSinEsperar({ nivel: 'aviso', asunto: `${cuenta.usuario.nombre} aceptó una invitación`, detalle: `Ahora puede ${cuenta.usuario.rol === 'admin' ? 'administrar todo el sitio' : 'editar la biblioteca'}. Si no la invitaste vos, quitale el acceso en Personas.` });
	return { ok: true, valor: cuenta };
};

// --- Con la sesión abierta --------------------------------------------------------------------------------------

export const empezarAltaDeLlave = async (u: UsuarioActivo) => {
	const fila = usuarioPorId(u.id)!;
	return opcionesRegistro({ idWebauthn: fila.id_webauthn, usuario: u.usuario, nombre: u.nombre, excluir: llavesDe(u.id).map((l) => l.id) }, 'alta-llave', u.id);
};

export const terminarAltaDeLlave = async (u: UsuarioActivo, desafio: unknown, respuesta: RegistrationResponseJSON, nombre: unknown, origen: Origen): Promise<Resultado<string>> => {
	const d = tomarDesafio(desafio, 'alta-llave');
	if (!d || d.usuarioId !== u.id) return { ok: false, error: 'Pasó demasiado tiempo. Probá de nuevo.' };
	const llave = await verificarRegistro(respuesta, d.valor);
	if (!llave.ok) return llave;
	const etiqueta = typeof nombre === 'string' && nombre.trim() ? nombre.trim() : nombreSugerido(origen.agente);
	guardarLlave(u.id, llave.valor, etiqueta);
	registrar({ evento: 'llave-agregada', resultado: 'ok', origen, usuarioId: u.id, detalle: etiqueta });
	avisarSinEsperar({ nivel: 'aviso', asunto: `${u.nombre} agregó una llave de acceso («${etiqueta}»)`, detalle: 'Si no fuiste vos, borrala en Seguridad y cerrá las otras sesiones.' });
	return { ok: true, valor: etiqueta };
};

export const empezarReautenticacion = (u: UsuarioActivo) => opcionesIngreso('reautenticacion', u.id);

export const reautenticarConLlave = async (u: UsuarioActivo, respuesta: AuthenticationResponseJSON, desafio: unknown, origen: Origen): Promise<Resultado<UsuarioActivo>> => {
	const f = frenado(origen, u.usuario);
	if (f) return f;
	const r = await verificarIngreso(respuesta, desafio, 'reautenticacion');
	const bien = r.ok && r.valor.id === u.id;
	registrar({ evento: 'reautenticacion', resultado: bien ? 'ok' : 'fallo', origen, usuarioId: u.id, nombreIntentado: u.usuario, detalle: 'con llave' });
	return bien ? r : { ok: false, error: 'No se pudo usar la llave. Probá de nuevo.' };
};

export const reautenticarConClave = async (u: UsuarioActivo, clave: unknown, codigo: unknown, origen: Origen): Promise<Resultado<UsuarioActivo>> => {
	const f = frenado(origen, u.usuario);
	if (f) return f;
	const liberar = ocuparIntento(origen, u.usuario);
	if (!liberar) return { ok: false, error: 'Esperá a que termine el intento anterior.' };
	const fila = usuarioPorId(u.id)!;
	let claveBien = false;
	try { claveBien = await claveCorrecta(fila.hash_clave, typeof clave === 'string' ? clave : ''); } finally { liberar(); }
	const texto = typeof codigo === 'string' ? codigo.trim() : '';
	const codigoBien = claveBien && (/[a-z]/i.test(texto) ? usarCodigo(u.id, texto) : verificarTotp(u.id, u.usuario, fila.totp_cifrado, fila.totp_ultimo_paso, texto));
	registrar({ evento: 'reautenticacion', resultado: codigoBien ? 'ok' : 'fallo', origen, usuarioId: u.id, nombreIntentado: u.usuario, detalle: 'con contraseña y código' });
	return codigoBien ? { ok: true, valor: u } : { ok: false, error: 'La contraseña o el código no coinciden.' };
};

type DatosRespaldo = { hash: string; secreto: string };

/** Configurar (o cambiar) el respaldo con la sesión abierta. Lo llama una página que ya exigió reautenticación. */
export const empezarRespaldo = async (u: UsuarioActivo, clave: unknown) => {
	const c = validarClave(clave, u.usuario);
	if (!c.ok) return c;
	const secreto = nuevoSecretoTotp();
	const paso = guardarDesafio('respaldo', '', 15 * 60, u.id, { hash: await hashClave(c.valor), secreto } satisfies DatosRespaldo);
	return { ok: true as const, valor: { paso, ...(await datosParaApp(secreto, u.usuario)) } };
};

export const terminarRespaldo = async (u: UsuarioActivo, paso: unknown, codigo: unknown, origen: Origen): Promise<Resultado<string[]> & { reintento?: Reintento }> => {
	const d = tomarDesafio<DatosRespaldo>(paso, 'respaldo');
	if (!d || d.usuarioId !== u.id) return { ok: false, error: 'Pasó demasiado tiempo. Empezá de nuevo.' };
	if (pasoDelCodigo(d.datos.secreto, u.usuario, typeof codigo === 'string' ? codigo : '') === null) {
		return {
			ok: false,
			error: 'El código no coincide. Probá con el código nuevo de la app.',
			reintento: { paso: guardarDesafio('respaldo', '', 15 * 60, u.id, d.datos), ...(await datosParaApp(d.datos.secreto, u.usuario)) },
		};
	}
	guardarRespaldo(u.id, d.datos.hash, d.datos.secreto);
	const codigos = generarCodigos(u.id);
	registrar({ evento: 'respaldo-configurado', resultado: 'ok', origen, usuarioId: u.id });
	avisarSinEsperar({ nivel: 'aviso', asunto: `${u.nombre} cambió su contraseña y su código`, detalle: 'Si no fuiste vos, entrá con tu llave y revisá Seguridad.' });
	return { ok: true, valor: codigos };
};
