# hermesf.ar: pasar el repo a privado

**Hoy no se hace.** Hermes lo quiere para después de apagar GitHub Pages. Esto deja escritos los pasos para ese
momento.

El VPS baja el código de GitHub en cada publicación: `deploy/publicar.sh` hace `git fetch` en `/opt/hermesfar/repo`, con
sudo, como root. Con el repo público alcanza con https. Con el repo privado, el VPS necesita una llave propia: una
**deploy key de solo lectura**, que sirve solo para este repo y no puede escribir en él. Va en root del VPS, porque es
root el que hace el `fetch`.

## El orden

1. **Apagar GitHub Pages.** En un repo privado, Pages pide un plan pago. En GitHub: el repo → Settings → Pages →
   «Unpublish site», y Source en «None». El sitio viejo (`https://hermesbv.github.io/hermesf.ar/`) deja de estar. Desde
   ese momento, la reversión 4 de la receta (§8, redirigir al sitio viejo) ya no existe.
2. **Pasar el repo a privado:** Settings → General → Danger Zone → «Change repository visibility» → Private.
3. **La deploy key en el VPS** (abajo). Hasta este paso, `deploy/publicar.sh` falla en el `git fetch`, sin tocar el
   sitio, que sigue andando.

## La deploy key

En el VPS (`ssh h-vps`):

```
# 1. La llave, solo de root y sin frase (la usa la publicación, sin nadie que la escriba).
sudo ssh-keygen -t ed25519 -N '' -C 'h-vps: hermesf.ar, solo lectura' -f /root/.ssh/hermesfar-deploy
sudo cat /root/.ssh/hermesfar-deploy.pub
```

En GitHub: el repo → Settings → Deploy keys → «Add deploy key». Título: `h-vps`; la clave: lo que mostró el `cat`.
**Sin** marcar «Allow write access».

De vuelta en el VPS:

```
# 2. La huella de github.com, comprobada (no se acepta a ciegas).
ssh-keyscan -t ed25519 github.com 2>/dev/null | sudo tee -a /root/.ssh/known_hosts
sudo ssh-keygen -lf /root/.ssh/known_hosts
#    Tiene que decir SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU (ED25519). Comparar con la página de GitHub:
#    https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
#    Si no coincide, borrar esa línea de /root/.ssh/known_hosts y no seguir.

# 3. El clon pasa a ssh, con esa llave y solo esa.
sudo git -C /opt/hermesfar/repo remote set-url origin git@github.com:HermesBV/hermesf.ar.git
sudo git -C /opt/hermesfar/repo config core.sshCommand "ssh -i /root/.ssh/hermesfar-deploy -o IdentitiesOnly=yes"

# 4. Probar.
sudo git -C /opt/hermesfar/repo fetch origin       # sin error: listo
```

Después, desde la PC, `deploy/publicar.sh` como siempre.

## Lo que no cambia

- **`deploy/publicar.sh` y la instalación:** hacen `git fetch` con el `origin` del clon, así que toman solos la llave
  y la dirección nuevas.
- **Hermes en su PC:** entra a GitHub con su cuenta, como hasta ahora.
- **Publicar sigue siendo a mano:** la deploy key solo deja leer. Nada se publica cuando se pushea.

## En un VPS nuevo, con el repo ya privado

El clon de la receta §4.4 va por ssh: primero los pasos 1 y 2 de arriba (y la llave nueva cargada en GitHub, que puede
convivir con la vieja), y después:

```
sudo git clone --branch v2 --config core.sshCommand="ssh -i /root/.ssh/hermesfar-deploy -o IdentitiesOnly=yes" \
	git@github.com:HermesBV/hermesf.ar.git /opt/hermesfar/repo
```

## Lo que se ensayó

En local (28/12/2026), en el ensayo de la instalación (receta §11): el clon apuntando a
`git@github.com:HermesBV/hermesf.ar.git`, con `core.sshCommand` hacia un ssh falso que sirve un repo local. La
instalación, la vuelta sola y la vuelta a mano anduvieron igual que con https, y el ssh recibió la llave con
`IdentitiesOnly`. Sin ensayar: GitHub de verdad, la deploy key y el cambio de visibilidad.
