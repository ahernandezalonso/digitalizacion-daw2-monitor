# UT3 · Monitor del CPD conectado a la nube

Proyecto integrador de la UT3 (RA3, Sistemas cloud) de **Digitalización aplicada II (2º DAW)**.

- Escenario / empresa: **CPD**.
- Pareja: **`cpd-matias-angel`**.
- Umbrales: temperatura crítica **> 25 °C**, aceleración/impacto **> 1500 mg**, nivel de luz **0-255**, alerta **0/1**.
- Flujo: **Micro:bit v2 (115200 baudios, JSON por serie)** → **Web Serial + Chart.js en el navegador** → **Supabase REST API (`/rest/v1/telemetria`)**.

## Arquitectura por capas

```mermaid
flowchart LR
  subgraph MIST["Mist / Edge"]
    MB["Micro:bit v2 · JSON por serie · 115200 baudios"]
  end
  subgraph FOG["Fog"]
    WEB["Chrome/Edge + Live Server · Web Serial · Chart.js"]
  end
  subgraph CLOUD["Cloud"]
    API["Supabase REST API · /rest/v1/telemetria"]
    DB["public.telemetria · RLS: anon INSERT + SELECT"]
  end
  USER["Revisión en Table Editor"]

  MB -->|"USB · tramas JSON"| WEB
  WEB -->|"HTTPS POST · apikey + Bearer · return=minimal"| API
  API --> DB
  DB -->|"consultar filas"| USER
```

La Micro:bit genera la información en el borde (edge), el PC con la web actúa como capa fog (recepción, validación y gráfica en tiempo real) y Supabase aporta en la nube almacenamiento, intercambio de información y ejecución del servicio REST. El despliegue es de **nube pública** y el modelo es **BaaS/PaaS** (Supabase), frente a un servidor IaaS/VPS on-premise. Región: **`eu-west-1` (Irlanda, UE)**. Las tramas no contienen datos personales: solo `pareja` e lecturas ambientales; aun así se mantiene RLS activado y se usa únicamente la clave pública.

## Qué incluye

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Dashboard del CPD: KPIs, gráfica y contadores de envío |
| `styles.css` | Estilos (sin cambios respecto a la plantilla) |
| `app.js` | Web Serial resuelta; validación, gráfica y POST a Supabase completados |
| `config.example.js` | Plantilla con el proyecto, la pareja, la empresa y el marcador de clave pública |
| `supabase.sql` | Script de referencia de la tabla y las políticas RLS (ya ejecutado en Supabase) |
| `MEMORIA.md` | Memoria técnica: arquitectura, OpEx/CapEx a 3 años y RGPD |
| `lib/chart.umd.min.js` | Chart.js 4 en local: no depende de CDN |
| `.gitignore` | Evita subir `config.js` a GitHub |

## Backend (ya creado, no hace falta repetirlo)

Proyecto Supabase `ypjkbbvxbstrldytpuws`, región `eu-west-1`. La tabla `public.telemetria` y sus políticas ya existen:

| Política | Operación | Rol |
|---|---|---|
| `anon_insert_telemetria` | `INSERT` | `anon` |
| `anon_select_telemetria` | `SELECT` | `anon` |

RLS está activado. No ejecutes `supabase.sql` de nuevo: se conserva solo como documentación del esquema y de las políticas.

## Esquema de la tabla `public.telemetria`

```mermaid
erDiagram
  telemetria {
    bigint id PK
    timestamptz created_at
    text pareja
    real temp
    smallint lux
    integer acc
    smallint alert
  }
```

| Campo | Tipo | Descripción / restricción |
|---|---|---|
| `id` | `bigint` | Clave primaria, generada por Supabase (`identity`) |
| `created_at` | `timestamptz` | Marca de tiempo añadida por el servidor |
| `pareja` | `text` | Identificador `cpd-matias-angel` |
| `temp` | `real` | Temperatura en °C (crítica si > 25) |
| `lux` | `smallint` | Nivel de luz, `CHECK (lux between 0 and 255)` |
| `acc` | `integer` | Aceleración en mg (impacto si > 1500) |
| `alert` | `smallint` | `CHECK (alert in (0, 1))` |

El cuerpo enviado por `fetch` es:

```json
{
  "pareja": "cpd-matias-angel",
  "temp": 24,
  "lux": 120,
  "acc": 1024,
  "alert": 0
}
```

## Puesta en marcha

1. Copia `config.example.js` como **`config.js`** y sustituye `TU_CLAVE_PUBLICA` por tu **clave pública** (publishable `sb_publishable_...` o la antigua `anon`). **Nunca** uses la clave secreta (`service_role` / `secret`). `config.js` está en `.gitignore`.
2. Abre la carpeta en VS Code y lanza **Live Server**. Web Serial requiere `localhost` o HTTPS y **Chrome/Edge de escritorio** (no funciona en Firefox, Safari ni móvil).
3. Pulsa **🧪 Modo simulación**: aparecen tramas cada 2 s, el KPI de alerta se activa cuando `temp > 25` o `acc > 1500`, y la gráfica muestra temperatura (eje izquierdo) y luz (eje derecho, 0-255), conservando los últimos 30 puntos.
4. Si no hay `config.js`, la simulación sigue funcionando pero no envía nada: la gráfica y los KPIs se actualizan y el log lo indica.
5. Para la placa real, cierra primero el monitor serie de MakeCode (el puerto solo puede abrirlo un programa) y pulsa **🔌 Conectar Micro:bit**.

## Comprobación e incidencias

- El contador **Enviados** debe subir y en Supabase (**Table Editor › telemetria**) deben aparecer filas ordenadas por `created_at` descendente.
- `HTTP 401` con `permission denied for table telemetria`: alta la clave, pero falta el **permiso de tabla**. En **SQL Editor** ejecuta:
  ```sql
  grant usage on schema public to anon, authenticated;
  grant select, insert on public.telemetria to anon, authenticated;
  ```
  Para comprobarlo: `select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'telemetria' order by grantee, privilege_type;` debe aparecer `anon` con `INSERT` y `SELECT`.
- `HTTP 401` con `invalid JWT` / `missing sub claim`: sí es problema de clave. Revisa `SUPABASE_KEY` en `config.js` y que `fetch` envíe tanto `apikey` como `Authorization: Bearer ...`.
- `HTTP 403` con `new row violates row-level security policy`: problema de RLS/políticas. Comprueba que RLS esté activo y que existan `anon_insert_telemetria` y `anon_select_telemetria` **para el rol `anon`**.
- `HTTP 404`: la URL o la tabla no existen. Verifica el proyecto `ypjkbbvxbstrldytpuws`, el endpoint `/rest/v1/telemetria` y que la tabla se llame exactamente `telemetria` en el esquema `public`.
- Si el contador no se mueve y el log dice que Supabase tiene marcadores, falta rellenar `config.js` con una clave pública real.

## Entrega

Sube esta carpeta a `/ut3-cloud-dashboard` del repositorio `digitalizacion-daw2-monitor` (<https://github.com/ahernandezalonso/digitalizacion-daw2-monitor/tree/main/ut3-cloud-dashboard>), **sin `config.js` y sin claves secretas**. Este README incluye el diagrama de capas y el esquema de la tabla, y `MEMORIA.md` recoge la arquitectura, el análisis OpEx/CapEx a 3 años y el RGPD. La sección UT3 de Canva se completa aparte con capturas y el botón «Ver código UT3 en GitHub» apuntando a la URL anterior.
