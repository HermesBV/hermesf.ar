/** El lector de .xlsx con límites: columnas, celdas mal cerradas, referencias raras. */

import { describe, expect, it } from 'vitest';
import { leerXlsx } from '../src/lib/planillas.ts';
import { zip } from './xlsx.ts';

const libro = (hoja: string, relaciones = '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>', idHoja = 'rId1') => zip({
	'xl/workbook.xml': `<workbook><sheets><sheet name="B" sheetId="1" r:id="${idHoja}"/></sheets></workbook>`,
	'xl/_rels/workbook.xml.rels': `<Relationships>${relaciones}</Relationships>`,
	'xl/sharedStrings.xml': '<sst><si><t>Rayuela</t></si><si><r><t>Cortázar</t></r><r><t>, J.</t></r></si></sst>',
	'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${hoja}</sheetData></worksheet>`,
});

describe('leerXlsx con límites', () => {
	it('lee lo de siempre: textos compartidos en tramos, números, huecos y celdas sin referencia', () => {
		const filas = leerXlsx(libro('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c><v>1963</v></c></row><row r="2"/><row r="3"><c r="B3" t="inlineStr"><is><t>a &amp; b</t></is></c></row>'));
		expect(filas).toEqual([['Rayuela', '', 'Cortázar, J.', '1963'], ['', 'a & b']]);
	});

	it('una referencia de columna fuera de lo que usa una planilla se rechaza enseguida', () => {
		const t0 = Date.now();
		expect(() => leerXlsx(libro('<row r="2"><c r="ZZZZZZZZZZ2"><v>1</v></c></row>'))).toThrow(/celda que no se puede leer|demasiadas columnas/);
		expect(() => leerXlsx(libro('<row r="2"><c r="ZZ2"><v>1</v></c></row>'))).toThrow(/demasiadas columnas/);
		expect(Date.now() - t0).toBeLessThan(500);
	});

	it('muchas celdas sin cerrar se leen en tiempo lineal', () => {
		const celdas = '<c r="A1">'.repeat(80_000);
		const t0 = Date.now();
		leerXlsx(libro(`<row r="1">${celdas}</row>`));
		leerXlsx(libro(`<row r="1"><c r="A1"><v>1</v></c>${'<c r="B1">'.repeat(80_000)}`));
		expect(Date.now() - t0).toBeLessThan(1500);
	});

	it('el id de la hoja se compara como texto, no como patrón', () => {
		const raro = 'rId1)(.*+?[';
		const filas = leerXlsx(libro('<row r="1"><c r="A1"><v>7</v></c></row>', `<Relationship Id="${raro}" Target="worksheets/sheet1.xml"/>`, raro));
		expect(filas).toEqual([['7']]);
	});
});
