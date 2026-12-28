/** Los enlaces fijos del sitio. */

import { origenCanonico, vbiblioOrigen } from './config.ts';

/** Series Macro, la web app del IIEP que coordina Hermes: tarjeta en el inicio y botón en la barra. */
export const SERIES_MACRO = 'https://series.economicas.uba.ar';

/**
 * La dirección de la vBiblioteca: `resto` es '' (la portada), '/<id>' (un libro) o '?<filtros>'. Con
 * HERMESFAR_VBIBLIO_HOST, en su subdominio (https://viblio.hermesf.ar/12); si no, en /vbiblioteca/12.
 */
export const enlaceVbiblio = (resto = ''): string =>
	vbiblioOrigen ? `${vbiblioOrigen}${resto.startsWith('/') ? resto : `/${resto}`}` : `/vbiblioteca${resto}`;

/** Una dirección del sitio principal vista desde el subdominio de la vBiblioteca (ahí, '/' sería la vBiblioteca). */
export const enlaceSitio = (ruta: string, enVbiblio: boolean): string => (enVbiblio ? `${origenCanonico}${ruta}` : ruta);
