# Supabase: acceso privado

Proyecto autorizado: `bhwmqclqfjqfayjjyorj`, URL
`https://bhwmqclqfjqfayjjyorj.supabase.co`.
La publishable key en `cloud-config.js` es publica y no tiene permisos administrativos.
No se necesitan service_role ni contrasenas en el repositorio o por chat.

## Estado comprobado (2026-12-04)

- El endpoint publico de Auth indica registro abierto, proveedor email habilitado y
  confirmacion de correo obligatoria.
- El usuario aplico la migracion en el SQL Editor del proyecto autorizado y confirmo
  que `tests/isolation.sql` se ejecuto completo sin errores. Las consultas anonimas
  REST a ambas tablas fueron denegadas. El usuario probo el acceso real y confirmo
  haber agregado la URL publicada a Auth antes de autorizar el despliegue.
- No se han verificado independientemente las configuraciones administrativas
  de Auth, SMTP ni todos los flujos de correo contra el proyecto remoto.
- No existe `apply_migration` entre las herramientas expuestas. No usar `execute_sql`
  para eludir esa limitacion de DDL.
- `cloud-config.js` activa Supabase con `enabled: true`. Los datos locales originales
  se conservan; solo se copian a la nube mediante importacion explicita.
- Al activar Supabase, el acceso empieza en una pantalla independiente, sin menu:
  login y registro alternan en el mismo formulario; una sesion autenticada carga
  automaticamente la nube y abre Inicio. Compartir e importar datos locales estan
  en Configuracion, no en la pantalla de acceso. No hay boton para recargar la nube.
- Pages sigue usando `main` y `/`, en `https://sergiohj.github.io/gps-cargas/`.
  La integracion esta habilitada para publicarse desde esa rama.

## Comprobaciones de configuracion y despliegue

1. Iniciar sesion en el MCP `supabase` desde su accion **Sign in**, en
   **Customize > Installed** si es global, o **Settings > proyecto >
   Repository customizations > MCP servers** si esta definido en el repositorio.
   Antes de cualquier DDL verificar en la configuracion autorizada del conector
   o en el dashboard que el proyecto es EXACTAMENTE `bhwmqclqfjqfayjjyorj`.
   Un nombre de base `postgres` o la publishable key no verifican el destino de
   una conexion administrativa.
2. La migracion `migrations/202612040001_private_teams.sql` ya se aplico segun
   confirmacion del usuario. No ejecutarla de nuevo sobre tablas existentes ni
   usar `DROP`; para otro proyecto, revisar y aplicar una sola vez con el gestor
   autorizado o el SQL Editor, previa verificacion exacta del proyecto.
3. Ejecutar `tests/isolation.sql` en ese mismo proyecto. Solo utiliza identidades y
   nombres sinteticos `example.invalid` y termina en `ROLLBACK`. Si falla, ejecutar
   `ROLLBACK` antes de continuar. No probar con CSV ni usuarios reales.
4. En Authentication, confirmar **Allow new users to sign up** y **Confirm email**.
   Configurar **Site URL** y **Redirect URLs** con
   `https://sergiohj.github.io/gps-cargas/` (barra final incluida).
   No usar comodines globales. Anadir `http://127.0.0.1:8765/` solo si se van a probar
   callbacks locales, y quitarlo cuando no sea necesario.
5. Verificar el remitente, SMTP y limites de correo de Auth. El servicio de correo
   por defecto puede restringir destinatarios; registro abierto no garantiza entrega
   publica. Usar cuentas sinteticas controladas para comprobar registro,
   confirmacion y recuperacion de contrasena. PKCE requiere abrir los enlaces en el
   mismo navegador y perfil donde se solicitaron; puede ser otra pestana.
   Solo el verifier de un solo uso se comparte en `localStorage`; los tokens y
   la sesion de Auth permanecen en `sessionStorage`, separados de los CSV.
6. Ejecutar `npm ci --ignore-scripts` y `npm test`. Las pruebas PostgreSQL embebidas
   verifican SQL/RLS reales con un esquema Auth minimo; NO sustituyen la comprobacion
   de SMTP, las politicas/grants existentes ni la integracion REST del proyecto real.
7. `enabled` esta en `true` tras la prueba real y autorizacion del usuario.
   Completar la comprobacion remota con dos cuentas verificadas y un anonimo: equipos
   privados, copia explicita, lectura compartida, invitacion previa al registro,
   revocacion, recarga persistente, escritura denegada y conflicto entre pestanas.
   Las regresiones automatizadas cubren estos casos en PostgreSQL embebido; no se
   afirma que todos ellos se hayan comprobado remotamente.
