/** Los archivos subidos: imágenes limpias, límites de tamaño y de espacio, nada a medio guardar, pdftotext aparte. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { abrirBase, db, usarBase } from '../src/lib/db.ts';
import { carpetaMedia } from '../src/lib/config.ts';
import { ArchivoRechazado, guardarArchivo, rutaArchivo } from '../src/lib/media.ts';
import { minutosDeLectura } from '../src/lib/edicion.ts';

const archivosEnMedia = (): string[] => { try { return readdirSync(carpetaMedia); } catch { return []; } };
const bin = mkdtempSync(join(tmpdir(), 'hermesfar-bin-'));

beforeAll(() => { usarBase(abrirBase()); });
afterAll(() => rmSync(bin, { recursive: true, force: true }));

describe('las imágenes subidas', () => {
	it('se guardan sin metadatos (EXIF, ubicación), también el original', async () => {
		const conExif = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#c33' } })
			.withExif({ IFD0: { Copyright: 'Dato de la cámara', Artist: 'Alguien' } })
			.jpeg().toBuffer();
		expect((await sharp(conExif).metadata()).exif).toBeDefined();
		const a = await guardarArchivo(db(), conExif, 'foto.jpg');
		const original = readFileSync(rutaArchivo(a));
		expect((await sharp(original).metadata()).exif).toBeUndefined();
		expect(original.includes(Buffer.from('Dato de la cámara'))).toBe(false);
		expect(a.variantes.length).toBeGreaterThan(0);
	});

	it('una de más de 40 megapíxeles no se procesa ni deja nada escrito', async () => {
		const antes = archivosEnMedia();
		const enorme = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer();
		await expect(guardarArchivo(db(), enorme, 'enorme.png')).rejects.toThrow(/40 megapíxeles/);
		expect(archivosEnMedia()).toEqual(antes);
	});

	it('una dañada da un mensaje propio (no el de la biblioteca de imágenes) y no deja archivos sueltos', async () => {
		const antes = archivosEnMedia();
		const danada = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 7)]);
		const error = await guardarArchivo(db(), danada, 'rota.png').catch((e) => e);
		expect(error).toBeInstanceOf(ArchivoRechazado);
		expect(error.message).toBe('La imagen no se pudo leer: puede estar dañada.');
		expect(archivosEnMedia()).toEqual(antes);
	});
});

describe('el espacio y los PDF', () => {
	it('un archivo de más de 45 MB no se guarda', async () => {
		const grande = Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.alloc(45 * 1024 * 1024)]);
		await expect(guardarArchivo(db(), grande, 'grande.pdf')).rejects.toThrow('El archivo pasa de 45 MB');
	});

	it('no se guarda nada si pasa del cupo de espacio', async () => {
		const previo = process.env.HERMESFAR_MEDIA_CUOTA_MB;
		process.env.HERMESFAR_MEDIA_CUOTA_MB = '0.0001';
		try {
			await expect(guardarArchivo(db(), Buffer.from('%PDF-1.4 un pdf de prueba distinto'), 'a.pdf')).rejects.toThrow(/No queda lugar/);
		} finally {
			if (previo === undefined) delete process.env.HERMESFAR_MEDIA_CUOTA_MB; else process.env.HERMESFAR_MEDIA_CUOTA_MB = previo;
		}
	});

	it('pdftotext corre aparte: el sitio sigue atendiendo mientras tanto', async () => {
		writeFileSync(join(bin, 'pdftotext'), '#!/bin/sh\nsleep 1\necho "palabras de un escrito largo"\n');
		chmodSync(join(bin, 'pdftotext'), 0o755);
		const a = await guardarArchivo(db(), Buffer.from('%PDF-1.4 otro pdf de prueba'), 'b.pdf');
		const previo = process.env.PATH;
		process.env.PATH = `${bin}:${previo}`;
		try {
			let tics = 0;
			const reloj = setInterval(() => { tics++; }, 50);
			const minutos = await minutosDeLectura(a);
			clearInterval(reloj);
			expect(minutos).toBe(1);
			expect(tics).toBeGreaterThan(10); // el reloj siguió andando mientras pdftotext trabajaba
		} finally {
			process.env.PATH = previo;
		}
	});
});
