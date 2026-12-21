# Memoria técnica UT3 · RA3 — Monitor del CPD conectado a la nube

| Dato | Valor |
|---|---|
| Módulo | Digitalización aplicada II (2º DAW) · IES Venancio Blanco |
| Unidad | UT3 · Sistemas cloud (proyecto integrador) |
| Resultado de aprendizaje | RA3 |
| Pareja | `cpd-matias-angel` |
| Escenario / PYME cliente | **CPD** (centro de procesamiento de datos) |
| Proyecto Supabase | `ypjkbbvxbstrldytpuws` · región `eu-west-1` (Irlanda, UE) |
| Repositorio | <https://github.com/ahernandezalonso/digitalizacion-daw2-monitor/tree/main/ut3-cloud-dashboard> |

---

## 1. Contexto y reto

En la UT2 la placa **BBC Micro:bit v2** ya generaba tramas JSON por el puerto serie con las variables críticas del CPD: temperatura, nivel de luz, aceleración y alerta. En esta UT3 el reto ha sido dar el salto de la planta OT a la nube IT: recibir esas tramas en un navegador, validarlas, visualizarlas en tiempo real y persistirlas en un servicio cloud para consultarlas después de forma remota.

Umbrales aplicados:

| Variable | Umbral / rango | Significado |
|---|---|---|
| `temp` | crítica si **> 25 °C** | temperatura del CPD |
| `acc` | impacto si **> 1500 mg** | golpe o vibración brusca |
| `lux` | **0-255** | nivel de luz ambiental |
| `alert` | **0 / 1** | 1 si `temp > 25` o `acc > 1500` |

La trama enviada por la Micro:bit no incluye marca de tiempo; `created_at` la añade el servidor de Supabase.

---

## 2. Modelo cloud y arquitectura por capas

### 2.1 Justificación del modelo de servicio y de despliegue

Se ha elegido **Supabase**, un modelo **BaaS/PaaS**: el proveedor gestiona PostgreSQL, el endpoint REST/PostgREST, copias de seguridad, certificados TLS, actualizaciones y disponibilidad. Frente a un **IaaS/VPS**, aquí no hay que instalar ni mantener el sistema operativo, el servidor web ni la base de datos: nos centramos en la lógica de la aplicación.

El despliegue es de **nube pública**: el CPD no necesita datos dentro de su propia red física y se beneficia de escalabilidad y acceso remoto desde cualquier equipo del centro. Se descarta nube privada por coste y complejidad, y nube híbrida porque todo el flujo (serie local + dashboard + persistencia) se resuelve con el servicio gestionado.

### 2.2 Diagrama de capas

```mermaid
flowchart LR
  subgraph MIST["Mist / Edge"]
    MB["Micro:bit v2 · sensores · JSON por serie · 115200 baudios"]
  end
  subgraph FOG["Fog"]
    WEB["PC del CPD · Chrome/Edge + Live Server · Web Serial · Chart.js · fetch"]
  end
  subgraph CLOUD["Cloud"]
    API["Supabase REST API · /rest/v1/telemetria"]
    DB["PostgreSQL · public.telemetria · RLS + GRANT"]
  end
  USER["Table Editor / memoria / Canva"]

  MB -->|"USB · tramas JSON"| WEB
  WEB -->|"HTTPS POST · apikey + Bearer · return=minimal"| API
  API --> DB
  DB -->|"consulta de filas"| USER
```

### 2.3 Dispositivo y función por capa

| Capa | Dónde se ejecuta | Función principal |
|---|---|---|
| **Mist / Edge** | Micro:bit v2 conectada por USB | Lee sensores, decide `alert` con los umbrales y emite JSON por serie a 115200 baudios |
| **Fog** | PC con Chrome/Edge y Live Server | Web Serial lee línea a línea, valida la trama, actualiza KPIs/Chart.js y hace el POST |
| **Cloud** | Supabase (`eu-west-1`) | Almacenamiento, intercambio de información vía REST y ejecución del servicio de base de datos |

### 2.4 Funciones de la nube utilizadas

- **Almacenamiento:** tabla `public.telemetria` con `id`, `created_at`, `pareja`, `temp`, `lux`, `acc` y `alert`.
- **Intercambio de información:** endpoint REST `POST https://ypjkbbvxbstrldytpuws.supabase.co/rest/v1/telemetria`.
- **Ejecución de aplicaciones:** PostgREST expone la tabla como API; Dashboard/Table Editor permite consultar y verificar los registros. No se han usado Edge Functions porque la lógica de umbrales ya está en el borde.