8. Integrar el commit verificado en `main` con la cuenta GitHub `sergiohj` y publicar
   Pages; verificar el resultado en la URL anterior. No se ha solicitado PR.

## Modelo de acceso y persistencia

### Recuperacion de contrasena

En el acceso, **Has olvidado la contrasena?** abre un formulario que solo exige
el correo. **Enviar enlace de recuperacion** usa Auth de Supabase y la URL exacta
del despliegue como retorno, sin revelar si existe la cuenta ni afirmar la entrega.
Los errores de envio y limites se muestran para permitir reintentar.
El enlace debe abrirse en el mismo navegador y perfil donde se solicito;
puede abrirse desde el correo en otra pestana. El verifier PKCE se comparte
entre pestanas y se elimina al consumirlo, sin compartir los tokens de sesion.
Pedir otro enlace reemplaza ese verifier: usar el ultimo enlace solicitado.
Los enlaces pedidos antes de esta correccion solo conservan su verifier en la
pestana original; solicitar uno nuevo para abrirlo en otra pestana.

El callback intercambia explicitamente el codigo PKCE, verifica el usuario con
Auth y utiliza el tipo de retorno verificado del SDK para abrir **Nueva
contrasena**, sin cargar equipos antes del cambio. Los parametros de callback
se retiran del historial antes de cargar Auth. Un callback fallido no utiliza
una sesion anterior como alternativa. Exige al menos 12 caracteres y confirmacion coincidente.
Recargar esa pestana conserva el formulario mientras siga la sesion de
recuperacion. Tras guardar en Auth se limpia el formulario y se abre la cuenta.
Los enlaces caducados o invalidos muestran un aviso para solicitar otro.
No requiere migraciones ni cambios en los permisos de datos. La entrega real
depende de la configuracion SMTP y las URLs autorizadas descritas arriba;
las pruebas automatizadas no envian correos ni cambian usuarios reales.
Incluyen el SDK Auth fijado a la misma version de produccion con respuestas
sinteticas para el intercambio entre pestanas, verificacion y cambio de clave.

### Analisis por periodo

En **Analisis por periodo**, **Fechas especificas** permite seleccionar dia de
inicio y dia de fin, ambos incluidos. El filtro utiliza todas las sesiones del
equipo y temporada activos cuyas fechas esten en ese intervalo, incluso varios
archivos del mismo dia, y se combina con el filtro de jugador. Afecta a los
acumulados del analisis, graficos y tablas; no cambia los informes de una sesion.
Los rangos incompletos o invertidos muestran un aviso y no calculan resultados.
Los periodos rapidos siguen disponibles. Al cambiar de equipo, temporada o
usuario se restablecen las fechas al intervalo de las sesiones del contexto nuevo.

### Informes de sesion

Desde una sesion, **Ver informe de la sesion** abre una pagina propia con medias,
barras de todos los jugadores, referencia de media del equipo, una comparativa de
2 a 4 jugadores y tabla completa. Solo usa el archivo de la sesion activa, sin
aplicar filtros del analisis ni mezclar otras temporadas.
**Imprimir / Guardar PDF** utiliza el dialogo de impresion del navegador con A4,
tema claro y sin navegacion ni controles. **Guardar notas** conserva el texto
en `seasons[].files[].notes`, junto al nombre y CSV de esa sesion. En modo nube
se utiliza el RPC existente `gps_save_team` y su control de version; no hace
falta otra migracion. En modo local se guarda en el almacenamiento del navegador.
Las notas guardadas se recuperan al reabrir el informe y las ven los usuarios
con acceso al equipo; solo el propietario puede modificarlas. Los cambios sin
guardar se limpian al cambiar de sesion, contexto o usuario, o al recargar.
La impresion incluye el texto actual, incluso si todavia no se ha guardado.
Un fallo de guardado no muestra exito ni instala el borrador como dato persistido.

### Borrado confirmado

En Configuracion, el borrado exige escribir el nombre exacto y muestra el alcance
de la operacion. Borrar una temporada guarda la lista de temporadas restante con
el RPC existente y su control de version. Los equipos compartidos no se pueden
borrar ni editar. En modo local, el borrado se conserva sin recrear los datos
predeterminados al recargar.

