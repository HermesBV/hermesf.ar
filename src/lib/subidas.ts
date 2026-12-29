/** Tomar un archivo de un formulario del panel y guardarlo en media/ (con los controles de media.ts). */

import { db } from './db.ts';
import { ArchivoRechazado, guardarArchivo, reconocerTipo, TAMANO_MAXIMO, type Archivo } from './media.ts';
import type { Resultado } from './acceso/tipos.ts';

/** Null si el campo vino vacío. El tipo se reconoce por el contenido, antes de guardar nada. */
export const subirArchivo = async (f: FormData, campo: string, usuarioId: number, soloImagenes = false): Promise<Resultado<Archivo> | null> => {
	const archivo = f.get(campo);
	if (!(archivo instanceof File) || archivo.size === 0) return null;
	if (archivo.size > TAMANO_MAXIMO) return { ok: false, error: 'El archivo pasa de 45 MB.' };
	const contenido = Buffer.from(await archivo.arrayBuffer());
	const tipo = reconocerTipo(contenido);
	if (!tipo) return { ok: false, error: 'Tipo de archivo no permitido: se aceptan PDF, PPTX, PNG, JPG, WebP y AVIF.' };
	if (soloImagenes && !tipo.tipo.startsWith('image/')) return { ok: false, error: 'Acá va una imagen (JPG, PNG, WebP o AVIF).' };
	try {
		const nombre = archivo.name.replace(/[\\/\u0000-\u001f"<>]/g, '_').slice(0, 200) || `archivo.${tipo.extension}`;
		return { ok: true, valor: await guardarArchivo(db(), contenido, nombre, usuarioId) };
	} catch (e) {
		return { ok: false, error: e instanceof ArchivoRechazado ? e.message : 'No se pudo guardar el archivo.' };
	}
};
