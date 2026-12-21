// =====================================================================
// UT3 · Monitor de CPD: Micro:bit v2 -> Web Serial -> Supabase + Chart.js
// Digitalización aplicada II (2º DAW)
//
// Flujo: Micro:bit v2 (mist/edge) --USB serie--> navegador (fog) --HTTPS--> Supabase (cloud)
//
// La lectura por Web Serial está resuelta y se conserva tal cual.
// Umbrales del CPD: temperatura crítica > 25 °C, impacto > 1500 mg.
// =====================================================================

// ---------- Configuración (config.js) con valores por defecto ----------
// Sin config.js la página funciona en modo simulación, pero no envía a la nube.
const CONFIG_DEFECTO = {
  PAREJA: "pareja00",
  EMPRESA: "CPD (sin configurar)",
  SUPABASE_URL: "https://TU-PROYECTO.supabase.co",
  SUPABASE_KEY: "TU_CLAVE_PUBLICA",
  TABLA: "telemetria",
  BAUDIOS: 115200,
  MAX_PUNTOS: 30,
};
const cfgUsuario = typeof CONFIG !== "undefined" && CONFIG && typeof CONFIG === "object" ? CONFIG : {};
const CFG = Object.assign({}, CONFIG_DEFECTO, cfgUsuario);
const hayConfig = Object.keys(cfgUsuario).length > 0;

// Con config.js relleno se envía: los marcadores solo evitan enviar con los
// valores de CONFIG_DEFECTO (es decir, cuando no hay configuración real).
const nubeConfigurada =
  hayConfig &&
  Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_KEY) &&
  !CFG.SUPABASE_URL.includes("TU-PROYECTO") &&
  CFG.SUPABASE_KEY !== "TU_CLAVE_PUBLICA";

// ---------- Referencias a la interfaz ----------
const $ = (id) => document.getElementById(id);
const ui = {
  conectar: $("btnConectar"), simular: $("btnSimular"), desconectar: $("btnDesconectar"),
  estado: $("estado"), empresa: $("empresa"),
  temp: $("kpiTemp"), lux: $("kpiLux"), acc: $("kpiAcc"), alert: $("kpiAlert"), cajaAlerta: $("kpiAlertaCaja"),
  ok: $("cntOk"), error: $("cntError"), log: $("log"),
};
let contadorOk = 0, contadorError = 0;
let puerto = null, lector = null, temporizadorSimulacion = null, leyendo = false;

ui.empresa.innerHTML = `CPD: <strong>${CFG.EMPRESA}</strong> · Pareja: <strong>${CFG.PAREJA}</strong>`;
if (!hayConfig) {
  log("ℹ No se ha encontrado config.js: copiad config.example.js como config.js. Mientras tanto podéis usar el modo simulación.");
} else if (!nubeConfigurada) {
  log("ℹ config.js tiene marcadores en Supabase: los datos se muestran, pero no se envían a la nube.");
} else {
  log(`☁ Supabase listo: ${CFG.SUPABASE_URL}/rest/v1/${CFG.TABLA}`);
}

function log(mensaje) {
  const hora = new Date().toLocaleTimeString("es-ES");
  ui.log.textContent = `[${hora}] ${mensaje}\n` + ui.log.textContent;
}
function ponerEstado(texto, conectado) {
  ui.estado.textContent = texto;
  ui.conectar.disabled = conectado;
  ui.simular.disabled = conectado;
  ui.desconectar.disabled = !conectado;
}

// =====================================================================
// 1. GRÁFICA (Chart.js): temperatura en yTemp, luz en yLux
// =====================================================================
const DS_TEMP = 0;
const DS_LUX = 1;

const grafica = new Chart($("grafica"), {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "Temperatura (°C)",
        data: [],
        yAxisID: "yTemp",
        borderColor: "#c0392b",
        backgroundColor: "rgba(192, 57, 43, 0.15)",
        tension: 0.3,
        pointRadius: 2,
      },
      {
        label: "Luz (0-255)",
        data: [],
        yAxisID: "yLux",
        borderColor: "#d68910",
        backgroundColor: "rgba(214, 137, 16, 0.15)",
        tension: 0.3,
        pointRadius: 2,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: { mode: "index", intersect: false },
    scales: {
      yTemp: { type: "linear", position: "left", title: { display: true, text: "°C" } },
      yLux: { type: "linear", position: "right", min: 0, max: 255, grid: { drawOnChartArea: false }, title: { display: true, text: "Luz" } },
    },
  },
});

function actualizarGrafica(trama) {
  const maxPuntos = Math.max(1, Number(CFG.MAX_PUNTOS) || 30);
  grafica.data.labels.push(new Date().toLocaleTimeString("es-ES"));
  grafica.data.datasets[DS_TEMP].data.push(trama.temp);
  grafica.data.datasets[DS_LUX].data.push(trama.lux);

  while (grafica.data.labels.length > maxPuntos) {
    grafica.data.labels.shift();
    for (const dataset of grafica.data.datasets) dataset.data.shift();
  }
  grafica.update();
}

function actualizarKPIs(trama) {
  ui.temp.textContent = trama.temp;
  ui.lux.textContent = trama.lux;
  ui.acc.textContent = trama.acc;
  ui.alert.textContent = trama.alert ? "SÍ" : "NO";
  ui.cajaAlerta.classList.toggle("alerta", trama.alert === 1);
}

