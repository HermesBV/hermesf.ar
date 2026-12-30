/**
 * Las migraciones de la base, en orden. La base guarda en `user_version` cuántas aplicó; nunca se edita una migración
 * ya publicada: se agrega otra.
 */

export const migraciones: string[] = [
	// 1. El esquema inicial.
	`
	CREATE TABLE meta (
		clave TEXT PRIMARY KEY,
		valor TEXT NOT NULL
	) STRICT;
	INSERT INTO meta (clave, valor) VALUES ('version_contenido', '1');

	-- Las personas con acceso. El respaldo (contraseña y TOTP) es opcional.
	CREATE TABLE usuarios (
		id INTEGER PRIMARY KEY,
		usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
		nombre TEXT NOT NULL,
		rol TEXT NOT NULL CHECK (rol IN ('admin', 'editor')),
		activo INTEGER NOT NULL DEFAULT 1,
		id_webauthn BLOB NOT NULL UNIQUE,
		hash_clave TEXT,
		totp_cifrado TEXT,
		totp_ultimo_paso INTEGER,
		invitado_por INTEGER REFERENCES usuarios(id),
		creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		desactivado_en TEXT
	) STRICT;

	CREATE TABLE llaves (
		id TEXT PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		clave_publica BLOB NOT NULL,
		contador INTEGER NOT NULL DEFAULT 0,
		transportes TEXT,
		nombre TEXT NOT NULL,
		respaldada INTEGER NOT NULL DEFAULT 0,
		creada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		usada_en TEXT
	) STRICT;
	CREATE INDEX llaves_usuario ON llaves(usuario_id);

	CREATE TABLE codigos_recuperacion (
		id INTEGER PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		hash TEXT NOT NULL,
		usado_en TEXT
	) STRICT;
	CREATE INDEX codigos_usuario ON codigos_recuperacion(usuario_id);

	CREATE TABLE invitaciones (
		id INTEGER PRIMARY KEY,
		hash_token TEXT NOT NULL UNIQUE,
		rol TEXT NOT NULL CHECK (rol IN ('admin', 'editor')),
		nota TEXT NOT NULL DEFAULT '',
		creada_por INTEGER REFERENCES usuarios(id),
		creada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		vence_en TEXT NOT NULL,
		usada_en TEXT,
		usada_por INTEGER REFERENCES usuarios(id),
		anulada_en TEXT
	) STRICT;

	CREATE TABLE sesiones (
		hash_id TEXT PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		creada_en TEXT NOT NULL,
		usada_en TEXT NOT NULL,
		vence_en TEXT NOT NULL,
		reautenticada_en TEXT NOT NULL,
		token_formularios TEXT NOT NULL,
		ip TEXT,
		agente TEXT
	) STRICT;
	CREATE INDEX sesiones_usuario ON sesiones(usuario_id);

	-- Los desafíos de WebAuthn y los pasos a medio camino (contraseña bien, falta el código), de vida corta.
	CREATE TABLE desafios (
		id TEXT PRIMARY KEY,
		tipo TEXT NOT NULL,
		valor TEXT NOT NULL,
		usuario_id INTEGER,
		datos TEXT,
		vence_en TEXT NOT NULL
	) STRICT;

	CREATE TABLE accesos (
		id INTEGER PRIMARY KEY,
		cuando TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		usuario_id INTEGER,
		nombre_intentado TEXT,
		evento TEXT NOT NULL,
		resultado TEXT NOT NULL CHECK (resultado IN ('ok', 'fallo', 'frenado', 'info')),
		ip TEXT,
		agente TEXT,
		detalle TEXT
	) STRICT;
	CREATE INDEX accesos_cuando ON accesos(cuando);
	CREATE INDEX accesos_ip ON accesos(ip, cuando);
	CREATE INDEX accesos_nombre ON accesos(nombre_intentado, cuando);

	-- La biblioteca.
	CREATE TABLE libros (
		id INTEGER PRIMARY KEY,
		titulo TEXT NOT NULL,
		autor TEXT NOT NULL DEFAULT '',
		editorial TEXT NOT NULL DEFAULT '',
		anio INTEGER,
		pais TEXT NOT NULL DEFAULT '',
		notas TEXT NOT NULL DEFAULT '',
		creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		creado_por INTEGER REFERENCES usuarios(id),
		actualizado_en TEXT,
		actualizado_por INTEGER REFERENCES usuarios(id),
		borrado_en TEXT
	) STRICT;

	CREATE TABLE prestamos (
		id INTEGER PRIMARY KEY,
		libro_id INTEGER NOT NULL REFERENCES libros(id),
		a_quien TEXT NOT NULL DEFAULT '',
		desde TEXT,
		hasta TEXT,
		nota TEXT NOT NULL DEFAULT '',
		creado_por INTEGER REFERENCES usuarios(id)
	) STRICT;
	CREATE UNIQUE INDEX prestamos_abierto ON prestamos(libro_id) WHERE hasta IS NULL;

	CREATE VIRTUAL TABLE libros_busqueda USING fts5(
		titulo, autor, editorial, content='libros', content_rowid='id',
		tokenize = 'unicode61 remove_diacritics 2'
	);
	CREATE TRIGGER libros_ai AFTER INSERT ON libros BEGIN
		INSERT INTO libros_busqueda(rowid, titulo, autor, editorial) VALUES (new.id, new.titulo, new.autor, new.editorial);
	END;
	CREATE TRIGGER libros_ad AFTER DELETE ON libros BEGIN
		INSERT INTO libros_busqueda(libros_busqueda, rowid, titulo, autor, editorial) VALUES ('delete', old.id, old.titulo, old.autor, old.editorial);
	END;
	CREATE TRIGGER libros_au AFTER UPDATE ON libros BEGIN
		INSERT INTO libros_busqueda(libros_busqueda, rowid, titulo, autor, editorial) VALUES ('delete', old.id, old.titulo, old.autor, old.editorial);
		INSERT INTO libros_busqueda(rowid, titulo, autor, editorial) VALUES (new.id, new.titulo, new.autor, new.editorial);
	END;

	-- El contenido del sitio.
	CREATE TABLE archivos (
		id INTEGER PRIMARY KEY,
		sha256 TEXT NOT NULL UNIQUE,
		nombre TEXT NOT NULL,
		tipo TEXT NOT NULL,
		bytes INTEGER NOT NULL,
		extension TEXT NOT NULL,
		variantes TEXT NOT NULL DEFAULT '[]',
		subido_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		subido_por INTEGER REFERENCES usuarios(id)
	) STRICT;

	CREATE TABLE paginas (
		slug TEXT PRIMARY KEY,
		titulo TEXT NOT NULL,
		cuerpo_md TEXT NOT NULL DEFAULT '',
		actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		actualizado_por INTEGER REFERENCES usuarios(id)
	) STRICT;

	CREATE TABLE paginas_versiones (
		id INTEGER PRIMARY KEY,
		slug TEXT NOT NULL REFERENCES paginas(slug),
		titulo TEXT NOT NULL,
		cuerpo_md TEXT NOT NULL,
		guardada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		guardada_por INTEGER REFERENCES usuarios(id)
	) STRICT;

	CREATE TABLE cv_secciones (
		id INTEGER PRIMARY KEY,
		titulo TEXT NOT NULL,
		orden INTEGER NOT NULL
	) STRICT;

	CREATE TABLE cv_entradas (
		id INTEGER PRIMARY KEY,
		seccion_id INTEGER NOT NULL REFERENCES cv_secciones(id) ON DELETE CASCADE,
		titulo TEXT NOT NULL,
		lugar TEXT NOT NULL DEFAULT '',
		periodo TEXT NOT NULL DEFAULT '',
		detalle_md TEXT NOT NULL DEFAULT '',
		orden INTEGER NOT NULL
	) STRICT;

	-- Escritos y presentaciones.
	CREATE TABLE obras (
		id INTEGER PRIMARY KEY,
		slug TEXT NOT NULL UNIQUE,
		tipo TEXT NOT NULL CHECK (tipo IN ('escrito', 'informe', 'presentacion')),
		titulo TEXT NOT NULL,
		serie TEXT NOT NULL DEFAULT '',
		numero INTEGER,
		fecha TEXT NOT NULL,
		lugar TEXT NOT NULL DEFAULT '',
		resumen_md TEXT NOT NULL DEFAULT '',
		archivo_id INTEGER REFERENCES archivos(id),
		minutos_lectura INTEGER,
		publicada INTEGER NOT NULL DEFAULT 1,
		creada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		actualizada_en TEXT
	) STRICT;

	-- Las direcciones del sitio viejo que redirigen a las nuevas.
	CREATE TABLE redirecciones (
		desde TEXT PRIMARY KEY,
		hacia TEXT NOT NULL
	) STRICT;

	CREATE TABLE ajustes (
		clave TEXT PRIMARY KEY,
		valor TEXT NOT NULL
	) STRICT;
	`,

	// 2. Las obras dicen si Hermes es el autor o colaboró (los informes del IIEP son colaboraciones), y el estado de las
	//    alertas y de la vigilancia.
	`
	ALTER TABLE obras ADD COLUMN rol TEXT NOT NULL DEFAULT 'autor' CHECK (rol IN ('autor', 'colaborador'));
	UPDATE obras SET rol = 'colaborador' WHERE tipo = 'informe';
	ALTER TABLE obras ADD COLUMN fuente TEXT;

	-- Cuándo se mandó por última vez cada alerta, para no repetirla.
	CREATE TABLE alertas_enviadas (
		clave TEXT PRIMARY KEY,
		ultima TEXT NOT NULL,
		veces INTEGER NOT NULL DEFAULT 1
	) STRICT;

	-- Lo que recuerda la vigilancia entre una corrida y otra (si el sitio estaba caído, la última corrida del scraper…).
	CREATE TABLE vigilancia (
		clave TEXT PRIMARY KEY,
		valor TEXT NOT NULL,
		cuando TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	) STRICT;
	`,

	// 3. La puerta de ERP-H (src/lib/acceso/erp.ts): los pases de un solo uso y las sesiones de erp.hermesf.ar, atadas
	//    a una sesión de la web (si esa se cierra o vence, se borran con ella).
	`
	CREATE TABLE pases_erp (
		hash TEXT PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		sesion_hash TEXT NOT NULL REFERENCES sesiones(hash_id) ON DELETE CASCADE,
		vence TEXT NOT NULL
	) STRICT;
	CREATE TABLE sesiones_erp (
		hash TEXT PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		sesion_hash TEXT NOT NULL REFERENCES sesiones(hash_id) ON DELETE CASCADE,
		creada TEXT NOT NULL,
		vence TEXT NOT NULL
	) STRICT;
	CREATE INDEX sesiones_erp_sesion ON sesiones_erp(sesion_hash);
	CREATE INDEX pases_erp_sesion ON pases_erp(sesion_hash);
	`,

	// 4. Los permisos por casilla (src/lib/acceso/permisos.ts), los grupos de ERP-H de cada persona y su chat de
	//    Telegram. Quien ya era «editor» conserva lo que podía: la biblioteca y los préstamos.
	`
	CREATE TABLE permisos (
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		permiso TEXT NOT NULL,
		PRIMARY KEY (usuario_id, permiso)
	) STRICT;
	INSERT INTO permisos (usuario_id, permiso) SELECT id, 'editarLibros' FROM usuarios WHERE rol = 'editor';
	INSERT INTO permisos (usuario_id, permiso) SELECT id, 'verPrestamos' FROM usuarios WHERE rol = 'editor';

	CREATE TABLE erp_grupos (
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		grupo TEXT NOT NULL,
		PRIMARY KEY (usuario_id, grupo)
	) STRICT;

	ALTER TABLE usuarios ADD COLUMN telegram_chat TEXT;
	CREATE UNIQUE INDEX usuarios_telegram ON usuarios(telegram_chat) WHERE telegram_chat IS NOT NULL;
	CREATE TABLE vinculos_telegram (
		hash TEXT PRIMARY KEY,
		usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
		vence TEXT NOT NULL
	) STRICT;
	`,

	// 5. De dónde vino cada desafío sin cuenta (src/lib/acceso/desafios.ts: cupo por IP).
	`
	ALTER TABLE desafios ADD COLUMN ip TEXT;
	CREATE INDEX desafios_tipo_ip ON desafios(tipo, ip);
	`,

	// 6. Los avisos del sitio que esperan a la vigilancia (src/lib/alertas.ts): el sitio no sale a internet. Y la red de
	//    quien pidió cada pase de ERP-H: se canjea desde la misma.
	`
	ALTER TABLE pases_erp ADD COLUMN ip TEXT;

	-- La red de cada intento (la IP, o su /64 en IPv6): el límite de intentos cuenta por red.
	ALTER TABLE accesos ADD COLUMN red TEXT;
	CREATE INDEX accesos_red ON accesos(red, cuando);

	CREATE TABLE alertas_pendientes (
		id INTEGER PRIMARY KEY,
		alerta TEXT NOT NULL,
		creada TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	) STRICT;
	`,

	// 7. Biblioteca, 30/12/2026.
	//    - Las personas a las que Hermes les presta libros: cada préstamo apunta a una, y cada una tiene su historial.
	//      Los préstamos y las personas no se borran por tiempo.
	//    - El género y hasta dos subgéneros de cada libro (src/lib/generos.ts). Sin clasificar, NULL.
	//    - Sin importador del Excel: se va su casilla y sus pasos a medio camino.
	`
	CREATE TABLE prestatarios (
		id INTEGER PRIMARY KEY,
		nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
		nota TEXT NOT NULL DEFAULT '',
		creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		creado_por INTEGER REFERENCES usuarios(id)
	) STRICT;
	-- Los nombres ya anotados pasan a ser personas. Solo se juntan los iguales salvo los espacios de los bordes y las
	-- mayúsculas sin tilde (lo que compara SQLite); los parecidos los decide Hermes (Préstamos → A quién le presté).
	-- Al 30/12/2026 ningún préstamo tenía nombre: no se junta ninguno.
	INSERT OR IGNORE INTO prestatarios (nombre)
		SELECT trim(a_quien) FROM prestamos WHERE trim(a_quien) <> '' ORDER BY id;
	ALTER TABLE prestamos ADD COLUMN prestatario_id INTEGER REFERENCES prestatarios(id);
	UPDATE prestamos SET prestatario_id = (SELECT id FROM prestatarios WHERE nombre = trim(prestamos.a_quien))
		WHERE trim(a_quien) <> '';
	ALTER TABLE prestamos DROP COLUMN a_quien;
	CREATE INDEX prestamos_prestatario ON prestamos(prestatario_id);

	ALTER TABLE libros ADD COLUMN genero TEXT CHECK (genero <> '');
	ALTER TABLE libros ADD COLUMN subgenero TEXT CHECK (subgenero <> '');
	ALTER TABLE libros ADD COLUMN subgenero2 TEXT CHECK (subgenero2 <> '');

	DELETE FROM permisos WHERE permiso = 'importarExcel';
	DELETE FROM desafios WHERE tipo = 'importacion';
	`,
];