---

## 3. API REST y persistencia

Petición generada por `fetch` en `app.js`:

```http
POST /rest/v1/telemetria HTTP/1.1
Host: ypjkbbvxbstrldytpuws.supabase.co
Content-Type: application/json
apikey: <clave pública>
Authorization: Bearer <clave pública>
Prefer: return=minimal
```

Cuerpo:

```json
{
  "pareja": "cpd-matias-angel",
  "temp": 24,
  "lux": 120,
  "acc": 1024,
  "alert": 0
}
```

Esquema de la tabla (ya creada en Supabase):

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

Seguridad aplicada:

- `alter table public.telemetria enable row level security;`
- Política `anon_insert_telemetria` → `INSERT` para `anon` con `with check (true)`.
- Política `anon_select_telemetria` → `SELECT` para `anon` con `using (true)`.
- Permisos de tabla concedidos explícitamente:

```sql
grant usage on schema public to anon, authenticated;
grant select, insert on public.telemetria to anon, authenticated;
```

Durante las pruebas apareció `HTTP 401 · permission denied for table telemetria`. Se diagnosticó como **SQLSTATE 42501 por falta de `GRANT`**, no como error de RLS: las políticas existían, pero el rol `anon` no tenía `INSERT` concedido. Tras ejecutar los `GRANT` anteriores, los envíos pasaron a `201` y las filas aparecieron en Table Editor. Este matiz queda documentado también en `README.md` y `supabase.sql`.

---

## 4. Análisis financiero: OpEx vs CapEx a 3 años

### 4.1 Supuesto de carga

Con una trama cada **2 segundos**, las estimaciones son:

```text
43 200 tramas/día × 30 días = 1 296 000 filas/mes
≈ 100-130 bytes por fila + índices → ≈ 130-170 MB/mes
```

Esto significa que el plan **Free (500 MB)** se llenaría en **~3-4 meses** si se mantiene la cadencia continua. Es una conclusión importante: el plan gratuito sirve para la práctica y la demo, pero para histórico continuo hay que subir a Pro o reducir la frecuencia (por ejemplo, 1 fila/minuto → ≈ 4-6 MB/mes, compatible con 500 MB durante los 3 años).

El egress estimado es < 2 GB/mes (respuestas `return=minimal`), por debajo de los 5 GB incluidos en Free y de los 250 GB de Pro. No se usan Storage, Auth, Realtime ni Edge Functions, así que esos conceptos no incrementan la factura.

### 4.2 Fuente de precios y calculadora

Se han tomado los precios de la **fuente oficial**: <https://supabase.com/pricing> y el panel **Usage/Billing** del proyecto. Supabase no publica una calculadora pública independiente separada de su página de precios; para la entrega se adjunta captura de `https://supabase.com/dashboard/org/_/usage` como estimador oficial. Cualquier recálculo debe hacerse el día de la entrega porque los precios pueden cambiar.

Tipo de cambio orientativo usado: **1 USD ≈ 0,95 €** (recalcular el día de entrega).

### 4.3 Comparativa a 36 meses

| Alternativa | Coste inicial (CapEx) | Coste mensual estimado | Total 3 años | Quién mantiene la infraestructura |
|---|---:|---:|---:|---|
| **Supabase Free** | 0 € | 0 USD | **0 €** | Supabase, con límites: 500 MB, pausa tras 1 semana de inactividad |
| **Supabase Pro (BaaS/PaaS)** | 0 € | 25 USD ≈ 23,75 € | **≈ 855 €** (900 USD) | Supabase: Postgres, backups (7 días), TLS, updates, 8 GB + 250 GB egress |
| **VPS IaaS** | 0 € | 12 € servidor + 30 € administración (2 h × 15 €) | **≈ 1 512 €** | Nosotros: SO, Postgres, copias, certificados, parches |
| **Servidor on-premise** | 600 € (mini PC/UPS) | ≈ 8,3 € electricidad + 30 € mantenimiento | **≈ 1 990 €** | Nosotros: hardware, energía, red, backups |

Cálculo on-premise: 40 W × 24 h × 365 días × 3 años ≈ 1 051 kWh × 0,20 €/kWh ≈ 210 € de electricidad; 600 € de hardware + 210 € + (30 € × 36) ≈ 1 990 €.

