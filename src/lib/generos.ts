/**
 * El vocabulario cerrado de géneros y subgéneros de la biblioteca (Hermes, 30/12/2026). Es la misma lista de
 * docs/biblioteca-generos.md, que trae el criterio: para sumar un valor, se agrega en los dos lugares.
 */

export const GENEROS: Readonly<Record<string, readonly string[]>> = {
	Literatura: ['Novela', 'Cuento', 'Poesía', 'Teatro', 'Historieta', 'Antología', 'Ensayo', 'Epistolario', 'Ciencia ficción', 'Policial y suspenso', 'Fantástico y terror', 'Humor', 'Histórica'],
	Sociología: ['Teoría sociológica', 'Estructura social y desigualdad', 'Trabajo y empleo', 'Ciudad y territorio', 'Violencia y delito', 'Género y familia', 'Cultura y vida cotidiana', 'Migraciones', 'Organizaciones', 'Antropología', 'Metodología'],
	Economía: ['Teoría económica', 'Economía política', 'Macroeconomía', 'Desarrollo', 'Economía argentina', 'Economía latinoamericana', 'Historia económica', 'Finanzas', 'Economía laboral', 'Economía social y cooperativismo', 'Agro y ambiente'],
	Política: ['Teoría política', 'Marxismo y socialismo', 'Peronismo', 'Política argentina', 'Política latinoamericana', 'Movimientos sociales', 'Derechos humanos', 'Imperialismo y relaciones internacionales', 'Estado y políticas públicas'],
	Historia: ['Historia argentina', 'Historia latinoamericana', 'Historia universal', 'Historia del siglo XX', 'Historia antigua', 'Historia de las ideas'],
	Filosofía: ['Historia de la filosofía', 'Filosofía contemporánea', 'Epistemología', 'Filosofía del lenguaje', 'Ética', 'Estética'],
	Psicología: ['Psicoanálisis', 'Psicología social', 'Grupos y vínculos', 'Psicología cognitiva', 'Salud mental', 'Divulgación y autoayuda'],
	Comunicación: ['Teoría de la comunicación', 'Medios y periodismo', 'Comunicación institucional', 'Semiótica y lingüística', 'Opinión pública y propaganda', 'Tecnología y redes', 'Cine y audiovisual'],
	Educación: ['Pedagogía', 'Educación popular', 'Capacitación y gestión'],
	Ciencia: ['Estadística y datos', 'Divulgación científica', 'Historia de la ciencia', 'Ciencias naturales', 'Matemática'],
	Arte: ['Cine', 'Artes visuales', 'Artes escénicas', 'Música', 'Teoría del arte'],
	'Religión y espiritualidad': ['Religión', 'Espiritualidad'],
	'Periodismo y no ficción': ['Investigación periodística', 'Crónica', 'Biografía', 'Memorias y testimonio'],
};

export const NOMBRES_GENEROS = Object.keys(GENEROS);

/** La clasificación de un libro. Lo que no tiene, null (en la base, NULL). */
export type Clasificacion = { genero: string | null; subgenero: string | null; subgenero2: string | null };

/**
 * Valida una clasificación: el género, de la lista (o vacío); cada subgénero, de la lista de su género (o vacío). Sin
 * género no hay subgéneros, y el segundo no repite al primero.
 */
export const validarClasificacion = (genero: string, subgenero: string, subgenero2: string): { ok: true; valor: Clasificacion } | { ok: false; error: string } => {
	const g = genero.trim();
	let s1 = subgenero.trim();
	let s2 = subgenero2.trim();
	if (!g) {
		if (s1 || s2) return { ok: false, error: 'Elegí el género antes que el subgénero.' };
		return { ok: true, valor: { genero: null, subgenero: null, subgenero2: null } };
	}
	const lista = GENEROS[g];
	if (!lista) return { ok: false, error: 'Ese género no está en la lista.' };
	for (const s of [s1, s2]) if (s && !lista.includes(s)) return { ok: false, error: `«${s}» no es un subgénero de ${g}.` };
	if (!s1 && s2) [s1, s2] = [s2, ''];
	if (s2 === s1) s2 = '';
	return { ok: true, valor: { genero: g, subgenero: s1 || null, subgenero2: s2 || null } };
};
