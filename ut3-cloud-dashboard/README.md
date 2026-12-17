## 1. Selección del modelo cloud

Para nuestro proyecto de monitorización ambiental y física en un **CPD** (temperatura crítica `> 25 °C`, aceleración/impacto `> 1500 mg` y nivel de luz), seleccionamos el modelo de servicio **BaaS/PaaS (Supabase)** frente a un servidor virtual **IaaS/VPS**, ya que nos proporciona:

- Base de datos gestionada (**PostgreSQL**).
- **API REST** automática (`/rest/v1/telemetria`).
- Acceso en **tiempo real** sin dedicar tiempo a administrar el sistema operativo ni la infraestructura base.

En cuanto al modelo de despliegue, recomendamos una **nube híbrida**: la actuación local inmediata y el control en planta siguen funcionando aunque haya problemas de red externa, mientras que la **nube pública (Supabase)** aporta almacenamiento histórico, escalabilidad y supervisión remota *(utilizada de forma directa en este prototipo de práctica para agilizar el despliegue)*.

---

## 2. Mapa de capas del prototipo

| Capa | Dispositivo | Función principal |
| :--- | :--- | :--- |
| **Mist** | Sensores y actuadores | Captura de variables físicas (`temp`, `lux`, `acc Z`) y actuación física (matriz LED, altavoz y Pin P0). |
| **Edge** | BBC Micro:bit v2 (MakeCode) | Muestreo cada `2000 ms`, evaluación local (`> 25 °C` o `> 1500 mg`), actuación inmediata y envío de JSON por serie (`115200 baudios`). |
| **Fog** | PC con App Web | Lectura por **Web Serial**, validación del JSON (`app.js`), gráfica en tiempo real (**Chart.js**) y envío por `HTTP POST` a `/rest/v1/telemetria`. |
| **Cloud** | Supabase | API REST, persistencia en **PostgreSQL** y marca de tiempo `created_at` en servidor. |

### Diagrama de arquitectura

```text
[ CAPA MIST ]  Sensores (temp, lux, acc Z) & Actuadores (LED, altavoz, Pin P0)
      │  lecturas / señales físicas
      ▼
[ CAPA EDGE ]  BBC Micro:bit v2 (MakeCode, ciclo 2000 ms)
      │  Evalúa >25 °C o >1500 mg -> Actúa local + Emite JSON por Serial (115200 baudios)
      ▼
[ CAPA FOG ]   PC con App Web (Web Serial + app.js + Chart.js)
      │  Valida JSON + Gráfica en tiempo real + HTTP POST (/rest/v1/telemetria)
      ▼
[ CAPA CLOUD ] Supabase (API REST + PostgreSQL + timestamp created_at)
               Funciones: Almacenamiento | Intercambio de información | Ejecución de aplicaciones
```

---

## 3. API REST y esquema de base de datos (Supabase)

La persistencia de las tramas de telemetría de nuestro **CPD** se realiza en la tabla `public.telemetria` de **Supabase** (PostgreSQL) mediante peticiones **HTTP POST** al endpoint `/rest/v1/telemetria`.

### Esquema de la tabla `public.telemetria`

| Campo | Tipo de dato | Restricciones / Notas |
| :--- | :--- | :--- |
| `id` | `bigint` | Clave primaria (`generated always as identity primary key`) |
| `created_at` | `timestamptz` | Marca de tiempo automática en servidor (`not null default now()`) |
| `pareja` | `text` | `not null` (añadido por la web al enviar la trama) |
| `temp` | `real` | `not null` — Temperatura en °C (umbral crítico CPD: `> 25 °C`) |
| `lux` | `smallint` | `not null check (lux between 0 and 255)` |
| `acc` | `integer` | `not null` — Aceleración en mg (umbral crítico CPD: `> 1500 mg`) |
| `alert` | `smallint` | `not null check (alert in (0, 1))` (`0` normal, `1` alerta) |

### Seguridad (RLS) y endpoint `POST`

- **Row Level Security (RLS):** habilitado en `public.telemetria`, con políticas para el rol `anon` únicamente de inserción (`anon_insert_telemetria`) y lectura (`anon_select_telemetria`), sin permisos de borrado ni modificación. Las claves del proyecto no se suben al repositorio.
- **Endpoint:** `POST https://<TU-PROYECTO>.supabase.co/rest/v1/telemetria`

Ejemplo de cuerpo JSON enviado desde la aplicación web:

```json
{
  "pareja": "cpd-matias-angel",
  "temp": 24,
  "lux": 120,
  "acc": 1024,
  "alert": 0
}
```
