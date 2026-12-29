/** Arma un .xlsx mínimo (una hoja, textos compartidos y números) para probar la importación. */

import { crc32, deflateRawSync } from 'node:zlib';

export const zip = (archivos: Record<string, string>): Buffer => {
	const locales: Buffer[] = [];
	const centrales: Buffer[] = [];
	let desplazamiento = 0;
	for (const [nombre, texto] of Object.entries(archivos)) {
		const datos = Buffer.from(texto, 'utf8');
		const comprimido = deflateRawSync(datos);
		const n = Buffer.from(nombre, 'utf8');
		const crc = crc32(datos);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
		local.writeUInt32LE(crc, 14); local.writeUInt32LE(comprimido.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(n.length, 26);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
		central.writeUInt32LE(crc, 16); central.writeUInt32LE(comprimido.length, 20); central.writeUInt32LE(datos.length, 24); central.writeUInt16LE(n.length, 28);
		central.writeUInt32LE(desplazamiento, 42);
		locales.push(local, n, comprimido);
		centrales.push(central, n);
		desplazamiento += local.length + n.length + comprimido.length;
	}
	const dir = Buffer.concat(centrales);
	const fin = Buffer.alloc(22);
	fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(centrales.length / 2, 8); fin.writeUInt16LE(centrales.length / 2, 10);
	fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(desplazamiento, 16);
	return Buffer.concat([...locales, dir, fin]);
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const letra = (i: number) => String.fromCharCode(65 + i);

/** Las celdas de texto van como textos compartidos; los números, como números. */
export const armarXlsx = (filas: Array<Array<string | number>>): Buffer => {
	const compartidos: string[] = [];
	const indice = (s: string) => { let i = compartidos.indexOf(s); if (i < 0) { i = compartidos.length; compartidos.push(s); } return i; };
	const hoja = filas.map((fila, r) => `<row r="${r + 1}">${fila.map((v, c) => v === '' ? '' : typeof v === 'number'
		? `<c r="${letra(c)}${r + 1}"><v>${v}</v></c>`
		: `<c r="${letra(c)}${r + 1}" t="s"><v>${indice(v)}</v></c>`).join('')}</row>`).join('');
	return zip({
		'[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
		'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="Biblioteca" sheetId="1" r:id="rId1"/></sheets></workbook>',
		'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
		'xl/sharedStrings.xml': `<?xml version="1.0"?><sst>${compartidos.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
		'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet><sheetData>${hoja}</sheetData></worksheet>`,
	});
};