### 4.4 Conclusión económica

Para un CPD pequeño y un proyecto de clase, **BaaS/PaaS gana**: el coste de Supabase Pro (≈ 855 € en 3 años) es inferior al de un VPS administrado por nosotros (≈ 1 512 €) y muy inferior al servidor físico (≈ 1 990 €), además de eliminar tareas de mantenimiento y el riesgo asociado a copias de seguridad mal configuradas. El plan Free es suficiente mientras se respeten sus límites; si el histórico crece, la subida a Pro está justificada por el volumen de filas, no por falta de funcionalidad.

---

## 5. Cumplimiento normativo (RGPD)

- **Ubicación de los datos:** la región elegida es `eu-west-1` (Irlanda, Unión Europea), por lo que el alojamiento de la base de datos se mantiene dentro de la UE. Conviene revisar el DPA de Supabase en el Dashboard para conocer la lista de subencargados y posibles transferencias derivadas de soporte.
- **Datos tratados:** `pareja`, `temp`, `lux`, `acc`, `alert` y `created_at`. **No se recogen correos, teléfonos, DNI, direcciones, IP de la persona ni geolocalización.**
- **¿Datos personales?:** en sentido estricto, el valor `pareja` (`cpd-matias-angel`) contiene nombres de pila usados como alias de equipo del ejercicio; podría considerarse un **identificador seudónimo**, aunque no se emplea para identificar ni contactar a una persona. Por prudencia se aplican medidas de minimización: no se guarda nada más, no se expone la tabla sin RLS y la clave pública solo permite `INSERT`/`SELECT`.
- **Principios aplicados:** minimización (solo variables de monitorización), integridad y confidencialidad (HTTPS, RLS, `GRANT` mínimo, clave pública en el cliente, secreta nunca), y limitación de acceso (solo `anon` con políticas explícitas).
- **Responsabilidades:** el centro es responsable del tratamiento y Supabase actúa como encargado del tratamiento de la infraestructura; el alumnado no introduce datos de terceros.

---

## 6. Seguridad y buenas prácticas

1. **RLS activado** en `public.telemetria` con dos políticas solo para `anon`.
2. **GRANT mínimo**: `SELECT` e `INSERT`; no se conceden `UPDATE`/`DELETE` a los roles de la API.
3. **Clave pública** (`sb_publishable_…` o `anon`) en `config.js`; **nunca** `service_role` ni `secret`.
4. `config.js` está en `.gitignore` y no se sube al repositorio; se entrega `config.example.js` con marcadores.
5. La lectura por Web Serial se ejecuta desde `localhost` o HTTPS en Chrome/Edge; antes de conectar la placa se cierra el monitor serie de MakeCode.
6. Si aparece `401 · permission denied for table`, revisar `GRANT`; si aparece `403 · new row violates row-level security policy`, revisar políticas; si aparece `404`, revisar proyecto, endpoint y nombre de tabla.

---

## 7. Evidencias y enlaces de entrega

- **Código:** <https://github.com/ahernandezalonso/digitalizacion-daw2-monitor/tree/main/ut3-cloud-dashboard>
- **Botón de Canva:** «Ver código UT3 en GitHub» → la URL anterior (rama `main`, carpeta `ut3-cloud-dashboard`).
- **Capturas previstas para Canva:**
  1. Dashboard con los cuatro KPIs y la gráfica de temperatura/luz.
  2. Log con `☁ Enviado: …` y contador **Enviados** subiendo, **Errores = 0**.
  3. Supabase → **Table Editor › telemetria** con filas de `cpd-matias-angel`.
  4. Diagrama de capas mist/edge, fog y cloud (el del apartado 2.2).
  5. Captura de `Usage/Billing` como soporte del análisis de costes.

---

## 8. Conclusión

El prototipo cumple el reto: la Micro:bit envía tramas válidas por Web Serial, el navegador las valida y grafica en tiempo real, y Supabase las conserva con RLS y permisos mínimos. La arquitectura por capas queda justificada, el coste a 3 años es inferior al de un VPS o un servidor físico y el tratamiento de datos respeta la normativa europea al usar una región UE y no recoger datos personales identificables. Las incidencias reales aparecidas durante la práctica (`401` por `GRANT` y cancelación del selector de puerto serie) quedan documentadas para su defensa.
