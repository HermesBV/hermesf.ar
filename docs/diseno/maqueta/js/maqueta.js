// @ts-check
/**
 * @fileoverview Maqueta de hermesf.ar v2. Todo el estado sale del hash de la URL, así cada pantalla se puede volver
 * a pedir por su nombre (ver escenas.json). Todo texto se escapa como si viniera de afuera.
 */
(() => {
	'use strict';

	/** @type {any} */
	const DATOS = /** @type {any} */ (window).DATOS;
	const app = /** @type {HTMLElement} */ (document.getElementById('app'));

	// --- Utilidades ---------------------------------------------------------------------------------------------

	/** @param {unknown} texto */
	const esc = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);

	/** @param {string} texto */
	const normalizar = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

	/** @param {string} texto */
	const hash32 = (texto) => {
		let h = 2166136261;
		for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
		return h >>> 0;
	};

	/** @returns {Record<string,string>} */
	const leerHash = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));

	/** @param {Record<string,string|undefined>} cambios */
	const conHash = (cambios) => {
		const actual = new URLSearchParams(location.hash.slice(1));
		for (const [k, v] of Object.entries(cambios)) {
			if (v === undefined || v === '') actual.delete(k);
			else actual.set(k, v);
		}
		return '#' + actual.toString();
	};

	const fechaCorta = (/** @type {string} */ iso) => {
		const [a, m, d] = iso.split('-');
		const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
		return `${Number(d)} ${meses[Number(m) - 1]} ${a}`;
	};

	// --- Íconos (trazo, 24×24) ---------------------------------------------------------------------------------

	const trazo = (/** @type {string} */ d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
	const IC = {
		llave: trazo('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>'),
		huella: trazo('<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/>'),
		lupa: trazo('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
		estante: trazo('<path d="M4 4v15M8 6v13M12 4v15M15.5 6.5l3.5 12.2M3 20h18"/>'),
		lista: trazo('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
		luna: trazo('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
		sol: trazo('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
		menu: trazo('<path d="M4 7h16M4 12h16M4 17h10"/>'),
		cerrar: trazo('<path d="M6 6l12 12M18 6L6 18"/>'),
		casa: trazo('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'),
		libro: trazo('<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h10"/>'),
		personas: trazo('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>'),
		escudo: trazo('<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
		pluma: trazo('<path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14 7l3 3"/>'),
		documento: trazo('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>'),
		subir: trazo('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
		copiar: trazo('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
		salir: trazo('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>'),
		telefono: trazo('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
		compu: trazo('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M2 20h20"/>'),
		mas: trazo('<path d="M12 5v14M5 12h14"/>'),
		devolver: trazo('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
	};

	// --- Datos derivados ---------------------------------------------------------------------------------------

	/** @typedef {{id:number,titulo:string,autor:string,editorial:string,anio:string,pais:string,prestado:boolean,aQuien?:string,desde?:string,color:string,decada:number,iPais:number,ancho:number,alto:number}} Libro */

	const PAISES_COLOR = ['Argentina', 'España', 'México', 'Uruguay', 'Chile'];
	const DECADAS = ['Sin año', 'Hasta 1950', '1960', '1970', '1980', '1990', '2000', '2010', '2020'];
	/** @param {string} anio */
	const decadaDe = (anio) => {
		const a = parseInt(anio, 10);
		if (!a) return 0;
		if (a < 1960) return 1;
		return Math.min(8, Math.floor((a - 1960) / 10) + 2);
	};
	/** Cómo se colorean los lomos: «decada» (por omisión), «pais» o «tela» (al azar, como telas de encuadernación). */
	let modoColor = 'decada';
	/** @param {Libro} l */
	const col = (l) => modoColor === 'pais' ? `var(--pais-${l.iPais})` : modoColor === 'tela' ? l.color : `var(--decada-${l.decada})`;

	/** @type {Libro[]} */
	const LIBROS = DATOS.libros.map((/** @type {any[]} */ f) => {
		const h = hash32(f[1] + f[2]);
		return {
			id: f[0], titulo: f[1], autor: f[2], editorial: f[3], anio: f[4], pais: f[5], prestado: f[6] === 1,
			aQuien: f[7], desde: f[8],
			color: `var(--lomo-${(h % 10) + 1})`,
			decada: decadaDe(f[4]),
			iPais: PAISES_COLOR.includes(f[5]) ? PAISES_COLOR.indexOf(f[5]) + 1 : 6,
			ancho: Math.round(Math.min(50, 24 + f[1].length * 0.32 + (h % 7))),
			alto: 150 + ((h >>> 4) % 46),
		};
	});
	const porId = new Map(LIBROS.map((l) => [l.id, l]));

	const ESCRITOS = [
		{ fecha: 'Agosto 2026', tipo: 'Informe de coyuntura N° 16 · IIEP', titulo: 'Propuesta de reformas del BCRA y la regla fiscal', min: 9 },
		{ fecha: 'Julio 2026', tipo: 'Informe de coyuntura N° 15 · IIEP', titulo: 'El PBI sigue creciendo de forma asimétrica', min: 11 },
		{ fecha: 'Junio 2026', tipo: 'Informe de coyuntura N° 14 · IIEP', titulo: 'Las reservas crecen, pero todavía no hay acceso al mercado internacional de deuda', min: 12 },
		{ fecha: '2025', tipo: 'Ponencia · XVI Jornadas de Sociología', titulo: 'Crisis y violencia. Hacia una reformulación crítica del fenómeno Bukele', min: 38 },
		{ fecha: '2024', tipo: 'Ponencia · XII Jornadas de Sociología, UNLP', titulo: 'Estructura social y económica de El Salvador (1931 – 2023)', min: 27 },
	];

	const PRESENTACIONES = [
		{ titulo: 'Índice multidimensional de incertidumbre', dato: 'Seminario UCA · Septiembre 2026', nota: 'Aplicación a la formación de activos externos en hogares y debate epistemológico' },
		{ titulo: 'Consecuencias de la política macro de Javier Milei', dato: 'Facultad de Economía, UNAM · Mayo 2026', nota: 'Presentación en el intercambio UBA-INT' },
	];

	// --- Piezas comunes ----------------------------------------------------------------------------------------

	const barra = (/** @type {string} */ vista, /** @type {string} */ tema) => {
		const nav = [['inicio', 'Inicio'], ['cv', 'CV'], ['escritos', 'Escritos'], ['presentaciones', 'Presentaciones'], ['biblioteca', 'vBiblioteca']];
		return `<header class="barra"><div class="envoltura barra__dentro">
			<a class="marca" href="#vista=inicio"><span class="marca__sello">hf</span><span class="marca__nombre">Hermes Fernández</span></a>
			<nav class="navegacion" aria-label="Secciones">${nav.map(([v, t]) => `<a href="#vista=${v}" ${v === vista ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
			<a class="atajo" href="${conHash({ buscar: '1' })}" aria-label="Buscar en todo el sitio">${IC.lupa}<span>Buscar</span><kbd>Ctrl K</kbd></a>
			<button class="boton-icono" data-alternar-tema aria-label="Cambiar a tema ${tema === 'oscuro' ? 'claro' : 'oscuro'}">${tema === 'oscuro' ? IC.sol : IC.luna}</button>
			<a class="boton-icono boton-menu" href="${conHash({ menu: '1' })}" aria-label="Abrir el menú">${IC.menu}</a>
		</div></header>`;
	};

	const pie = () => `<footer class="pie"><div class="envoltura pie__dentro">
		<span>© 2026 Hermes Fernández</span>
		<a href="#">hermesbv21@gmail.com</a><a href="#">LinkedIn</a><a href="#">GitHub</a>
		<a class="pie__acceso" href="#vista=ingresar">${IC.llave}Acceso</a>
	</div></footer>`;

	const lomo = (/** @type {Libro} */ l, /** @type {boolean} */ estatico = false) =>
		`<button class="lomo ${l.prestado ? 'lomo--prestado' : ''}" ${estatico ? 'tabindex="-1" aria-hidden="true"' : `data-libro="${l.id}"`}
			style="--color-lomo:${col(l)};--ancho:${l.ancho}px;--alto:${l.alto}px" title="${esc(l.titulo)} — ${esc(l.autor)}">
			${l.prestado ? '<span class="lomo__cinta"></span>' : ''}
			<span class="lomo__titulo">${esc(l.titulo)}</span>
			<span class="lomo__autor">${esc(l.autor.split(',')[0])}</span>
			${estatico ? '' : `<span class="solo-lector">${l.prestado ? 'Prestado' : 'En casa'}</span>`}
		</button>`;

	const estado = (/** @type {Libro} */ l) => l.prestado
		? '<span class="estado estado--prestado">Prestado</span>'
		: '<span class="estado estado--casa">En casa</span>';

	// --- Vistas públicas ---------------------------------------------------------------------------------------

	const vistaInicio = () => {
		const muestra = LIBROS.filter((_, i) => i % 7 === 3).slice(0, 48);
		return `<main class="envoltura">
		<section class="portada">
			<div>
				<p class="volanta">Sociología · Economía · Datos</p>
				<h1 class="portada__nombre">Hermes <em>Fernández</em></h1>
				<p class="portada__bajada">Coordino los datos del área Macro del IIEP (FCE-UBA), enseño macroeconomía y estudio la estructura social y económica de América Latina.</p>
				<div class="portada__contacto">
					<a class="boton" href="#vista=escritos">Leer mis escritos</a>
					<a class="boton boton--secundario" href="#vista=cv">Ver el CV</a>
				</div>
			</div>
			<figure class="retrato" style="margin:0"><div class="retrato__marco"><img src="img/foto.jpg" alt="Hermes Fernández" width="627" height="541"></div></figure>
		</section>

		<section class="ahora" aria-label="Hoy">
			<div class="ahora__item"><p class="volanta">Desde 2026</p><p class="ahora__cargo">Coordinador de Datos del Área Macro</p><p class="ahora__lugar">IIEP · FCE-UBA · Series Macro</p></div>
			<div class="ahora__item"><p class="volanta">Desde 2025</p><p class="ahora__cargo">Docente en Tópicos de Macroeconomía Avanzada</p><p class="ahora__lugar">Lic. en Economía · FCE-UBA</p></div>
			<div class="ahora__item"><p class="volanta">Desde 2024</p><p class="ahora__cargo">Becario Estímulo UBACyT</p><p class="ahora__lugar">Indicadores macro para la economía argentina</p></div>
		</section>

		<section class="bloque">
			<div class="bloque__cabeza"><h2 class="titulo-seccion">Escritos recientes</h2><a class="enlace-flecha" href="#vista=escritos">Todos los escritos</a></div>
			<ul class="escritos">${ESCRITOS.map((e) => `<li class="escrito">
				<span class="escrito__fecha">${esc(e.fecha)}</span>
				<h3 class="escrito__titulo">${esc(e.titulo)}<span class="escrito__tipo">${esc(e.tipo)}</span></h3>
				<span><span class="lectura">${e.min} min</span> · <a class="escrito__pdf" href="#">PDF</a></span></li>`).join('')}</ul>
		</section>

		<section class="bloque">
			<div class="bloque__cabeza"><h2 class="titulo-seccion">Presentaciones</h2><a class="enlace-flecha" href="#vista=presentaciones">Todas</a></div>
			<div class="tarjetas">${PRESENTACIONES.map((p) => `<a class="tarjeta" href="#">
				<p class="volanta" style="margin:0">${esc(p.dato)}</p>
				<h3 class="tarjeta__titulo">${esc(p.titulo)}</h3>
				<p class="tarjeta__dato">${esc(p.nota)}</p></a>`).join('')}</div>
		</section>

		<section class="banda-biblioteca">
			<div>
				<p class="volanta">vBiblioteca</p>
				<h2 class="banda-biblioteca__titulo">Mi biblioteca, abierta</h2>
			</div>
			<div class="banda-biblioteca__cifras">
				<span><b class="cifra">${DATOS.resumen.libros}</b>libros</span>
				<span><b class="cifra">${DATOS.resumen.paises}</b>países de edición</span>
				<span><b class="cifra">${DATOS.resumen.prestados}</b>prestados ahora</span>
			</div>
			<a class="boton" href="#vista=biblioteca">Recorrer el estante</a>
			<div class="banda-biblioteca__lomos" aria-hidden="true">${muestra.map((l) => lomo(l, true)).join('')}</div>
		</section>
		</main>${pie()}`;
	};

	const LEYENDO = LIBROS.find((l) => l.titulo.startsWith('Los senderos de Foucault')) || LIBROS[3];
	/** Serie inventada para la maqueta: el sitio real la trae de Series Macro. */
	const SERIE_EJEMPLO = [2.7, 2.4, 3.7, 2.8, 2.9, 1.5, 1.9, 1.9, 2.1, 2.3, 2.5, 2.1];

	const chispa = (/** @type {number[]} */ serie) => {
		const max = Math.max(...serie), min = Math.min(...serie);
		const puntos = serie.map((v, i) => [(i / (serie.length - 1)) * 200, 40 - ((v - min) / (max - min)) * 34 - 3]);
		const [ux, uy] = puntos[puntos.length - 1];
		return `<svg class="chispa" viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true"><polyline points="${puntos.map((p) => p.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${ux}" cy="${uy}" r="3.5" fill="currentColor"/></svg>`;
	};

	const flecha = `<span class="celda__flecha">${trazo('<path d="M5 12h14M13 6l6 6-6 6"/>')}</span>`;

	const vistaInicioBento = () => {
		const muestra = LIBROS.filter((_, i) => i % 7 === 3).slice(0, 40);
		const e = ESCRITOS[0];
		return `<main class="envoltura">
		<section class="bento" aria-label="Presentación">
			<div class="celda celda--bio">
				<div class="celda__retrato"><img src="img/foto.jpg" alt="Hermes Fernández" width="627" height="541"></div>
				<div><p class="volanta">Sociología · Economía · Datos</p>
				<h1 class="celda__nombre">Hermes <em>Fernández</em></h1></div>
				<p class="portada__bajada" style="margin:0">Coordino los datos del área Macro del IIEP (FCE-UBA), enseño macroeconomía y estudio la estructura social y económica de América Latina.</p>
				<div class="portada__contacto"><a class="boton" href="#vista=cv">Ver el CV</a><a class="boton boton--secundario" href="#vista=escritos">Escritos</a></div>
			</div>
			<a class="celda celda--esc" href="#">
				<p class="volanta">Último escrito · ${esc(e.fecha)}</p>
				<h2 class="celda__titulo" style="font-size:var(--texto-xl)">${esc(e.titulo)}</h2>
				<div class="celda__pie"><p class="celda__meta">${esc(e.tipo)} · ${e.min} min de lectura</p>${flecha}</div>
			</a>
			<a class="celda celda--ley" href="${conHash({ vista: 'biblioteca', libro: String(LEYENDO.id) })}">
				<p class="volanta">Leyendo ahora</p>
				<div class="tapa-mini" style="--color-lomo:${col(LEYENDO)}"><small>${esc(LEYENDO.autor)}</small><b>${esc(LEYENDO.titulo)}</b><small>${esc(LEYENDO.editorial)}</small></div>
				<p class="celda__meta" style="margin-top:auto">${esc(LEYENDO.titulo)} · ${esc(LEYENDO.autor)}</p>
			</a>
			<a class="celda celda--dat" href="#">
				<p class="volanta">Series Macro · IPC</p>
				<p class="dato-grande cifra">2,1<small> % mensual</small></p>
				${chispa(SERIE_EJEMPLO)}
				<p class="celda__meta">Noviembre 2026 · <span class="etiqueta-ejemplo">dato de ejemplo</span></p>
			</a>
			<a class="celda celda--bib" href="#vista=biblioteca">
				<div class="celda__pie" style="margin:0"><p class="volanta">vBiblioteca</p>${flecha}</div>
				<h2 class="celda__titulo" style="font-size:var(--texto-xl)">${DATOS.resumen.libros} libros de ${DATOS.resumen.paises} países</h2>
				<div class="banda-biblioteca__lomos" aria-hidden="true">${muestra.map((l) => lomo(l, true)).join('')}</div>
			</a>
			<div class="celda celda--con">
				<p class="volanta">Escribime</p>
				<ul class="contacto-lista"><li><a href="#">Correo</a></li><li><a href="#">LinkedIn</a></li><li><a href="#">GitHub</a></li></ul>
			</div>
		</section>
		<section class="bloque">
			<div class="bloque__cabeza"><h2 class="titulo-seccion">Escritos recientes</h2><a class="enlace-flecha" href="#vista=escritos">Todos los escritos</a></div>
			<ul class="escritos">${ESCRITOS.slice(1).map((x) => `<li class="escrito">
				<span class="escrito__fecha">${esc(x.fecha)}</span>
				<h3 class="escrito__titulo">${esc(x.titulo)}<span class="escrito__tipo">${esc(x.tipo)}</span></h3>
				<span><span class="lectura">${x.min} min</span> · <a class="escrito__pdf" href="#">PDF</a></span></li>`).join('')}</ul>
		</section>
		<section class="bloque">
			<div class="bloque__cabeza"><h2 class="titulo-seccion">Presentaciones</h2><a class="enlace-flecha" href="#vista=presentaciones">Todas</a></div>
			<div class="tarjetas">${PRESENTACIONES.map((p) => `<a class="tarjeta" href="#">
				<p class="volanta" style="margin:0">${esc(p.dato)}</p>
				<h3 class="tarjeta__titulo">${esc(p.titulo)}</h3>
				<p class="tarjeta__dato">${esc(p.nota)}</p></a>`).join('')}</div>
		</section>
		</main>${pie()}`;
	};

	/** @param {Record<string,string>} h */
	const filtrar = (h) => {
		const q = normalizar(h.q || '');
		let lista = LIBROS.filter((l) =>
			(!q || normalizar(`${l.titulo} ${l.autor} ${l.editorial}`).includes(q)) &&
			(!h.pais || l.pais === h.pais) &&
			(!h.estado || (h.estado === 'prestado') === l.prestado) &&
			(!h.decada || String(l.decada) === h.decada));
		const orden = h.orden || 'autor';
		const clave = (/** @type {Libro} */ l) => orden === 'anio' ? (l.anio || '9999') : normalizar(orden === 'titulo' ? l.titulo : l.autor);
		lista = [...lista].sort((a, b) => clave(a).localeCompare(clave(b), 'es'));
		return lista;
	};

	/** @param {Record<string,string>} h */
	const resultados = (h) => {
		const lista = filtrar(h);
		const modo = h.modo || 'estante';
		const fichas = [
			h.q ? `<span class="ficha-filtro">«${esc(h.q)}»<a href="${conHash({ q: '' })}" aria-label="Quitar la búsqueda">×</a></span>` : '',
			h.pais ? `<span class="ficha-filtro">${esc(h.pais)}<a href="${conHash({ pais: '' })}" aria-label="Quitar el país">×</a></span>` : '',
			h.decada ? `<span class="ficha-filtro">${esc(DECADAS[Number(h.decada)] || '')}<a href="${conHash({ decada: '' })}" aria-label="Quitar la década">×</a></span>` : '',
			h.estado ? `<span class="ficha-filtro">${h.estado === 'prestado' ? 'Prestados' : 'En casa'}<a href="${conHash({ estado: '' })}" aria-label="Quitar el estado">×</a></span>` : '',
		].join('');
		const recuento = `<p class="recuento" aria-live="polite"><span><b class="cifra">${lista.length}</b> ${lista.length === 1 ? 'libro' : 'libros'}</span>${fichas}</p>`;
		if (!lista.length) {
			return recuento + `<div class="caja" style="text-align:center;padding:var(--esp-7)"><p class="caja__titulo">No hay libros con esa búsqueda</p><p class="caja__nota">Probá con el apellido del autor o con una palabra del título. <a href="#vista=biblioteca">Ver todos</a></p></div>`;
		}
		if (modo === 'lista') {
			return recuento + `<table class="tabla-libros"><thead><tr><th>Título</th><th>Autor</th><th>Editorial</th><th>Año</th><th>País</th><th>Estado</th></tr></thead><tbody>
				${lista.map((l) => `<tr data-libro="${l.id}"><td class="col-titulo" style="--color-lomo:${col(l)}"><i></i>${esc(l.titulo)}</td><td>${esc(l.autor)}</td><td>${esc(l.editorial)}</td><td class="col-anio">${esc(l.anio)}</td><td>${esc(l.pais)}</td><td>${estado(l)}</td></tr>`).join('')}
				</tbody></table>
				<ul class="lista-tarjetas">${lista.map((l) => `<li class="libro-renglon" data-libro="${l.id}" style="--color-lomo:${col(l)}"><i></i><div><b>${esc(l.titulo)}</b><small>${esc(l.autor)} · ${esc(l.anio)} ${estado(l)}</small></div></li>`).join('')}</ul>`;
		}
		return recuento + `<div class="estante">${lista.map((l) => `<div class="hueco">${lomo(l)}</div>`).join('')}</div>`;
	};

	const estadisticas = () => {
		const porDecada = DECADAS.map((_, i) => LIBROS.filter((l) => l.decada === i).length);
		const decadas = DECADAS.slice(1).map((nombre, j) => ({ nombre, i: j + 1, n: porDecada[j + 1] }));
		const max = Math.max(...decadas.map((d) => d.n));
		const leyenda = modoColor === 'pais'
			? [...PAISES_COLOR, 'Otros'].map((p, i) => `<span><i style="--color-lomo:var(--pais-${i + 1})"></i>${esc(p)}</span>`).join('')
			: modoColor === 'decada' ? '<span>Más viejo</span><span>' + decadas.map((d) => `<i style="--color-lomo:var(--decada-${d.i})"></i>`).join('') + '</span><span>más nuevo</span>' : '';
		return `<section class="estadisticas" aria-label="La biblioteca en números">
			<div class="estadisticas__cifras">
				<div><b class="cifra">${DATOS.resumen.libros}</b><span>libros</span></div>
				<div><b class="cifra">${DATOS.resumen.paises}</b><span>países</span></div>
				<div><b class="cifra">${decadas.filter((d) => d.n).length}</b><span>décadas</span></div>
				<div><b class="cifra">${DATOS.resumen.prestados}</b><span>prestados</span></div>
			</div>
			<div class="histograma" role="list" aria-label="Libros por década de edición">${decadas.map((d) => `<a role="listitem" href="${conHash({ decada: String(d.i) })}" title="${esc(d.nombre)}: ${d.n} libros"><i style="height:${Math.max(4, (d.n / max) * 100)}%;--color-lomo:${modoColor === 'decada' ? `var(--decada-${d.i})` : 'var(--marca-vivo)'}"></i><span>${esc(d.nombre.replace('Hasta ', '≤'))}</span></a>`).join('')}</div>
			${leyenda ? `<div class="leyenda-color" style="grid-column:1/-1">${leyenda}</div>` : ''}
		</section>`;
	};

	/** @param {Record<string,string>} h */
	const vistaBiblioteca = (h) => {
		const modo = h.modo || 'estante';
		return `<main class="envoltura">
		<header class="cabeza-pagina">
			<p class="volanta">vBiblioteca</p>
			<h1 class="titulo-pagina">Los libros de <em>mi casa</em></h1>
			<p class="bajada">Los que tienen la cinta están prestados.</p>
		</header>
		${estadisticas()}
		<div class="buscador"><div class="buscador__fila">
			<label class="buscador__caja">${IC.lupa}<span class="solo-lector">Buscar</span>
				<input class="entrada" id="busqueda" type="search" placeholder="Título, autor o editorial" value="${esc(h.q || '')}" autocomplete="off"></label>
			<div class="buscador__filtros">
				<select class="selector" data-filtro="pais" aria-label="País"><option value="">Todos los países</option>${DATOS.paises.map((/** @type {string} */ p) => `<option ${p === h.pais ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
				<select class="selector" data-filtro="estado" aria-label="Estado"><option value="">En casa y prestados</option><option value="casa" ${h.estado === 'casa' ? 'selected' : ''}>Solo en casa</option><option value="prestado" ${h.estado === 'prestado' ? 'selected' : ''}>Solo prestados</option></select>
				<select class="selector" data-filtro="orden" aria-label="Orden"><option value="autor">Por autor</option><option value="titulo" ${h.orden === 'titulo' ? 'selected' : ''}>Por título</option><option value="anio" ${h.orden === 'anio' ? 'selected' : ''}>Por año</option></select>
				<select class="selector" data-filtro="color" aria-label="Color de los lomos"><option value="">Color por década</option><option value="pais" ${h.color === 'pais' ? 'selected' : ''}>Color por país</option><option value="tela" ${h.color === 'tela' ? 'selected' : ''}>Color de tela</option></select>
				<div class="conmutador" role="group" aria-label="Vista">
					<button data-modo="estante" aria-pressed="${modo === 'estante'}">${IC.estante}<span>Estante</span></button>
					<button data-modo="lista" aria-pressed="${modo === 'lista'}">${IC.lista}<span>Lista</span></button>
				</div>
			</div>
		</div></div>
		<div id="resultados">${resultados(h)}</div>
		</main>${pie()}`;
	};

	/** @param {Libro} l */
	const ficha = (l) => `<div class="velo" data-cerrar-ficha>
		<article class="ficha" role="dialog" aria-modal="true" aria-labelledby="ficha-titulo">
			<div class="ficha__tapa" style="--color-lomo:${col(l)}">
				<span class="ficha__tapa-autor">${esc(l.autor)}</span>
				<div><div class="ficha__tapa-filete"></div><p class="ficha__tapa-titulo">${esc(l.titulo)}</p><div class="ficha__tapa-filete"></div></div>
				<span class="ficha__tapa-autor">${esc(l.editorial)}</span>
			</div>
			<div class="ficha__cuerpo">
				<a class="boton-icono ficha__cerrar" href="${conHash({ libro: '' })}" aria-label="Cerrar">${IC.cerrar}</a>
				<h2 class="ficha__titulo" id="ficha-titulo">${esc(l.titulo)}</h2>
				<p class="ficha__autor">${esc(l.autor)}</p>
				<dl class="datos">
					<dt>Editorial</dt><dd>${esc(l.editorial) || '—'}</dd>
					<dt>Año</dt><dd class="cifra">${esc(l.anio) || '—'}</dd>
					<dt>País</dt><dd>${esc(l.pais) || '—'}</dd>
					<dt>Estado</dt><dd>${estado(l)}</dd>
				</dl>
				<p class="ficha__nota">${l.prestado ? 'Este libro está prestado. Si lo querés leer, escribime y te aviso cuando vuelva.' : '¿Te interesa? Escribime y vemos.'}</p>
			</div>
		</article></div>`;

	const vistaSimple = (/** @type {string} */ titulo) => `<main class="envoltura"><header class="cabeza-pagina"><h1 class="titulo-pagina">${esc(titulo)}</h1><p class="bajada">Esta página se migra tal cual del sitio actual, con el mismo sistema visual. No forma parte de esta vuelta de la maqueta.</p></header></main>${pie()}`;

	/** @param {Record<string,string>} h */
	const vistaIngresar = (h) => `<main class="envoltura acceso"><div class="acceso__tarjeta">
		<span class="marca__sello acceso__sello">hf</span>
		<h1 class="titulo-seccion">Acceso</h1>
		<p class="acceso__texto">Entrá con la llave de acceso de tu teléfono o tu compu: la huella, la cara o el PIN.</p>
		${h.error ? `<div class="aviso aviso--alerta" role="alert" style="text-align:left"><b>No se pudo usar la llave</b>Se canceló o este dispositivo no tiene una llave para hermesf.ar. Probá de nuevo o usá la contraseña y el código.</div>` : ''}
		<button class="boton boton--grande boton--ancho">${IC.huella}Entrar con llave de acceso</button>
		<div class="acceso__o">o</div>
		<details ${h.paso === 'clave' ? 'open' : ''}><summary>Entrar con contraseña y código</summary>
			<form>
				<label class="campo"><span>Usuario</span><input class="entrada" autocomplete="username webauthn" value="${h.paso === 'clave' ? 'hermes' : ''}"></label>
				<label class="campo"><span>Contraseña</span><input class="entrada" type="password" autocomplete="current-password" value="${h.paso === 'clave' ? 'xxxxxxxxxxxxxxxx' : ''}"></label>
				<label class="campo"><span>Código de 6 números</span><input class="entrada entrada--codigo" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" maxlength="6"><small>De tu app de códigos. Sin el celular, usá un código de recuperación.</small></label>
				<button class="boton boton--secundario boton--ancho" type="button">Entrar</button>
			</form>
		</details>
		<p class="acceso__pie">No hay registro abierto. Si Hermes te invitó, entrá por el link que te mandó.</p>
	</div></main>`;

	/** @param {Record<string,string>} h */
	const vistaInvitacion = (h) => h.estado === 'vencida'
		? `<main class="envoltura acceso"><div class="acceso__tarjeta">
			<span class="marca__sello acceso__sello">hf</span>
			<h1 class="titulo-seccion">Este link ya no sirve</h1>
			<p class="acceso__texto">La invitación venció o ya se usó. Cada link sirve una sola vez y por un tiempo.</p>
			<p class="acceso__ayuda">Pedile a Hermes uno nuevo.</p>
			<a class="boton boton--secundario boton--ancho" href="#vista=inicio">Ir al inicio</a></div></main>`
		: `<main class="envoltura acceso invitacion"><div class="acceso__tarjeta">
			<span class="marca__sello acceso__sello">hf</span>
			<h1 class="titulo-seccion">Hermes te invitó</h1>
			<div class="invitacion__rol">${IC.libro}<b>Editora de la vBiblioteca</b><span>Podés cargar y editar libros y anotar préstamos. Lo demás del sitio no cambia.</span></div>
			<form class="campo" style="gap:var(--esp-4)">
				<label class="campo"><span>¿Cómo te llamás?</span><input class="entrada" value="Lucía Martínez" autocomplete="name"><small>Así te ve Hermes en el panel y en el registro.</small></label>
				<button class="boton boton--grande boton--ancho" type="button">${IC.huella}Crear mi llave de acceso</button>
			</form>
			<details><summary>Mi dispositivo no tiene llaves de acceso</summary>
				<form><p class="acceso__ayuda" style="text-align:left">Elegí una contraseña de 12 caracteres o más. Después vas a escanear un código con una app como Google Authenticator o Aegis.</p>
				<label class="campo"><span>Contraseña</span><input class="entrada" type="password" autocomplete="new-password"></label>
				<button class="boton boton--secundario boton--ancho" type="button">Seguir</button></form>
			</details>
			<p class="acceso__pie">Este link es de un solo uso y vence el 29 dic. No lo compartas.</p>
		</div></main>`;

	// --- Panel --------------------------------------------------------------------------------------------------

	const SECCIONES_PANEL = [
		['resumen', 'Resumen', IC.casa], ['contenido', 'Contenido', IC.pluma], ['escritos', 'Escritos', IC.documento],
		['personas', 'Personas', IC.personas], ['seguridad', 'Seguridad', IC.escudo],
	];

	const panelResumen = (/** @type {Record<string,string>} */ h) => {
		const prestados = LIBROS.filter((l) => l.prestado).slice(0, 5);
		return `<div class="panel__cabeza"><div><p class="volanta">Martes 22 de diciembre</p><h1 class="titulo-pagina">Hola, <em>Hermes</em></h1></div>
			<a class="boton boton--secundario" href="#vista=biblioteca">Ver el sitio</a></div>
		<div class="cifras">
			<div class="cifra-tarjeta"><b>${DATOS.resumen.libros}</b><span>libros</span></div>
			<div class="cifra-tarjeta"><b>${DATOS.resumen.prestados}</b><span>prestados</span></div>
			<div class="cifra-tarjeta"><b>4</b><span>cargados en diciembre</span></div>
			<div class="cifra-tarjeta"><b>3</b><span>personas con acceso</span></div>
		</div>
		${h.aviso === 'guardado' ? `<div class="aviso" role="status"><b>Agregado a la biblioteca</b>«La gran transformación», de Polanyi, K. Ya se ve en el estante. <a href="#">Deshacer</a></div>` : ''}
		<div class="dos-columnas">
			<section class="caja">
				<div class="caja__cabeza"><h2 class="caja__titulo">Cargar un libro</h2><a class="enlace-flecha" href="#">Importar el Excel</a></div>
				<form class="formulario">
					<label class="campo"><span>Título</span><input class="entrada" value="La gran transformación"></label>
					<label class="campo campo--mitad"><span>Autor</span><input class="entrada" value="Polanyi, K." list="autores"><small>Apellido, inicial. Te sugiere los que ya están.</small></label>
					<label class="campo campo--mitad"><span>Editorial</span><input class="entrada" value="Fondo de Cultura Económica"></label>
					<label class="campo campo--tercio"><span>Año</span><input class="entrada" inputmode="numeric" value="2017"></label>
					<label class="campo campo--tercio"><span>País</span><input class="entrada" value="México"></label>
					<label class="campo campo--tercio"><span>Prestado a</span><input class="entrada" placeholder="Nadie"></label>
					<div class="formulario__acciones"><button class="boton" type="button">Guardar libro</button><button class="boton boton--secundario" type="button">Guardar y cargar otro</button></div>
				</form>
			</section>
			<section class="caja">
				<div class="caja__cabeza"><h2 class="caja__titulo">Préstamos abiertos</h2><span class="caja__nota">Solo los ves vos y los editores</span></div>
				<ul class="renglones">${prestados.map((l) => `<li class="renglon"><span class="lomo-mini" style="--color-lomo:${col(l)}"></span>
					<span class="renglon__texto"><b>${esc(l.titulo)}</b><small>A ${esc(l.aQuien)} · desde el ${fechaCorta(l.desde || DATOS.hoy)}</small></span>
					<button class="boton boton--secundario boton--chico" type="button">${IC.devolver}Volvió</button></li>`).join('')}</ul>
				<a class="enlace-flecha" href="#">Los ${DATOS.resumen.prestados} préstamos</a>
			</section>
		</div>
		<section class="caja">
			<h2 class="caja__titulo">Últimos movimientos</h2>
			<ul class="renglones">
				<li class="renglon"><span class="renglon__icono">${IC.libro}</span><span class="renglon__texto"><b>Lucía M. cargó «Los condenados de la tierra»</b><small>Hoy, 11:42</small></span></li>
				<li class="renglon"><span class="renglon__icono">${IC.devolver}</span><span class="renglon__texto"><b>Volvió «El capital. Tomo 1. Volumen 2.»</b><small>Ayer, 19:05 · lo anotaste vos</small></span></li>
				<li class="renglon"><span class="renglon__icono">${IC.pluma}</span><span class="renglon__texto"><b>Editaste la página de inicio</b><small>20 dic, 10:14 · versión 12</small></span></li>
			</ul>
		</section>`;
	};

	const panelContenido = (/** @type {Record<string,string>} */ h) => `<div class="panel__cabeza"><div><p class="volanta">Contenido</p><h1 class="titulo-pagina">Textos del <em>sitio</em></h1></div></div>
		<nav class="contenidos" aria-label="Qué editar"><a href="#" aria-current="page">Inicio</a><a href="#">CV</a><a href="#">vBiblioteca</a><a href="#">Presentaciones</a><a href="#">Pie y contacto</a></nav>
		<section class="editor" data-vista-editor="${h.editor || 'fuente'}">
			<div class="editor__barra" role="toolbar" aria-label="Formato">
				<button type="button" title="Título">T</button><button type="button" title="Negrita">B</button><button type="button" title="Cursiva"><i>I</i></button>
				<span class="separador"></span><button type="button" title="Enlace">🔗</button><button type="button" title="Lista">•</button><button type="button" title="Imagen">▣</button>
				<div class="conmutador" role="group" aria-label="Mostrar"><button aria-pressed="${(h.editor || 'fuente') === 'fuente'}">Markdown</button><button aria-pressed="${h.editor === 'vista'}">Vista previa</button></div>
			</div>
			<pre class="editor__fuente" contenteditable="true" spellcheck="true" aria-label="Texto en Markdown"><span class="md">## </span>Sociología · Economía · Datos

Coordino los datos del área Macro del <span class="md">[</span>IIEP<span class="md">](https://iiep.econ.uba.ar)</span> (FCE-UBA), enseño macroeconomía y estudio la estructura social y económica de América Latina.

<span class="md">**</span>Ahora:<span class="md">**</span> informes mensuales de coyuntura y la web app <span class="md">[</span>Series Macro<span class="md">](https://seriesmacro.ar)</span>.</pre>
			<div class="editor__vista"><span class="etiqueta-vista">Así se ve en el sitio</span>
				<h2>Sociología · Economía · Datos</h2>
				<p>Coordino los datos del área Macro del <a href="#">IIEP</a> (FCE-UBA), enseño macroeconomía y estudio la estructura social y económica de América Latina.</p>
				<p><b>Ahora:</b> informes mensuales de coyuntura y la web app <a href="#">Series Macro</a>.</p>
			</div>
			<div class="editor__pie"><small>Última versión: 20 dic, 10:14 · 12 versiones guardadas</small>
				<button class="boton boton--secundario boton--chico" type="button">Versiones</button>
				<button class="boton boton--chico" type="button">Guardar y publicar</button></div>
		</section>`;

	const panelEscritos = () => `<div class="panel__cabeza"><div><p class="volanta">Contenido</p><h1 class="titulo-pagina">Escritos y <em>presentaciones</em></h1></div></div>
		<section class="caja">
			<div class="soltar">${IC.subir}<b>Soltá acá un PDF o una presentación</b><small>PDF, PPTX o imágenes, hasta 40 MB. También podés <a href="#">elegir un archivo</a>.</small></div>
			<div class="subiendo"><div class="renglon" style="border:0;padding:0"><span class="renglon__icono">${IC.documento}</span><span class="renglon__texto"><b>Informe macroeconómico N 17.pdf</b><small>Subiendo… 1,7 de 2,6 MB</small></span></div><div class="barra-progreso"><i></i></div></div>
		</section>
		<section class="caja">
			<div class="caja__cabeza"><h2 class="caja__titulo">Publicados</h2><span class="caja__nota">Arrastrá para cambiar el orden</span></div>
			<div class="desliza"><table class="tabla-simple"><thead><tr><th>Título</th><th>Tipo</th><th>Fecha</th><th></th></tr></thead><tbody>
			${ESCRITOS.map((e) => `<tr><td><b>${esc(e.titulo)}</b></td><td class="tenue">${esc(e.tipo.split(' · ')[0])}</td><td class="tenue">${esc(e.fecha)}</td><td><button class="boton boton--secundario boton--chico" type="button">Editar</button></td></tr>`).join('')}
			</tbody></table></div>
		</section>`;

	const panelPersonas = (/** @type {Record<string,string>} */ h) => `<div class="panel__cabeza"><div><p class="volanta">Personas</p><h1 class="titulo-pagina">Quién <em>entra</em></h1></div></div>
		<div class="dos-columnas">
		<section class="caja">
			<h2 class="caja__titulo">Invitar a alguien</h2>
			<p class="caja__nota">Nadie puede pedir acceso desde el sitio. Generás un link de un solo uso y se lo mandás vos.</p>
			<form class="formulario">
				<label class="campo"><span>Para quién</span><input class="entrada" value="Lucía, para cargar los libros de la mudanza"><small>Una nota para vos; la persona elige su nombre.</small></label>
				<label class="campo campo--mitad"><span>Puede</span><select class="entrada"><option>Editar la biblioteca</option><option>Administrar todo</option></select></label>
				<label class="campo campo--mitad"><span>El link vence en</span><select class="entrada"><option>7 días</option><option>24 horas</option><option>30 días</option></select></label>
				<div class="formulario__acciones"><button class="boton" type="button">${IC.mas}Generar link</button></div>
			</form>
			${h.aviso === 'link' ? `<div class="aviso" role="status"><b>Link listo para Lucía</b>
				<div class="copiable"><code>https://hermesf.ar/invitacion/Qx7mN4pV-a9sKt2Lw8ZbHc3RjE6uYfD0</code><button class="boton boton--chico" type="button">${IC.copiar}Copiar</button></div>
				<span>Solo se muestra esta vez. Mandalo por un chat privado: quien lo abra primero crea la cuenta. Vence el 29 dic.</span></div>` : ''}
		</section>
		<section class="caja">
			<h2 class="caja__titulo">Con acceso</h2>
			<ul class="renglones">
				<li class="renglon"><span class="marca__sello" style="width:36px;height:36px">hf</span><span class="renglon__texto"><b>Hermes Fernández</b><small>Administra todo · 2 llaves · hoy</small></span></li>
				<li class="renglon"><span class="renglon__icono">LM</span><span class="renglon__texto"><b>Lucía M.</b><small>Edita la biblioteca · 1 llave · hoy</small></span><button class="boton boton--peligro boton--chico" type="button">Quitar</button></li>
				<li class="renglon"><span class="renglon__icono">MG</span><span class="renglon__texto"><b>Martín G.</b><small>Edita la biblioteca · contraseña y código · hace 12 días</small></span><button class="boton boton--peligro boton--chico" type="button">Quitar</button></li>
			</ul>
		</section>
		</div>
		<section class="caja">
			<h2 class="caja__titulo">Invitaciones</h2>
			<div class="desliza"><table class="tabla-simple"><thead><tr><th>Para</th><th>Puede</th><th>Estado</th><th>Vence</th><th></th></tr></thead><tbody>
				<tr><td>Lucía, para cargar los libros de la mudanza</td><td class="tenue">Editar la biblioteca</td><td><span class="estado estado--pendiente">Sin usar</span></td><td class="tenue">29 dic</td><td><button class="boton boton--peligro boton--chico" type="button">Anular</button></td></tr>
				<tr><td>Lucía (primera)</td><td class="tenue">Editar la biblioteca</td><td><span class="estado estado--usada">Usada por Lucía M.</span></td><td class="tenue">—</td><td></td></tr>
				<tr><td>Tomás</td><td class="tenue">Editar la biblioteca</td><td><span class="estado estado--vencida">Venció sin usar</span></td><td class="tenue">2 dic</td><td></td></tr>
				<tr><td>Prueba</td><td class="tenue">Administrar todo</td><td><span class="estado estado--revocada">Anulada</span></td><td class="tenue">—</td><td></td></tr>
			</tbody></table></div>
		</section>`;

	const panelSeguridad = () => `<div class="panel__cabeza"><div><p class="volanta">Seguridad</p><h1 class="titulo-pagina">Tus <em>llaves</em></h1></div></div>
		<div class="dos-columnas">
		<section class="caja">
			<div class="caja__cabeza"><h2 class="caja__titulo">Llaves de acceso</h2><button class="boton boton--chico" type="button">${IC.mas}Agregar otra</button></div>
			<p class="caja__nota">Con dos llaves (el teléfono y la compu) no te quedás afuera si perdés una.</p>
			<ul class="renglones">
				<li class="renglon"><span class="renglon__icono">${IC.telefono}</span><span class="renglon__texto"><b>iPhone de Hermes</b><small>Creada el 22 dic · usada hoy, 12:31</small></span><button class="boton boton--secundario boton--chico" type="button">Renombrar</button></li>
				<li class="renglon"><span class="renglon__icono">${IC.compu}</span><span class="renglon__texto"><b>Notebook (Windows Hello)</b><small>Creada el 22 dic · usada hace 3 días</small></span><button class="boton boton--secundario boton--chico" type="button">Renombrar</button></li>
			</ul>
		</section>
		<section class="caja">
			<h2 class="caja__titulo">Respaldo</h2>
			<ul class="renglones">
				<li class="renglon"><span class="renglon__icono">${IC.llave}</span><span class="renglon__texto"><b>Contraseña y código del celular</b><small>Configurado · cambiado el 22 dic</small></span><button class="boton boton--secundario boton--chico" type="button">Cambiar</button></li>
				<li class="renglon"><span class="renglon__icono">${IC.documento}</span><span class="renglon__texto"><b>Códigos de recuperación</b><small>8 de 10 sin usar · imprimilos y guardalos en papel</small></span><button class="boton boton--secundario boton--chico" type="button">Generar nuevos</button></li>
			</ul>
		</section>
		</div>
		<section class="caja">
			<div class="caja__cabeza"><h2 class="caja__titulo">Registro de accesos</h2><span class="caja__nota">Los últimos 90 días</span></div>
			<div class="desliza"><table class="tabla-simple"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Desde</th></tr></thead><tbody>
				<tr><td class="tenue">Hoy 12:31</td><td>Hermes</td><td><span class="estado estado--usada">Entró con llave</span></td><td class="tenue">iPhone · Buenos Aires</td></tr>
				<tr><td class="tenue">Hoy 11:40</td><td>Lucía M.</td><td><span class="estado estado--usada">Entró con llave</span></td><td class="tenue">Android · Buenos Aires</td></tr>
				<tr><td class="tenue">Ayer 03:12</td><td>hermes</td><td><span class="estado estado--error">5 claves mal: frenado 15 min</span></td><td class="tenue">IP 45.xx.xx.12 · Países Bajos</td></tr>
				<tr><td class="tenue">20 dic 10:02</td><td>Hermes</td><td><span class="estado estado--usada">Entró con llave</span></td><td class="tenue">Windows · Buenos Aires</td></tr>
			</tbody></table></div>
			<div class="caja__cabeza"><span class="caja__nota">2 sesiones abiertas: este iPhone y la notebook.</span><button class="boton boton--peligro boton--chico" type="button">${IC.salir}Cerrar las otras sesiones</button></div>
		</section>`;

	/** @param {Record<string,string>} h */
	const vistaPanel = (h) => {
		const seccion = h.panel || 'resumen';
		const cuerpo = { resumen: panelResumen, contenido: panelContenido, escritos: panelEscritos, personas: panelPersonas, seguridad: panelSeguridad }[seccion] || panelResumen;
		const enlaces = SECCIONES_PANEL.map(([k, t, i]) => `<a href="#vista=panel&panel=${k}" ${k === seccion ? 'aria-current="page"' : ''}>${i}<span>${t}</span></a>`).join('');
		return `<div class="panel">
			<aside class="panel__lateral">
				<div class="panel__quien"><span class="marca__sello">hf</span><div><b>Hermes</b><small>Administra todo</small></div></div>
				<nav class="panel__nav" aria-label="Panel">${enlaces}</nav>
				<a class="boton boton--secundario boton--chico panel__salir" href="#vista=inicio">${IC.salir}Salir</a>
			</aside>
			<main class="panel__cuerpo">${cuerpo(h)}</main>
			<nav class="panel__pestanas" aria-label="Panel">${enlaces}</nav>
		</div>`;
	};

	/** @param {string} texto @param {string} q */
	const resaltar = (texto, q) => {
		if (!q) return esc(texto);
		const i = normalizar(texto).indexOf(normalizar(q));
		if (i < 0) return esc(texto);
		return esc(texto.slice(0, i)) + '<mark>' + esc(texto.slice(i, i + q.length)) + '</mark>' + esc(texto.slice(i + q.length));
	};

	/** @param {Record<string,string>} h */
	const paleta = (h) => {
		const q = h.bq ?? 'estructura';
		const nq = normalizar(q);
		const escritos = ESCRITOS.filter((e) => normalizar(e.titulo).includes(nq)).slice(0, 3);
		const pres = PRESENTACIONES.filter((p) => normalizar(p.titulo + ' ' + p.nota).includes(nq)).slice(0, 2);
		const libros = LIBROS.filter((l) => normalizar(l.titulo + ' ' + l.autor).includes(nq)).slice(0, 5);
		let primero = true;
		const item = (/** @type {string} */ ic, /** @type {string} */ html, /** @type {string} */ extra) => {
			const sel = primero; primero = false;
			return `<a class="paleta__item" href="#" aria-selected="${sel}">${ic}<span>${html}</span><small>${extra}</small></a>`;
		};
		return `<div class="velo paleta-velo" data-cerrar-paleta><div class="paleta" role="dialog" aria-modal="true" aria-label="Buscar en todo el sitio">
			<div class="paleta__entrada">${IC.lupa}<input id="paleta-q" value="${esc(q)}" placeholder="Escritos, presentaciones, libros…" aria-label="Buscar"><kbd>Esc</kbd></div>
			<div class="paleta__grupos">
				${escritos.length ? `<p class="paleta__grupo">Escritos</p>${escritos.map((e) => item(IC.documento, resaltar(e.titulo, q), esc(e.fecha))).join('')}` : ''}
				${pres.length ? `<p class="paleta__grupo">Presentaciones</p>${pres.map((p) => item(IC.compu, resaltar(p.titulo, q), esc(p.dato.split(' · ')[1] || ''))).join('')}` : ''}
				${libros.length ? `<p class="paleta__grupo">vBiblioteca</p>${libros.map((l) => item(`<span class="lomo-mini" style="--color-lomo:${col(l)}"></span>`, resaltar(l.titulo, q), esc(l.autor.split(',')[0]))).join('')}` : ''}
				${!escritos.length && !pres.length && !libros.length ? '<p class="paleta__grupo">Nada con «' + esc(q) + '»</p>' : ''}
			</div>
			<div class="paleta__pie"><span><kbd>↑</kbd> <kbd>↓</kbd> moverse</span><span><kbd>Enter</kbd> abrir</span><span>Busca en todo el sitio, sin importar tildes ni mayúsculas</span></div>
		</div></div>`;
	};

	const vistaOg = () => {
		const muestra = LIBROS.filter((_, i) => i % 11 === 5).slice(0, 8);
		return `<div class="og">
			<div class="og__texto">
				<div><p class="og__volanta">Informe de coyuntura N° 16 · Agosto 2026</p>
				<h1 class="og__titulo">Propuesta de reformas del BCRA y la regla fiscal</h1></div>
				<div class="og__firma"><span class="marca__sello">hf</span>Hermes Fernández · hermesf.ar</div>
			</div>
			<div class="og__lomos" aria-hidden="true">${muestra.map((l) => lomo(l, true)).join('')}</div>
		</div>`;
	};

	const menuMovil = () => `<div class="velo" style="align-items:start;padding:0" data-cerrar-menu><nav class="acceso__tarjeta" style="width:100%;border-radius:0 0 var(--radio-l) var(--radio-l);text-align:left;padding:var(--esp-5)">
		<a class="boton-icono" href="${conHash({ menu: '' })}" aria-label="Cerrar el menú" style="justify-self:end">${IC.cerrar}</a>
		${[['inicio', 'Inicio'], ['cv', 'CV'], ['escritos', 'Escritos'], ['presentaciones', 'Presentaciones'], ['biblioteca', 'vBiblioteca']].map(([v, t]) => `<a class="titulo-seccion" style="text-decoration:none" href="#vista=${v}">${t}</a>`).join('')}
	</nav></div>`;

	// --- Dibujar -----------------------------------------------------------------------------------------------

	/** @type {number|null} */
	let volverA = null;

	const dibujar = () => {
		const h = leerHash();
		const vista = h.vista || 'inicio';
		const dir = ['b', 'c'].includes(h.dir) ? h.dir : 'a';
		const raiz = document.documentElement.dataset.theme;
		const sistemaOscuro = raiz === 'dark' || (!raiz && matchMedia('(prefers-color-scheme: dark)').matches);
		const tema = dir === 'c' || h.tema === 'oscuro' || (!h.tema && sistemaOscuro) ? 'oscuro' : 'claro';
		document.documentElement.dataset.tema = tema;
		document.documentElement.dataset.dir = dir;
		if (h.limpio) document.body.dataset.limpio = '1'; else delete document.body.dataset.limpio;
		modoColor = ['pais', 'tela'].includes(h.color) ? h.color : 'decada';
		if (vista === 'og') { app.innerHTML = vistaOg(); return; }

		let html = barra(vista === 'panel' ? '' : vista, tema);
		if (vista === 'biblioteca') html += vistaBiblioteca(h);
		else if (vista === 'ingresar') html += vistaIngresar(h);
		else if (vista === 'invitacion') html += vistaInvitacion(h);
		else if (vista === 'panel') html += vistaPanel(h);
		else if (vista === 'cv') html += vistaSimple('Currículum');
		else if (vista === 'escritos') html += vistaSimple('Escritos');
		else if (vista === 'presentaciones') html += vistaSimple('Presentaciones');
		else html += (h.inicio || (dir === 'b' ? 'bento' : 'editorial')) === 'bento' ? vistaInicioBento() : vistaInicio();

		const libro = h.libro ? porId.get(Number(h.libro)) : undefined;
		if (libro) html += ficha(libro);
		if (h.menu) html += menuMovil();
		if (h.buscar) html += paleta(h);
		app.innerHTML = html;

		if (!libro && volverA !== null) {
			const el = /** @type {HTMLElement|null} */ (app.querySelector(`.lomo[data-libro="${volverA}"]`));
			if (el) el.style.viewTransitionName = 'libro-elegido';
		}
		document.title = { inicio: 'Hermes Fernández', biblioteca: 'vBiblioteca · Hermes Fernández', ingresar: 'Acceso · hermesf.ar', panel: 'Panel · hermesf.ar' }[vista] || 'Hermes Fernández';
	};

	const conTransicion = (/** @type {() => void} */ cambio) => {
		const doc = /** @type {any} */ (document);
		if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { cambio(); return; }
		doc.startViewTransition(cambio).finished.finally(() => {
			app.querySelectorAll('.lomo').forEach((el) => { /** @type {HTMLElement} */ (el).style.viewTransitionName = ''; });
		});
	};

	addEventListener('hashchange', () => conTransicion(dibujar));

	app.addEventListener('click', (ev) => {
		const objetivo = /** @type {HTMLElement} */ (ev.target);
		const elLibro = /** @type {HTMLElement|null} */ (objetivo.closest('[data-libro]'));
		if (elLibro) {
			if (elLibro.classList.contains('lomo')) elLibro.style.viewTransitionName = 'libro-elegido';
			volverA = Number(elLibro.dataset.libro);
			location.hash = conHash({ libro: elLibro.dataset.libro });
			return;
		}
		if (objetivo.matches('[data-cerrar-ficha]')) { location.hash = conHash({ libro: '' }); return; }
		if (objetivo.matches('[data-cerrar-menu]')) { location.hash = conHash({ menu: '' }); return; }
		if (objetivo.matches('[data-cerrar-paleta]')) { location.hash = conHash({ buscar: '', bq: '' }); return; }
		const modo = /** @type {HTMLElement|null} */ (objetivo.closest('[data-modo]'));
		if (modo) { location.hash = conHash({ modo: modo.dataset.modo === 'estante' ? '' : modo.dataset.modo }); }
	});

	app.addEventListener('change', (ev) => {
		const sel = /** @type {HTMLSelectElement} */ (ev.target);
		if (sel.dataset.filtro) location.hash = conHash({ [sel.dataset.filtro]: sel.value });
	});

	app.addEventListener('input', (ev) => {
		const entrada = /** @type {HTMLInputElement} */ (ev.target);
		if (entrada.id === 'paleta-q') {
			history.replaceState(null, '', conHash({ bq: entrada.value }));
			const tmp = document.createElement('div');
			tmp.innerHTML = paleta(leerHash());
			const nuevos = tmp.querySelector('.paleta__grupos');
			const viejos = document.querySelector('.paleta__grupos');
			if (nuevos && viejos) viejos.replaceWith(nuevos);
			return;
		}
		if (entrada.id !== 'busqueda') return;
		history.replaceState(null, '', conHash({ q: entrada.value }));
		const destino = document.getElementById('resultados');
		if (destino) destino.innerHTML = resultados(leerHash());
	});

	document.addEventListener('click', (ev) => {
		const boton = /** @type {HTMLElement} */ (ev.target).closest('[data-alternar-tema]');
		if (!boton) return;
		ev.preventDefault();
		location.hash = conHash({ tema: document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro' });
	});

	// El control de la maqueta: cambia la dirección sin perder la pantalla, y la pantalla sin perder la dirección.
	const control = /** @type {HTMLDetailsElement|null} */ (document.getElementById('control-maqueta'));
	const CONSERVAR = ['dir', 'inicio', 'tema', 'color'];
	const marcarControl = () => {
		if (!control) return;
		const h = leerHash();
		const dir = h.dir || 'a';
		const inicio = h.inicio || (dir === 'b' ? 'bento' : 'editorial');
		control.querySelectorAll('[data-dir]').forEach((b) => {
			const el = /** @type {HTMLElement} */ (b);
			el.setAttribute('aria-pressed', String(el.dataset.dir === dir && (!el.dataset.inicio || el.dataset.inicio === inicio)));
		});
	};
	if (control) {
		if (innerWidth < 640) control.open = false;
		control.addEventListener('click', (ev) => {
			const b = /** @type {HTMLElement} */ (ev.target).closest('button');
			if (!b) return;
			if (b.dataset.dir) location.hash = conHash({ dir: b.dataset.dir, inicio: b.dataset.inicio || '' });
			if (b.dataset.ir) {
				const actual = leerHash();
				const nuevo = new URLSearchParams(b.dataset.ir);
				for (const k of CONSERVAR) if (actual[k] && !nuevo.has(k)) nuevo.set(k, actual[k]);
				location.hash = '#' + nuevo.toString();
			}
		});
		addEventListener('hashchange', marcarControl);
		marcarControl();
	}

	addEventListener('keydown', (ev) => {
		if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); location.hash = conHash({ buscar: '1' }); return; }
		if (ev.key !== 'Escape') return;
		const h = leerHash();
		if (h.buscar) location.hash = conHash({ buscar: '', bq: '' });
		else if (h.libro) location.hash = conHash({ libro: '' });
	});

	dibujar();
})();