**Aplicada segun confirmacion del usuario (2026-12-04):**
`migrations/202612040002_delete_team.sql` en el proyecto
`bhwmqclqfjqfayjjyorj`. Una comprobacion REST sin autenticar, con destino nulo,
confirma que el RPC existe y deniega el acceso anonimo (401, 42501).
No se ha borrado ningun dato real en esa comprobacion. No volver a ejecutar
esta migracion ni la inicial.
La nueva funcion solo permite borrar al propietario con correo confirmado y con
la version actual del equipo; las invitaciones se eliminan por la FK existente.
No se amplian permisos directos DELETE ni se usan credenciales administrativas
en la web. Sin esa migracion, la aplicacion comunica el requisito y no simula
un borrado correcto. Queda por confirmar en remoto `tests/deletion.sql` completo:
solo contiene datos sinteticos y termina en `ROLLBACK`.
Las herramientas disponibles en esta sesion no incluyen `apply_migration`; no
se ha utilizado `execute_sql` como sustituto para DDL; el cambio remoto lo ha
ejecutado el usuario.

`gps_teams` guarda cada equipo y sus temporadas/CSV como JSONB privado. Se conserva
el formato de analisis actual; perfiles e informes se siguen calculando desde los
mismos CSV. No hay bucket publico ni listado global de usuarios.

Solo el propietario verificado crea/edita e invita/revoca. Compartir concede
**solo lectura**; no se concede editar, volver a compartir ni cambiar propietario.
Las invitaciones se muestran al propietario y al destinatario con correo confirmado,
comparado contra `auth.users.email`, nunca `user_metadata` ni un email aportado por
el cliente. La aceptacion exige esa misma identidad verificada. Las pendientes
caducan en 14 dias; el acceso aceptado dura hasta revocacion. Si el destinatario cambia
su correo, pierde acceso hasta que el propietario lo invite al nuevo correo.
Para cambiar destinatario, revocar la invitacion anterior y crear otra.

Invitar NO envia correo ni revela si existe una cuenta: el propietario comunica la
URL normal de la web. El destinatario se registra/confirma su email y acepta dentro
de su cuenta. No hay enlace secreto, directorio de emails ni RPC de busqueda de usuarios.
El destinatario solo ve que recibio una invitacion hasta aceptarla; entonces ve el equipo.

RLS restringe SELECT; no hay permisos directos INSERT/UPDATE/DELETE para clientes.
Los RPC estrechos comprueban identidad/propiedad. El guardado compara `version` en
una actualizacion atomica; no reintenta ni sobreescribe tras conflicto/error ambiguo.
Aceptar/revocar/invitar bloquean la fila del equipo para serializar cambios.
Si el propietario elimina su cuenta en Auth, sus equipos se eliminan por FK cascade;
la UI no incorpora eliminacion de cuentas.

Los datos de nube solo viven en memoria y en Supabase, nunca se copian al almacenamiento
local de los CSV. Cambiar usuario/cerrar sesion limpia pantallas, seleccion, invitaciones
y respuestas pendientes. El modo local del dispositivo es un espacio compartido del
navegador, NO una cuenta privada; hay que abrirlo explicitamente desde modo nube.
No utilizarlo en dispositivos compartidos para datos sensibles.

La copia a nube exige seleccionar un equipo local y confirmar, crea SIEMPRE un nuevo
equipo propio, conserva el origen y nunca fusiona IDs ni sobrescribe equipos ajenos.
Si una peticion falla tras llegar al servidor, recargar y comprobar antes de repetir
la copia para evitar duplicados. No hay sincronizacion offline ni subida automatica.

El cierre global solicita revocar refresh tokens; un access JWT ya emitido puede
seguir siendo valido hasta su caducidad de Auth. Una revocacion de equipo, en cambio,
se comprueba en DB en cada nueva consulta. Los correos de recuperacion/confirmacion
dependen del proveedor de Auth; la UI no simula su entrega.
Tras iniciar sesion, **Cerrar sesion** esta disponible en la cabecera de todas
las pantallas. Al cerrar se limpian inmediatamente los datos mostrados y se vuelve
al acceso. Si Auth no puede cerrar la sesion, se avisa y se ofrece reintentar
desde esa pantalla; la sesion podria recuperarse al recargar hasta que se cierre.

## Validacion disponible sin backend remoto

`npm test` ejecuta regresiones de analisis/perfiles/informes y pruebas de
CloudStore/UI con clientes simulados. `database-isolation.test.cjs` ejecuta la
migracion y las aserciones SQL de aislamiento en PostgreSQL embebido PGlite:
dos usuarios verificados, anonimo, usuario no confirmado, acceso de lectura,
invitacion anterior al registro, email/metadatos, caducidad, revocacion y CAS.
Ninguna prueba envia datos personales al proyecto.
