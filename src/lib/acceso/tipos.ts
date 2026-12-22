export type Rol = 'admin' | 'editor';

export type UsuarioActivo = { id: number; usuario: string; nombre: string; rol: Rol };

export type SesionActiva = {
	hash: string;
	tokenFormularios: string;
	creadaEn: string;
	reautenticadaEn: string;
};

/** El contexto de un pedido, para el registro de accesos. */
export type Origen = { ip: string; agente: string };

/** Un resultado que puede fallar con un mensaje para la persona (sin detalles internos). */
export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };
