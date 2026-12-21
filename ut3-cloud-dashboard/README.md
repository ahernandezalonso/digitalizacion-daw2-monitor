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
