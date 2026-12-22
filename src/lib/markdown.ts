/**
 * Markdown → HTML, siempre saneado con una lista blanca. El mismo renderizador sirve para el sitio y para la vista
 * previa del panel: lo que se ve al editar es lo que se publica.
 */

import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

const PERMITIDO: sanitizeHtml.IOptions = {
	allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
	allowedAttributes: { a: ['href', 'title'], img: ['src', 'alt', 'title', 'width', 'height', 'loading'], th: ['align'], td: ['align'] },
	allowedSchemes: ['https', 'http', 'mailto'],
	allowedSchemesByTag: { img: ['https'] },
	allowProtocolRelative: false,
	transformTags: {
		// Los links de afuera se abren en otra pestaña, sin pasarle nada a la página destino.
		a: (tag, attribs) => {
			const externo = /^https?:\/\//.test(attribs.href || '');
			return { tagName: 'a', attribs: externo ? { ...attribs, rel: 'noopener noreferrer', target: '_blank' } : attribs };
		},
		img: (tag, attribs) => ({ tagName: 'img', attribs: { ...attribs, loading: 'lazy' } }),
	},
};
PERMITIDO.allowedAttributes = { ...PERMITIDO.allowedAttributes, a: ['href', 'title', 'rel', 'target'] };

export const markdown = (fuente: string): string => sanitizeHtml(marked.parse(fuente, { async: false, gfm: true, breaks: false }) as string, PERMITIDO);

/** Markdown de una sola línea (sin <p> alrededor), para detalles cortos como los del CV. */
export const markdownEnLinea = (fuente: string): string =>
	sanitizeHtml(marked.parseInline(fuente, { async: false }) as string, PERMITIDO);
