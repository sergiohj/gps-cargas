# Supabase: activacion pendiente

Proyecto autorizado: `bhwmqclqfjqfayjjyorj`, URL
`https://bhwmqclqfjqfayjjyorj.supabase.co`.
La publishable key en `cloud-config.js` es publica y no tiene permisos administrativos.
No se necesitan service_role ni contrasenas en el repositorio o por chat.

## Estado comprobado (2026-12-04)

- El endpoint publico de Auth indica registro abierto, proveedor email habilitado y
  confirmacion de correo obligatoria.
- El MCP `supabase` exige autenticacion. No se pudo comprobar a que proyecto esta
  conectado; no se aplico ningun esquema, ni se cambio Auth/SMTP/redirects.
- No existe `apply_migration` entre las herramientas expuestas. No usar `execute_sql`
  para eludir esa limitacion de DDL.
- `cloud-config.js` mantiene `enabled: false`. La web local conserva importacion CSV,
  analisis, perfiles, informes y almacenamiento original. No carga el SDK ni envia
  datos a Supabase mientras este desactivado.
- Al activar Supabase, el acceso empieza en una pantalla independiente, sin menu:
  login y registro alternan en el mismo formulario; una sesion autenticada carga
  automaticamente la nube y abre Inicio. Compartir e importar datos locales estan
  en Configuracion, no en la pantalla de acceso. No hay boton para recargar la nube.
- Pages sigue usando `main` y `/`, en `https://sergiohj.github.io/gps-cargas/`.
  No se ha publicado esta integracion incompleta.

## Pasos exactos para activar

1. Iniciar sesion en el MCP `supabase` desde su accion **Sign in**, en
   **Customize > Installed** si es global, o **Settings > proyecto >
   Repository customizations > MCP servers** si esta definido en el repositorio.
   Antes de cualquier DDL verificar en la configuracion autorizada del conector
   o en el dashboard que el proyecto es EXACTAMENTE `bhwmqclqfjqfayjjyorj`.
   Un nombre de base `postgres` o la publishable key no verifican el destino de
   una conexion administrativa.
2. En `https://supabase.com/dashboard/project/bhwmqclqfjqfayjjyorj`, revisar
   `migrations/202612040001_private_teams.sql`. Aplicar una sola vez con el gestor
   de migraciones autorizado, o el SQL Editor de ESTE proyecto. El archivo incluye
   transaccion; conservar el archivo como registro revisable. No recrear tablas
   existentes ni usar `DROP` si hay colisiones: investigar primero.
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
   mismo navegador y pestana donde se solicitaron: el estado de Auth se guarda en
   `sessionStorage`, no en el almacenamiento local de los CSV.
6. Ejecutar `npm ci --ignore-scripts` y `npm test`. Las pruebas PostgreSQL embebidas
   verifican SQL/RLS reales con un esquema Auth minimo; NO sustituyen la comprobacion
   de SMTP, las politicas/grants existentes ni la integracion REST del proyecto real.
7. Solo despues de lo anterior cambiar `enabled` a `true` en `cloud-config.js`.
   Probar dos cuentas verificadas y un anonimo contra el proyecto real: equipos
   privados, copia explicita, lectura compartida, invitacion previa al registro,
   revocacion, recarga persistente, escritura denegada y conflicto entre pestanas.
   No activar si falla cualquier paso.
8. Integrar el commit verificado en `main` con la cuenta GitHub `sergiohj` y publicar
   Pages; verificar el resultado en la URL anterior. No se ha solicitado PR.

## Modelo de acceso y persistencia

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

## Validacion disponible sin backend remoto

`npm test` ejecuta regresiones de analisis/perfiles/informes y pruebas de
CloudStore/UI con clientes simulados. `database-isolation.test.cjs` ejecuta la
migracion y las aserciones SQL de aislamiento en PostgreSQL embebido PGlite:
dos usuarios verificados, anonimo, usuario no confirmado, acceso de lectura,
invitacion anterior al registro, email/metadatos, caducidad, revocacion y CAS.
Ninguna prueba envia datos personales al proyecto.
