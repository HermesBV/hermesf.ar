/**
 * Aplica a una base que ya existe los cambios de texto que pidió Hermes el 28/12/2026 (src/lib/textos-hermes.ts): la
 * descripción del inicio, «Ciberseguridad» en las palabras clave, la consultoría en Ch'aska en el CV y las bajadas más
 * cortas. Se puede correr más de una vez: lo que ya está, no lo repite. Una base nueva ya nace con esto (la importación).
 *
 *   node scripts/aplicar-cambios-2812.ts
 */

import { abrirBase, escribirContenido, usarBase } from '../src/lib/db.ts';
import { guardarPagina } from '../src/lib/edicion.ts';
import { BAJADAS, CV_CHASKA, VOLANTA } from '../src/lib/textos-hermes.ts';

const b = abrirBase();
usarBase(b);
const hechos: string[] = [];

for (const [slug, [titulo, cuerpo]] of Object.entries(BAJADAS)) {
	const actual = b.prepare('SELECT titulo, cuerpo_md FROM paginas WHERE slug = ?').get(slug) as { titulo: string; cuerpo_md: string } | undefined;
	if (actual && actual.cuerpo_md === cuerpo) continue;
	guardarPagina(slug, actual?.titulo || titulo, cuerpo, null as unknown as number);
	hechos.push(`texto de «${slug}»`);
}

escribirContenido((base) => {
	const volanta = base.prepare("SELECT valor FROM ajustes WHERE clave = 'volanta'").get() as { valor: string } | undefined;
	if (volanta?.valor !== VOLANTA) {
		base.prepare("INSERT INTO ajustes (clave, valor) VALUES ('volanta', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor").run(VOLANTA);
		hechos.push('palabras clave');
	}
	const seccion = base.prepare("SELECT id FROM cv_secciones WHERE titulo LIKE '%xperiencia%' ORDER BY orden LIMIT 1").get() as { id: number } | undefined;
	const ya = base.prepare('SELECT 1 FROM cv_entradas WHERE titulo = ?').get(CV_CHASKA.titulo);
	if (seccion && !ya) {
		base.prepare('UPDATE cv_entradas SET orden = orden + 1 WHERE seccion_id = ?').run(seccion.id);
		base.prepare('INSERT INTO cv_entradas (seccion_id, titulo, lugar, periodo, detalle_md, orden) VALUES (?, ?, ?, ?, ?, 1)')
			.run(seccion.id, CV_CHASKA.titulo, CV_CHASKA.lugar, CV_CHASKA.periodo, CV_CHASKA.detalle);
		hechos.push('consultoría en Ch\'aska en el CV');
	}
});

console.log(hechos.length ? `Aplicado: ${hechos.join(', ')}.` : 'Nada que aplicar: la base ya tenía todo.');
