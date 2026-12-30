/**
 * El panel en el navegador: el editor de Markdown (botones de formato y vista previa en vivo) y la confirmación de las
 * acciones que borran. Todo es mejora: sin JavaScript, los formularios andan igual.
 */

const token = (): string => document.querySelector<HTMLMetaElement>('meta[name="token-formularios"]')?.content || '';

/** Envuelve la selección (o inserta al principio de la línea) en el textarea. */
const formatear = (area: HTMLTextAreaElement, antes: string, despues = '', alInicioDeLinea = false): void => {
	const { selectionStart: a, selectionEnd: b, value } = area;
	if (alInicioDeLinea) {
		const inicio = value.lastIndexOf('\n', a - 1) + 1;
		area.setRangeText(antes, inicio, inicio, 'end');
	} else {
		const elegido = value.slice(a, b) || (despues === '](https://)' ? 'texto del link' : 'texto');
		area.setRangeText(antes + elegido + despues, a, b, 'select');
	}
	area.focus();
	area.dispatchEvent(new Event('input'));
};

const FORMATOS: Record<string, [string, string?, boolean?]> = {
	titulo: ['## ', '', true],
	negrita: ['**', '**'],
	cursiva: ['*', '*'],
	link: ['[', '](https://)'],
	lista: ['- ', '', true],
	cita: ['> ', '', true],
};

const iniciarEditor = (editor: HTMLElement): void => {
	const area = editor.querySelector<HTMLTextAreaElement>('textarea');
	const vista = editor.querySelector<HTMLElement>('[data-vista-previa]');
	if (!area) return;
	editor.querySelectorAll<HTMLButtonElement>('[data-formato]').forEach((b) =>
		b.addEventListener('click', () => {
			const [antes, despues = '', linea = false] = FORMATOS[b.dataset.formato || ''] || [''];
			formatear(area, antes, despues, linea);
		}));
	// En el teléfono, Markdown o vista previa (en la compu se ven las dos).
	editor.querySelectorAll<HTMLButtonElement>('[data-mostrar]').forEach((b) =>
		b.addEventListener('click', () => {
			editor.dataset.vistaEditor = b.dataset.mostrar;
			editor.querySelectorAll('[data-mostrar]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
		}));
	if (!vista) return;
	let espera = 0;
	let pedido = 0;
	area.addEventListener('input', () => {
		window.clearTimeout(espera);
		espera = window.setTimeout(async () => {
			const este = ++pedido;
			try {
				const r = await fetch('/api/privada/vista-previa', {
					method: 'POST', credentials: 'same-origin',
					headers: { 'Content-Type': 'application/json', 'X-Token': token() },
					body: JSON.stringify({ markdown: area.value }),
				});
				const { html } = await r.json();
				// El HTML lo sanea el servidor con la misma lista blanca que el sitio.
				if (este === pedido && typeof html === 'string') vista.innerHTML = html;
			} catch { /* la vista previa es una ayuda: si falla, se guarda igual */ }
		}, 350);
	});
};

/**
 * El subgénero sigue al género: solo se ven los del género elegido, y uno de otro género se borra. Sin JavaScript se ven
 * todos, agrupados, y el servidor rechaza el que no corresponde (sin perder lo escrito).
 */
const iniciarGeneros = (form: HTMLFormElement): void => {
	const genero = form.querySelector<HTMLSelectElement>('select[data-genero]');
	if (!genero) return;
	const aplicar = (): void => {
		form.querySelectorAll<HTMLSelectElement>('select[data-subgenero]').forEach((s) => {
			s.querySelectorAll('optgroup').forEach((g) => { g.hidden = g.label !== genero.value; g.disabled = g.label !== genero.value; });
			if (s.selectedOptions[0]?.parentElement instanceof HTMLOptGroupElement && s.selectedOptions[0].parentElement.label !== genero.value) s.value = '';
		});
	};
	genero.addEventListener('change', aplicar);
	aplicar();
};

export const iniciarPanel = (): void => {
	document.querySelectorAll<HTMLFormElement>('form').forEach(iniciarGeneros);
	document.querySelectorAll<HTMLElement>('[data-editor]').forEach(iniciarEditor);
	document.querySelectorAll<HTMLFormElement>('form[data-confirmar]').forEach((f) =>
		f.addEventListener('submit', (ev) => { if (!window.confirm(f.dataset.confirmar || '¿Seguro?')) ev.preventDefault(); }));
	// Un archivo elegido muestra su nombre y tamaño antes de subirlo.
	document.querySelectorAll<HTMLInputElement>('input[type="file"][data-archivo]').forEach((entrada) =>
		entrada.addEventListener('change', () => {
			const destino = document.getElementById(entrada.dataset.archivo || '');
			const a = entrada.files?.[0];
			if (destino) destino.textContent = a ? `${a.name} · ${(a.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : '';
		}));
};