// =====================================================================
// 2. VALIDACIÓN ESTRICTA DE LA TRAMA
// Formato de la UT2: {"temp": 24, "lux": 120, "acc": 1024, "alert": 0}
// =====================================================================
function validarTrama(obj) {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return false;

  const { temp, lux, acc, alert } = obj;
  const numerosFinitos = [temp, lux, acc].every(
    (valor) => typeof valor === "number" && Number.isFinite(valor)
  );

  return numerosFinitos &&
    lux >= 0 && lux <= 255 &&
    (alert === 0 || alert === 1);
}

// =====================================================================
// 3. ENVÍO A LA NUBE (Fetch API + REST de Supabase)
// =====================================================================
async function enviarANube(trama) {
  const base = CFG.SUPABASE_URL.replace(/\/+$/, "");
  const url = `${base}/rest/v1/${encodeURIComponent(CFG.TABLA)}`;
  const registro = { pareja: CFG.PAREJA, ...trama };   // created_at lo añade el servidor

  const respuesta = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: CFG.SUPABASE_KEY,
      Authorization: `Bearer ${CFG.SUPABASE_KEY}`,
      Prefer: "return=minimal",
    },
    body: JSON.stringify(registro),
  });

  if (!respuesta.ok) {
    const texto = await respuesta.text().catch(() => "");
    let detalle = texto.slice(0, 250);
    try {
      const datos = JSON.parse(texto);
      if (datos && (datos.message || datos.msg)) detalle = datos.message || datos.msg;
    } catch { /* el cuerpo de error no es JSON */ }
    throw new Error(`HTTP ${respuesta.status}${detalle ? ` · ${detalle}` : ""}`);
  }
  return respuesta;
}

// =====================================================================
// 4. PROCESADO DE CADA LÍNEA RECIBIDA (común a Micro:bit y simulación)
// =====================================================================
async function procesarLinea(linea) {
  linea = linea.trim();
  if (!linea) return;

  let trama;
  try {
    trama = JSON.parse(linea);
  } catch {
    log(`⚠ Línea ignorada (no es JSON): ${linea}`);
    return;
  }
  if (!validarTrama(trama)) {
    log(`⚠ Trama con formato incorrecto: ${linea}`);
    return;
  }

  actualizarKPIs(trama);
  actualizarGrafica(trama);

  if (!nubeConfigurada) return;   // sin Supabase configurado: solo se visualiza

  try {
    await enviarANube(trama);
    ui.ok.textContent = ++contadorOk;
    log(`☁ Enviado: ${JSON.stringify(trama)}`);
  } catch (e) {
    ui.error.textContent = ++contadorError;
    log(`✖ Error al enviar a la nube: ${e.message}`);
  }
}

// =====================================================================
// 5. LECTURA POR WEB SERIAL (ya resuelto)
// Requiere Chrome o Edge de escritorio y página servida desde localhost o HTTPS.
// =====================================================================
async function conectarMicrobit() {
  if (!("serial" in navigator)) {
    alert("Este navegador no admite Web Serial. Usa Chrome o Edge de escritorio (desde localhost o HTTPS).");
    return;
  }
  try {
    puerto = await navigator.serial.requestPort();          // el usuario elige el puerto
    await puerto.open({ baudRate: CFG.BAUDIOS });
    ponerEstado("Conectado a la Micro:bit", true);
    log("Puerto serie abierto");
    leyendo = true;
    leerPuerto();
  } catch (e) {
    log(`✖ No se pudo abrir el puerto: ${e.message}`);
  }
}

async function leerPuerto() {
  const decodificador = new TextDecoderStream();
  const cierre = puerto.readable.pipeTo(decodificador.writable).catch(() => {});
  lector = decodificador.readable.getReader();
  let buffer = "";
  try {
    while (leyendo) {
      const { value, done } = await lector.read();
      if (done) break;
      buffer += value;
      const lineas = buffer.split("\n");   // cada trama termina en salto de línea
      buffer = lineas.pop();               // el último trozo puede estar incompleto
      for (const linea of lineas) await procesarLinea(linea);
    }
  } catch (e) {
    log(`✖ Error de lectura: ${e.message}`);
  } finally {
    lector.releaseLock();
    await cierre;
  }
}

async function desconectar() {
  leyendo = false;
  if (temporizadorSimulacion) { clearInterval(temporizadorSimulacion); temporizadorSimulacion = null; }
  try {
    if (lector) await lector.cancel();
    if (puerto) await puerto.close();
  } catch { /* puerto ya cerrado */ }
  lector = null; puerto = null;
  ponerEstado("Desconectado", false);
  log("Lectura detenida");
}

// =====================================================================
// 6. MODO SIMULACIÓN (para probar sin placa: genera una trama cada 2 s)
// Umbrales del CPD: temp > 25 °C o acc > 1500 mg -> alert = 1
// =====================================================================
function iniciarSimulacion() {
  ponerEstado("Simulando datos", true);
  log("Modo simulación: tramas del CPD cada 2 s (alerta si temp > 25 °C o acc > 1500 mg)");
  let t = 22;
  temporizadorSimulacion = setInterval(() => {
    t += (Math.random() - 0.45) * 1.2;
    const trama = {
      temp: Math.round(t),
      lux: Math.floor(100 + Math.random() * 60),
      acc: Math.floor(1000 + Math.random() * 80) + (Math.random() < 0.05 ? 700 : 0),
      alert: 0,
    };
    trama.alert = trama.temp > 25 || trama.acc > 1500 ? 1 : 0;
    procesarLinea(JSON.stringify(trama));
  }, 2000);
}

ui.conectar.addEventListener("click", conectarMicrobit);
ui.simular.addEventListener("click", iniciarSimulacion);
ui.desconectar.addEventListener("click", desconectar);
