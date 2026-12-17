/* Compra a Tiempo · v2.0 · app.js
 * "Compra a tiempo, sin prisas y sin estrés."
 *
 * PWA sin build (HTML + CSS + JS) con Supabase.
 * El problema: la gente deja las compras para el último momento y paga
 * más caro, con filas, agotados y estrés. Esta app avisa ANTES de la
 * fecha y divide la compra poco a poco.
 *  - Clientes: fechas importantes con aviso anticipado (30/15/7/1 día),
 *    listas de compras y despensa con presupuesto, plan de ahorro por
 *    semana y quincena, ofertas de negocios locales y apartados.
 *  - Negocios: se registran (el administrador los aprueba), publican
 *    ofertas de preventa con apartado y anticipo, y ven los apartados
 *    recibidos para confirmar por WhatsApp o llamada.
 *  - Administrador (fundador): aprueba negocios y ve todo. Se muestra
 *    como "Dueño", igual que el dueño de un negocio.
 * Sin pago dentro de la app: el apartado se confirma con el negocio.
 * La seguridad real la dan las reglas (RLS) del archivo sql-etapa1.sql.
 * Si la base aún no está configurada, la app abre igual y lo avisa:
 * nunca pantalla en blanco.
 * Etapa 2: avisos tipo alerta en la pantalla del teléfono (Web Push
 * para la app instalada + aviso local al abrir como respaldo), ideas
 * de regalo por persona, calendario de México, despensa inteligente
 * y apartados con abonos. La privacidad no cambia: la colonia de una
 * persona solo la ve el negocio donde aparta.
 */
(function () {
  "use strict";

  var CFG = window.COMPRA_CONFIG || {};
  var APP_NAME = CFG.APP_NAME || "Compra a Tiempo";
  var CIUDAD = CFG.CIUDAD || "Culiacán";
  var CONFIG_OK = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY &&
    String(CFG.SUPABASE_URL).indexOf("PON_AQUI") === -1 &&
    String(CFG.SUPABASE_ANON_KEY).indexOf("PON_AQUI") === -1);
  /* Clave PÚBLICA VAPID para avisos tipo alerta (Web Push). Es pública,
     va dentro de la app. La clave PRIVADA nunca va en la app: solo vive
     como secreto en Supabase (ver README de la Etapa 2).
     Para activarla: genera el par de llaves, guarda la privada como
     secreto en Supabase y pega aquí la pública en lugar del marcador. */
  var VAPID_PUBLIC_KEY = window.COMPRA_VAPID_PUBLIC_KEY || "BJtfcUpYS1wTuURDpQhxhJMSzRjGhiJtYIpTsWDtwO521Z6YebMPPN7QbaW9cTUqvec_VbKhYSrEcus4T69iMd4";
  var VAPID_OK = VAPID_PUBLIC_KEY.indexOf("PON_AQUI") === -1 && VAPID_PUBLIC_KEY.length > 40;

  /* ---------------------------------------------------------------- utilidades */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    }).replace(/'/g, "&#39;");
  }
  function pesos(n) {
    var v = Number(n || 0);
    var t = (Math.round(v * 100) / 100).toFixed(v % 1 === 0 ? 0 : 2);
    return "$" + t.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  }
  function fechaCorta(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" }) + " · " +
        d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function toast(msg, isError) {
    var box = $("#toasts");
    if (!box) return;
    var t = document.createElement("div");
    t.className = "toast" + (isError ? " error" : "");
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4500);
  }
  function typing() {
    var a = document.activeElement;
    return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $("#view") && $("#view").contains(a));
  }

  /* ----- teléfonos de México: 10 dígitos (acepta +52 y espacios) ----- */
  function digitos10(s) {
    var d = String(s || "").replace(/\D/g, "");
    if (d.length === 12 && d.indexOf("52") === 0) d = d.slice(2);
    if (d.length === 13 && d.indexOf("521") === 0) d = d.slice(3);
    return d;
  }
  function telValido(s) { return /^\d{10}$/.test(digitos10(s)); }
  function telBonito(s) {
    var d = digitos10(s);
    return d.length === 10 ? d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6) : String(s || "");
  }
  function waLink(tel, texto) {
    var d = digitos10(tel);
    if (d.length !== 10) return "";
    return "https://wa.me/52" + d + (texto ? "?text=" + encodeURIComponent(texto) : "");
  }
  function telLink(tel) { var d = digitos10(tel); return d.length === 10 ? "tel:+52" + d : ""; }

  /* ---------------------------------------------------------------- catálogos */
  var TIPOS_FECHA = ["cumpleanos", "navidad", "dia_madres", "aniversario", "regreso_clases", "quincena", "otro"];
  var TIPO_FECHA_TXT = {
    cumpleanos: "🎂 Cumpleaños", navidad: "🎄 Navidad", dia_madres: "💐 Día de las Madres",
    aniversario: "💍 Aniversario", regreso_clases: "🎒 Regreso a clases", quincena: "💵 Quincena", otro: "📌 Otra fecha"
  };
  var TIPOS_LISTA = ["fecha", "despensa", "hogar"];
  var TIPO_LISTA_TXT = { fecha: "🎁 Para una fecha", despensa: "🧺 Despensa", hogar: "🏠 Hogar" };
  var ESTADOS_APARTADO = ["apartado", "recogido", "cancelado"];
  var ESTADO_APARTADO_TXT = { apartado: "Apartado", recogido: "Recogido", cancelado: "Cancelado" };
  var ESTADOS_IDEA = ["idea", "comprado", "envuelto", "entregado"];
  var ESTADO_IDEA_TXT = { idea: "💡 Idea", comprado: "🛍️ Comprado", envuelto: "🎁 Envuelto", entregado: "✅ Entregado" };
  var DIAS_AVISO = [30, 15, 7, 1, 0];

  /* ---------------------------------------------------------------- lógica pura (probada) */
  function hoyISO() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function fechaValida(f) { return /^\d{4}-\d{2}-\d{2}$/.test(String(f || "").slice(0, 10)); }
  function soloFecha(f) { return fechaValida(f) ? String(f).slice(0, 10) : ""; }
  function aFecha(iso) { return new Date(String(iso).slice(0, 10) + "T12:00:00"); }
  function aISO(d) {
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  /* Próxima vez que cae la fecha: si se repite cada año y ya pasó, es el año que viene. */
  function proximaFecha(fecha, seRepiteAnual, hoy) {
    var f = soloFecha(fecha);
    if (!f) return "";
    var h = soloFecha(hoy) || hoyISO();
    if (!seRepiteAnual) return f;
    var candidata = h.slice(0, 4) + f.slice(4);
    if (candidata < h) candidata = String(Number(h.slice(0, 4)) + 1) + f.slice(4);
    return candidata;
  }
  /* Días que faltan (negativo si ya pasó y no se repite). */
  function diasFaltantes(fecha, seRepiteAnual, hoy) {
    var p = proximaFecha(fecha, seRepiteAnual, hoy);
    if (!p) return null;
    var h = soloFecha(hoy) || hoyISO();
    return Math.round((aFecha(p).getTime() - aFecha(h).getTime()) / 86400000);
  }
  /* Semáforo de aviso anticipado: 30, 15, 7 y 1 día. */
  function semaforo(dias) {
    if (dias == null) return { nivel: "gris", texto: "Sin fecha" };
    if (dias < 0) return { nivel: "gris", texto: "Ya pasó" };
    if (dias === 0) return { nivel: "rojo", texto: "¡Es hoy!" };
    if (dias === 1) return { nivel: "rojo", texto: "¡Es mañana!" };
    if (dias <= 7) return { nivel: "naranja", texto: "Última semana" };
    if (dias <= 15) return { nivel: "amarillo", texto: "Ya casi: 15 días o menos" };
    if (dias <= 30) return { nivel: "amarillo", texto: "Este mes: empieza tu plan" };
    return { nivel: "verde", texto: "Con tiempo" };
  }
  function diasTxt(dias) {
    if (dias == null) return "";
    if (dias < 0) return "pasó hace " + Math.abs(dias) + (Math.abs(dias) === 1 ? " día" : " días");
    if (dias === 0) return "es hoy";
    if (dias === 1) return "falta 1 día";
    return "faltan " + dias + " días";
  }
  /* Plan poco a poco: cuánto guardar por semana y por quincena. */
  function ahorro(presupuesto, dias) {
    var p = Number(presupuesto || 0);
    if (!(p > 0) || dias == null || dias < 0) return null;
    var semanas = Math.max(1, Math.ceil(dias / 7));
    var quincenas = Math.max(1, Math.ceil(dias / 15));
    return {
      semanas: semanas, quincenas: quincenas,
      porSemana: Math.ceil(p / semanas), porQuincena: Math.ceil(p / quincenas)
    };
  }
  function ahorroTxt(presupuesto, dias) {
    var a = ahorro(presupuesto, dias);
    if (!a) return "";
    if (dias <= 7) return "Guarda " + pesos(presupuesto) + " ya: la fecha está encima.";
    return "Guarda " + pesos(a.porSemana) + " por semana (" + pesos(a.porQuincena) +
      " por quincena) y llegas sin deuda.";
  }
  /* Totales de una lista: estimado, comprado, falta y progreso. */
  function totalesLista(items) {
    var r = { estimado: 0, comprado: 0, falta: 0, total: 0, hechos: 0, progreso: 0 };
    (items || []).forEach(function (it) {
      var sub = Number(it.cantidad || 0) * Number(it.precio_estimado || 0);
      r.estimado += sub;
      r.total++;
      if (it.comprado) { r.comprado += sub; r.hechos++; }
    });
    r.falta = r.estimado - r.comprado;
    r.progreso = r.total ? Math.round((r.hechos / r.total) * 100) : 0;
    return r;
  }
  function fechaBonita(f) {
    if (!fechaValida(f)) return String(f || "");
    try {
      return aFecha(f).toLocaleDateString("es-MX", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).replace(".", "");
    } catch (e) { return String(f); }
  }
  /* Fechas ordenadas por cercanía (las que ya pasaron van al final). */
  function ordenarFechas(fechas, hoy) {
    return (fechas || []).slice().sort(function (a, b) {
      var da = diasFaltantes(a.fecha, a.se_repite_anual, hoy);
      var db = diasFaltantes(b.fecha, b.se_repite_anual, hoy);
      var pa = (da == null || da < 0) ? 1 : 0, pb = (db == null || db < 0) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return (da || 0) - (db || 0);
    });
  }
  function ofertaVigente(o, hoy) {
    if (!o || o.activa === false) return false;
    if (!o.fecha_limite) return true;
    return soloFecha(o.fecha_limite) >= (soloFecha(hoy) || hoyISO());
  }
  function descuento(o) {
    var antes = Number(o && o.precio_antes || 0), precio = Number(o && o.precio || 0);
    if (!(antes > precio) || !(precio > 0)) return 0;
    return Math.round(((antes - precio) / antes) * 100);
  }

  /* ----- Etapa 2: calendario de México, saldo, avisos (lógica pura) ----- */
  /* Tercer domingo de junio: Día del Padre en México. */
  function tercerDomingoJunio(anio) {
    var d = new Date(anio, 5, 1);
    var primerDomingo = 1 + ((7 - d.getDay()) % 7);
    return aISO(new Date(anio, 5, primerDomingo + 14));
  }
  /* Tercer viernes de noviembre: arranque aproximado del Buen Fin. */
  function tercerViernesNoviembre(anio) {
    var d = new Date(anio, 10, 1);
    var primerViernes = 1 + ((5 - d.getDay() + 7) % 7);
    return aISO(new Date(anio, 10, primerViernes + 14));
  }
  /* Fechas fuertes de México para un año. Las aproximadas se marcan. */
  function calendarioMexico(anio) {
    var a = Number(anio) || new Date().getFullYear();
    return [
      { clave: "reyes", titulo: "Día de Reyes", tipo: "otro", fecha: a + "-01-06", aproximada: false, nota: "Juguetes y rosca: aparta antes." },
      { clave: "amor", titulo: "Día del Amor y la Amistad", tipo: "otro", fecha: a + "-02-14", aproximada: false, nota: "Flores y regalos suben ese día." },
      { clave: "madres", titulo: "Día de las Madres", tipo: "dia_madres", fecha: a + "-05-10", aproximada: false, nota: "La fecha más fuerte: compra con semanas de anticipación." },
      { clave: "padre", titulo: "Día del Padre", tipo: "otro", fecha: tercerDomingoJunio(a), aproximada: false, nota: "Tercer domingo de junio." },
      { clave: "clases", titulo: "Regreso a clases", tipo: "regreso_clases", fecha: a + "-08-15", aproximada: true, nota: "Fecha aproximada: mediados de agosto. Útiles y mochilas en preventa salen más baratos." },
      { clave: "buenfin", titulo: "Buen Fin", tipo: "otro", fecha: tercerViernesNoviembre(a), aproximada: true, nota: "Fecha aproximada: mediados de noviembre. Prepara tu lista y tu presupuesto antes." },
      { clave: "navidad", titulo: "Navidad", tipo: "navidad", fecha: a + "-12-25", aproximada: false, nota: "Regalos poco a poco desde antes, sin deuda." }
    ];
  }
  /* Próxima vez que cae una fecha del calendario (este año o el que viene). */
  function proximaDelCalendario(cal, hoy) {
    var h = soloFecha(hoy) || hoyISO();
    var anio = Number(h.slice(0, 4));
    var lista = calendarioMexico(anio).concat(calendarioMexico(anio + 1));
    var found = null;
    lista.forEach(function (c) { if (!found && c.clave === cal.clave && c.fecha >= h) found = c; });
    return found || cal;
  }
  function calendarioProximo(hoy) {
    var h = soloFecha(hoy) || hoyISO();
    var anio = Number(h.slice(0, 4));
    var claves = {};
    return calendarioMexico(anio).concat(calendarioMexico(anio + 1))
      .filter(function (c) { return c.fecha >= h; })
      .sort(function (x, y) { return x.fecha < y.fecha ? -1 : 1; })
      .filter(function (c) { if (claves[c.clave]) return false; claves[c.clave] = 1; return true; });
  }
  /* Días que faltan para una fecha guardada, cuidando las que cambian de
     día cada año (Día del Padre y Buen Fin se recalculan solos). */
  function diasFaltantesFecha(f, hoy) {
    if (!f) return null;
    var h = soloFecha(hoy) || hoyISO();
    if (f.se_repite_anual && (f.titulo === "Día del Padre" || f.titulo === "Buen Fin")) {
      var clave = f.titulo === "Día del Padre" ? "padre" : "buenfin";
      var prox = proximaDelCalendario({ clave: clave }, h);
      return Math.round((aFecha(prox.fecha).getTime() - aFecha(h).getTime()) / 86400000);
    }
    return diasFaltantes(f.fecha, f.se_repite_anual, h);
  }
  function proximaFechaDe(f, hoy) {
    if (!f) return "";
    var h = soloFecha(hoy) || hoyISO();
    if (f.se_repite_anual && (f.titulo === "Día del Padre" || f.titulo === "Buen Fin")) {
      return proximaDelCalendario({ clave: f.titulo === "Día del Padre" ? "padre" : "buenfin" }, h).fecha;
    }
    return proximaFecha(f.fecha, f.se_repite_anual, h);
  }
  /* Saldo de un apartado con abonos: cuánto falta por pagar. */
  function saldoApartado(a) {
    var total = Number(a && a.total || 0);
    var abonos = Number(a && a.abono_total || 0);
    return Math.max(0, Math.round((total - abonos) * 100) / 100);
  }
  /* Qué avisos tocan hoy: fechas a 30/15/7/1/0 días. Clave única por
     fecha y día de aviso para no repetir el mismo aviso el mismo día. */
  function avisosQueTocan(fechas, hoy) {
    var h = soloFecha(hoy) || hoyISO();
    var out = [];
    (fechas || []).forEach(function (f) {
      var dias = diasFaltantesFecha(f, h);
      if (dias == null || DIAS_AVISO.indexOf(dias) === -1) return;
      out.push({
        fechaId: f.id, titulo: f.titulo, dias: dias,
        clave: String(f.id) + "|" + dias + "|" + proximaFechaDe(f, h),
        texto: dias === 0 ? "¡Es hoy: " + f.titulo + "! 🎉" :
          dias === 1 ? "Mañana es " + f.titulo + ". ¿Ya tienes todo listo?" :
          "Faltan " + dias + " días para " + f.titulo + ". Compra a tiempo, sin prisas."
      });
    });
    return out;
  }
  function siguienteEstadoIdea(estado) {
    var i = ESTADOS_IDEA.indexOf(estado);
    return ESTADOS_IDEA[(i + 1) % ESTADOS_IDEA.length];
  }
  /* Items para repetir una lista: sin palomita, precio de la última vez. */
  function itemsParaRepetir(items) {
    return (items || []).map(function (it) {
      return {
        nombre: it.nombre, cantidad: it.cantidad,
        precio_estimado: Number(it.ultimo_precio || 0) > 0 ? Number(it.ultimo_precio) : Number(it.precio_estimado || 0),
        ultimo_precio: Number(it.ultimo_precio || 0),
        comprado: false, se_esta_acabando: false
      };
    });
  }

  /* ---------------------------------------------------------------- Supabase */
  var _sb = null;
  function sb() {
    if (_sb) return _sb;
    if (!CONFIG_OK) return null;
    try {
      if (!window.supabase || !window.supabase.createClient) return null;
      _sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
      return _sb;
    } catch (e) { return null; }
  }
  function noDB() { return { data: null, error: { message: "BASE_NO_ACTIVA" } }; }
  async function q(fn) {
    var c = sb(); if (!c) return noDB();
    try { return await fn(c); }
    catch (e) { return { data: null, error: { message: String((e && e.message) || e) } }; }
  }

  var DB = {
    perfil: function (uid) { return q(async function (c) {
      try {
        if (c.rpc) {
          var r = await c.rpc("mi_perfil");
          if (!r.error && r.data && r.data[0]) return { data: r.data[0], error: null };
        }
      } catch (e) { /* sigue al plan B */ }
      return c.from("perfiles").select("*").eq("id", uid).maybeSingle();
    }); },
    crearPerfil: function (f) { return q(function (c) { return c.from("perfiles").insert(f).select().single(); }); },
    editarPerfil: function (uid, f) { return q(function (c) { return c.from("perfiles").update(f).eq("id", uid).select().single(); }); },
    /* Privacidad: el admin NUNCA lee perfiles ni colonias de personas.
       Solo conteos agregados por rol, sin nombres ni teléfonos. */
    conteoPerfiles: function () { return q(function (c) { return c.rpc("conteo_perfiles"); }); },

    misFechas: function (uid) { return q(function (c) { return c.from("fechas_importantes").select("*").eq("usuario_id", uid).order("fecha").limit(200); }); },
    crearFecha: function (f) { return q(function (c) { return c.from("fechas_importantes").insert(f).select().single(); }); },
    editarFecha: function (id, f) { return q(function (c) { return c.from("fechas_importantes").update(f).eq("id", id).select().single(); }); },
    borrarFecha: function (id) { return q(function (c) { return c.from("fechas_importantes").delete().eq("id", id); }); },

    misListas: function (uid) { return q(function (c) { return c.from("listas").select("*").eq("usuario_id", uid).order("creado_en", { ascending: false }).limit(100); }); },
    crearLista: function (f) { return q(function (c) { return c.from("listas").insert(f).select().single(); }); },
    editarLista: function (id, f) { return q(function (c) { return c.from("listas").update(f).eq("id", id).select().single(); }); },
    borrarLista: function (id) { return q(function (c) { return c.from("listas").delete().eq("id", id); }); },
    itemsDeListas: function (uid) { return q(function (c) { return c.from("lista_items").select("*").eq("usuario_id", uid).order("creado_en").limit(1000); }); },
    crearItem: function (f) { return q(async function (c) {
      var r = await c.from("lista_items").insert(f).select().single();
      if (r.error && /se_esta_acabando|ultimo_precio|column/i.test(String(r.error.message || ""))) {
        var copia = Object.assign({}, f); delete copia.se_esta_acabando; delete copia.ultimo_precio;
        return c.from("lista_items").insert(copia).select().single();
      }
      return r;
    }); },
    editarItem: function (id, f) { return q(async function (c) {
      var r = await c.from("lista_items").update(f).eq("id", id).select().single();
      if (r.error && /se_esta_acabando|ultimo_precio|column/i.test(String(r.error.message || ""))) {
        var copia = Object.assign({}, f); delete copia.se_esta_acabando; delete copia.ultimo_precio;
        if (!Object.keys(copia).length) return r;
        return c.from("lista_items").update(copia).eq("id", id).select().single();
      }
      return r;
    }); },
    borrarItem: function (id) { return q(function (c) { return c.from("lista_items").delete().eq("id", id); }); },

    negociosPublicos: function () { return q(function (c) { return c.from("negocios").select("*").eq("aprobado", true).eq("pausado", false).eq("activo", true).order("nombre"); }); },
    negociosTodos: function () { return q(function (c) { return c.from("negocios").select("*").order("creado_en", { ascending: false }).limit(300); }); },
    miNegocio: function (uid) { return q(function (c) { return c.from("negocios").select("*").eq("dueno_id", uid).maybeSingle(); }); },
    crearNegocio: function (f) { return q(function (c) { return c.from("negocios").insert(f).select().single(); }); },
    editarNegocio: function (id, f) { return q(function (c) { return c.from("negocios").update(f).eq("id", id).select().single(); }); },
    borrarNegocio: function (id) { return q(function (c) { return c.from("negocios").delete().eq("id", id); }); },

    ofertasPublicas: function () { return q(function (c) { return c.from("ofertas").select("*").eq("activa", true).order("creado_en", { ascending: false }).limit(300); }); },
    ofertasTodas: function () { return q(function (c) { return c.from("ofertas").select("*").order("creado_en", { ascending: false }).limit(300); }); },
    ofertasNegocio: function (id) { return q(function (c) { return c.from("ofertas").select("*").eq("negocio_id", id).order("creado_en", { ascending: false }).limit(200); }); },
    crearOferta: function (f) { return q(function (c) { return c.from("ofertas").insert(f).select().single(); }); },
    editarOferta: function (id, f) { return q(function (c) { return c.from("ofertas").update(f).eq("id", id).select().single(); }); },
    borrarOferta: function (id) { return q(function (c) { return c.from("ofertas").delete().eq("id", id); }); },

    crearApartado: function (f) { return q(function (c) { return c.from("apartados").insert(f).select().single(); }); },
    apartadosCliente: function (uid) { return q(function (c) { return c.from("apartados").select("*").eq("cliente_id", uid).order("creado_en", { ascending: false }).limit(100); }); },
    apartadosNegocio: function (id) { return q(function (c) { return c.from("apartados").select("*").eq("negocio_id", id).order("creado_en", { ascending: false }).limit(300); }); },
    /* Privacidad: Gestión ve apartados SIN colonia, nombre ni teléfono
       del cliente (función segura en la base). La colonia de una persona
       solo la ve el negocio donde apartó, y nadie más. */
    apartadosTodos: function () { return q(function (c) { return c.rpc("apartados_admin"); }); },
    apartadosPorColonia: function () { return q(function (c) { return c.rpc("apartados_por_colonia"); }); },
    estadoApartado: function (id, estado) { return q(function (c) { return c.from("apartados").update({ estado: estado }).eq("id", id).select().single(); }); },
    editarApartado: function (id, f) { return q(function (c) { return c.from("apartados").update(f).eq("id", id).select().single(); }); },

    /* Etapa 2: personas e ideas de regalo. Solo las ve su dueño. */
    misPersonas: function (uid) { return q(function (c) { return c.from("personas_regalo").select("*").eq("usuario_id", uid).order("nombre").limit(200); }); },
    crearPersona: function (f) { return q(function (c) { return c.from("personas_regalo").insert(f).select().single(); }); },
    editarPersona: function (id, f) { return q(function (c) { return c.from("personas_regalo").update(f).eq("id", id).select().single(); }); },
    borrarPersona: function (id) { return q(function (c) { return c.from("personas_regalo").delete().eq("id", id); }); },
    misIdeas: function (uid) { return q(function (c) { return c.from("ideas_regalo").select("*").eq("usuario_id", uid).order("creado_en", { ascending: false }).limit(500); }); },
    crearIdea: function (f) { return q(function (c) { return c.from("ideas_regalo").insert(f).select().single(); }); },
    editarIdea: function (id, f) { return q(function (c) { return c.from("ideas_regalo").update(f).eq("id", id).select().single(); }); },
    borrarIdea: function (id) { return q(function (c) { return c.from("ideas_regalo").delete().eq("id", id); }); },

    /* Etapa 2: suscripción de avisos tipo alerta de este teléfono. */
    guardarSuscripcion: function (f) { return q(function (c) {
      return c.from("push_suscripciones").upsert(f, { onConflict: "endpoint" }).select().single();
    }); }
  };

  /* ---------------------------------------------------------------- estado */
  var S = {
    user: null, perfil: null, miNegocio: null,
    fechas: [], listas: [], items: [], personas: [], ideas: [],
    negocios: [], ofertas: [], misApartados: [],
    misOfertas: [], apartadosRecibidos: [],
    admNegocios: [], admOfertas: [], admApartados: [], admConteo: [], admColonias: [],
    route: "inicio", param: null, filtro: "", cargando: false, instalar: null
  };
  function esAdmin() { return !!(S.perfil && S.perfil.rol === "admin"); }
  function esNegocio() { return !!(S.perfil && S.perfil.rol === "negocio"); }
  function esCliente() { return !!(S.perfil && S.perfil.rol === "cliente"); }
  function rolTexto(r) { return (r === "negocio" || r === "admin") ? "Dueño" : "Cliente"; }
  function itemsDe(listaId) { return S.items.filter(function (it) { return String(it.lista_id) === String(listaId); }); }
  function negocioPorId(id) {
    var n = null;
    S.negocios.concat(S.admNegocios).forEach(function (x) { if (String(x.id) === String(id)) n = x; });
    if (!n && S.miNegocio && String(S.miNegocio.id) === String(id)) n = S.miNegocio;
    return n;
  }
  function ofertaPorId(id) {
    var o = null;
    S.ofertas.concat(S.misOfertas).concat(S.admOfertas).forEach(function (x) { if (String(x.id) === String(id)) o = x; });
    return o;
  }

  /* ---------------------------------------------------------------- router */
  var RUTAS = ["inicio", "fechas", "listas", "lista", "regalos", "ofertas", "mis-apartados",
    "mi-negocio", "registro", "login", "olvide", "nueva-clave", "admin", "cuenta", "guia", "privacidad"];
  function parseHash() {
    var h = (window.location.hash || "#/inicio").replace(/^#\/?/, "");
    var partes = h.split("/");
    var route = partes[0] || "inicio";
    if (RUTAS.indexOf(route) === -1) route = "inicio";
    var param = null;
    try { param = partes[1] ? decodeURIComponent(partes[1]) : null; } catch (e) { param = null; }
    return { route: route, param: param };
  }
  function ir(hash) { if (window.location.hash === hash) { render(); cargar(); } else { window.location.hash = hash; } }

  /* ---------------------------------------------------------------- sesión */
  async function cargarSesion() {
    var c = sb();
    S.user = null; S.perfil = null; S.miNegocio = null;
    if (!c || !c.auth) return;
    try {
      var r = await c.auth.getSession();
      var ses = r && r.data ? r.data.session : null;
      S.user = ses ? ses.user : null;
      if (S.user) {
        var p = await DB.perfil(S.user.id);
        S.perfil = p.data || null;
        if (!S.perfil) {
          /* El perfil no se guardó al registrarse: se crea ahora desde los
             datos del registro. El rol nunca puede ser admin desde aquí. */
          var meta = S.user.user_metadata || {};
          var rol = meta.rol === "negocio" ? "negocio" : "cliente";
          var nuevo = {
            id: S.user.id,
            nombre: (meta.nombre && String(meta.nombre).trim()) || String(S.user.email || "Cliente").split("@")[0],
            telefono: meta.telefono || null,
            colonia: meta.colonia || null,
            rol: rol
          };
          var ins = await DB.crearPerfil(nuevo);
          if (ins && ins.data) S.perfil = ins.data;
          else { var p2 = await DB.perfil(S.user.id); S.perfil = p2.data || null; }
        }
        if (S.perfil && S.perfil.rol === "negocio") {
          var n = await DB.miNegocio(S.user.id);
          S.miNegocio = n.data || null;
        }
      }
    } catch (e) { S.user = null; S.perfil = null; S.miNegocio = null; }
  }

  /* ---------------------------------------------------------------- piezas de vista */
  function bannerDB() {
    if (CONFIG_OK) return "";
    return '<div class="warn">⚠️ La base aún no está activada: falta poner la URL y la clave pública de Supabase en <b>config.js</b>. La app abre, pero todavía no se pueden guardar fechas, listas ni apartados.</div>';
  }
  function privacidadHTML() {
    return '<p class="privacidad">🔒 <b>Tu privacidad:</b> tus fechas y tus listas solo las ves tú. <b>Tu colonia es privada: nadie la ve, solo el negocio donde apartas.</b> Tu teléfono igual: solo ese negocio. No vendemos ni compartimos tus datos, y no usamos publicidad ni rastreo. <a href="#/privacidad">Ver el aviso completo</a>.</p>';
  }
  function pillApartado(estado) { return '<span class="pill ' + esc(estado) + '">' + esc(ESTADO_APARTADO_TXT[estado] || estado) + "</span>"; }
  function vacio(emoji, titulo, texto, extra) {
    return '<div class="empty"><div class="big">' + emoji + '</div><p><b>' + titulo + "</b></p>" + (texto ? "<p>" + texto + "</p>" : "") + (extra || "") + "</div>";
  }
  function campo(id, etiqueta, atributos, valor, extra) {
    return '<div class="field"><label for="' + id + '">' + etiqueta + '</label><input id="' + id + '" ' + atributos + ' value="' + esc(valor || "") + '">' + (extra || "") + "</div>";
  }
  function selectCampo(id, etiqueta, opciones, textos, valor) {
    return '<div class="field"><label for="' + id + '">' + etiqueta + '</label><select id="' + id + '" name="' + id.split("-").slice(1).join("-") + '">' +
      opciones.map(function (o) {
        return '<option value="' + esc(o) + '"' + (o === valor ? " selected" : "") + ">" + esc(textos[o] || o) + "</option>";
      }).join("") + "</select></div>";
  }
  function semaforoHTML(dias) {
    var s = semaforo(dias);
    return '<span class="semaforo ' + s.nivel + '">' + esc(s.texto) + "</span>";
  }
  function planHTML(presupuesto, dias) {
    var t = ahorroTxt(presupuesto, dias);
    if (!t) return "";
    return '<p class="meta">🐷 <b>Plan poco a poco:</b> ' + esc(t) + "</p>";
  }
  function cardFecha(f) {
    var dias = diasFaltantesFecha(f);
    var prox = proximaFechaDe(f);
    return '<div class="card"><div class="row space"><h3>' + esc(TIPO_FECHA_TXT[f.tipo] || "📌") + " · " + esc(f.titulo) + "</h3>" + semaforoHTML(dias) + "</div>" +
      '<p class="meta">📅 ' + esc(fechaBonita(prox)) + (f.se_repite_anual ? " · se repite cada año" : "") + "</p>" +
      '<p><span class="dias">' + esc(diasTxt(dias)) + "</span>" +
      (Number(f.presupuesto || 0) > 0 ? ' <span class="meta">· presupuesto <b>' + pesos(f.presupuesto) + "</b></span>" : "") + "</p>" +
      planHTML(f.presupuesto, dias) +
      (f.notas ? '<p class="meta">📝 ' + esc(f.notas) + "</p>" : "") +
      '<div class="row acciones"><a class="btn btn-sm" href="#/fechas/' + esc(f.id) + '">✏️ Editar</a>' +
      '<button class="btn btn-sm btn-danger" data-act="borrar-fecha" data-id="' + esc(f.id) + '">Borrar</button></div></div>';
  }
  function cardLista(l) {
    var t = totalesLista(itemsDe(l.id));
    var dias = l.fecha_objetivo ? diasFaltantes(l.fecha_objetivo, false) : null;
    return '<a class="card" href="#/lista/' + esc(l.id) + '"><div class="row space"><h3>' + esc(TIPO_LISTA_TXT[l.tipo] || "") + " · " + esc(l.titulo) + "</h3>" +
      (dias != null ? semaforoHTML(dias) : "") + "</div>" +
      (l.fecha_objetivo ? '<p class="meta">📅 Para el ' + esc(fechaBonita(l.fecha_objetivo)) + " · " + esc(diasTxt(dias)) + "</p>" : "") +
      '<div class="barra"><div style="width:' + t.progreso + '%"></div></div>' +
      '<p class="meta"><b>' + t.progreso + "%</b> comprado · " + t.hechos + " de " + t.total + " cosas · estimado <b>" + pesos(t.estimado) + "</b> · falta <b>" + pesos(t.falta) + "</b></p>" +
      (Number(l.presupuesto || 0) > 0 ? '<p class="meta">💰 Presupuesto: <b>' + pesos(l.presupuesto) + "</b></p>" + planHTML(l.presupuesto, dias) : "") +
      "</a>";
  }
  function cardOferta(o, conApartar) {
    var n = negocioPorId(o.negocio_id);
    var desc = descuento(o);
    var dias = o.fecha_limite ? diasFaltantes(o.fecha_limite, false) : null;
    var h = '<div class="card">' +
      (desc ? '<span class="badge">🔥 ' + desc + "% menos en preventa</span>" : "") +
      "<h3>" + esc(o.titulo) + "</h3>" +
      (n ? '<p class="meta">🏪 ' + esc(n.nombre) + " · 📍 " + esc(n.colonia) + (n.giro ? " · " + esc(n.giro) : "") + "</p>" : "") +
      (o.descripcion ? '<p class="meta">' + esc(o.descripcion) + "</p>" : "") +
      '<p><span class="precio">' + pesos(o.precio) + "</span>" +
      (Number(o.precio_antes || 0) > Number(o.precio || 0) ? ' <span class="precio-antes">' + pesos(o.precio_antes) + "</span>" : "") + "</p>" +
      (o.fecha_limite ? '<p class="meta">⏳ Precio de preventa hasta el ' + esc(fechaBonita(o.fecha_limite)) + " · " + esc(diasTxt(dias)) + "</p>" : "") +
      (o.apartado_disponible
        ? '<p class="meta">📌 Puedes apartarlo' + (Number(o.anticipo || 0) > 0 ? " con anticipo de <b>" + pesos(o.anticipo) + "</b>" : "") + ". El apartado se confirma con el negocio, sin pago en la app.</p>"
        : '<p class="meta">📌 Sin apartado: se compra directo en el negocio.</p>');
    if (conApartar && o.apartado_disponible) {
      if (esCliente()) {
        h += '<form data-form="apartar" data-oferta="' + esc(o.id) + '" novalidate>' +
          '<div class="field"><label for="ap-cant-' + esc(o.id) + '">¿Cuántos apartas?</label>' +
          '<input id="ap-cant-' + esc(o.id) + '" name="cantidad" type="number" inputmode="numeric" min="1" max="99" step="1" value="1"></div>' +
          '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">📌 Apartar ahora</button></form>";
      } else if (!S.user) {
        h += '<p><a class="btn btn-primary btn-block" href="#/registro/cliente">Crear mi cuenta para apartar</a></p>';
      }
    }
    if (n) {
      var wa = waLink(n.telefono, "Hola, vi su oferta \"" + o.titulo + "\" en Compra a Tiempo.");
      if (wa) h += '<p class="meta"><a href="' + esc(wa) + '" target="_blank" rel="noopener">💬 WhatsApp</a> · <a href="' + esc(telLink(n.telefono)) + '">📞 Llamar</a></p>';
    }
    return h + "</div>";
  }

  /* ---------------------------------------------------------------- avisos tipo alerta */
  /* Cesar pidió que el aviso llegue como mensaje o alerta en la pantalla
     del teléfono, tipo WhatsApp. Eso es Web Push: necesita la app
     instalada, permiso de la persona y el envío diario desde Supabase
     (función enviar-avisos, ver README). Como respaldo, al abrir la app
     también se muestra la alerta local, sin repetirla el mismo día. */
  function avisosSoportados() {
    return typeof window !== "undefined" && "Notification" in window &&
      "serviceWorker" in navigator && "PushManager" in window;
  }
  function permisoAvisos() {
    try { return ("Notification" in window) ? Notification.permission : "sin-soporte"; }
    catch (e) { return "sin-soporte"; }
  }
  function urlBase64AUint8(base64) {
    var relleno = "=".repeat((4 - (base64.length % 4)) % 4);
    var b64 = (base64 + relleno).replace(/-/g, "+").replace(/_/g, "/");
    var crudo = window.atob(b64);
    var out = new Uint8Array(crudo.length);
    for (var i = 0; i < crudo.length; i++) out[i] = crudo.charCodeAt(i);
    return out;
  }
  function claveABase64Url(buffer) {
    var bytes = new Uint8Array(buffer), bin = "";
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return window.btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  /* Al abrir la app: alerta local de respaldo, una vez por aviso por día. */
  async function mostrarAvisosLocales(fechas) {
    try {
      if (!S.user || esAdmin() || permisoAvisos() !== "granted") return 0;
      var tocan = avisosQueTocan(fechas && fechas.length ? fechas : S.fechas);
      if (!tocan.length) return 0;
      var vistos = {};
      try { vistos = JSON.parse(window.localStorage.getItem("compra-avisos-vistos") || "{}"); } catch (e) { vistos = {}; }
      var hoy = hoyISO(), mostrados = 0;
      var reg = null;
      try { reg = await navigator.serviceWorker.getRegistration(); } catch (e) { reg = null; }
      for (var i = 0; i < tocan.length; i++) {
        var a = tocan[i];
        if (vistos[a.clave] === hoy) continue;
        var opciones = {
          body: a.texto, icon: "compra-claro-icon-192.png",
          badge: "compra-claro-icon-192.png", tag: "compra-" + a.clave,
          data: { url: "./#/fechas" }
        };
        if (reg && reg.showNotification) await reg.showNotification("🛍️ Compra a Tiempo", opciones);
        else if ("Notification" in window) new Notification("🛍️ Compra a Tiempo", opciones);
        vistos[a.clave] = hoy; mostrados++;
      }
      try { window.localStorage.setItem("compra-avisos-vistos", JSON.stringify(vistos)); } catch (e) { /* ok */ }
      return mostrados;
    } catch (e) { return 0; }
  }
  /* Botón «Activar avisos»: permiso + suscripción push de este teléfono. */
  async function activarAvisos() {
    if (!S.user) { toast("Entra con tu cuenta para activar los avisos.", true); return; }
    if (!avisosSoportados()) {
      toast("Este navegador no deja avisos tipo alerta. Instala la app desde Chrome y vuelve a intentarlo.", true);
      return;
    }
    var permiso = permisoAvisos();
    if (permiso === "default") {
      try { permiso = await Notification.requestPermission(); } catch (e) { permiso = "denied"; }
    }
    if (permiso !== "granted") {
      toast("Los avisos quedaron bloqueados. Actívalos en los ajustes del navegador para esta app.", true);
      render(); return;
    }
    await mostrarAvisosLocales(S.fechas);
    if (!VAPID_OK) {
      toast("Avisos activados en este teléfono 🔔 Llegarán al abrir la app. Para que lleguen aunque esté cerrada falta terminar la conexión de envío (ver README).");
      render(); return;
    }
    try {
      var reg = await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64AUint8(VAPID_PUBLIC_KEY)
        });
      }
      var r = await DB.guardarSuscripcion({
        usuario_id: S.user.id, endpoint: sub.endpoint,
        p256dh: claveABase64Url(sub.getKey("p256dh")),
        auth: claveABase64Url(sub.getKey("auth"))
      });
      if (r.error) { toast("Permiso dado, pero no se pudo guardar este teléfono para los avisos. Intenta de nuevo.", true); return; }
      try { window.localStorage.setItem("compra-avisos-push", "1"); } catch (e) { /* ok */ }
      toast("¡Avisos activados! 🔔 Te llegarán como alerta en la pantalla, aunque la app esté cerrada.");
    } catch (e) {
      toast("No se pudo activar el aviso tipo alerta en este teléfono. Al abrir la app sí te avisaremos.", true);
    }
    render();
  }
  function avisosHTML() {
    if (!S.user || esAdmin()) return "";
    var permiso = permisoAvisos();
    var pushListo = false;
    try { pushListo = window.localStorage.getItem("compra-avisos-push") === "1"; } catch (e) { pushListo = false; }
    var estado = !avisosSoportados()
      ? "Este navegador no deja avisos tipo alerta. Instala la app desde Chrome (Añadir a pantalla principal) para recibirlos como mensaje en tu pantalla."
      : permiso === "granted" && pushListo && VAPID_OK
        ? "✅ Avisos activados: te llegarán como alerta en la pantalla de tu teléfono, aunque la app esté cerrada, a los 30, 15, 7, 1 y 0 días de cada fecha."
        : permiso === "granted"
          ? "🔔 Permiso dado: al abrir la app te mostramos la alerta en la pantalla. Para que llegue como mensaje aunque la app esté cerrada, toca el botón y termina la activación."
          : permiso === "denied"
            ? "Los avisos están bloqueados en este navegador. Actívalos en los ajustes del sitio para recibir la alerta."
            : "Activa los avisos y te llegarán como mensaje o alerta en la pantalla de tu teléfono, tipo WhatsApp, a los 30, 15, 7, 1 y 0 días de cada fecha. Mejor con la app instalada.";
    return '<div class="card"><h3>🔔 Avisos tipo alerta</h3><p class="meta">' + estado + "</p>" +
      (permiso !== "denied" && avisosSoportados()
        ? '<p><button class="btn btn-primary btn-block" data-act="activar-avisos">🔔 Activar avisos</button></p>' : "") +
      "</div>";
  }

  /* ---------------------------------------------------------------- calendario de México */
  function calendarioHTML() {
    var proximas = calendarioProximo();
    var h = "<h2>🇲🇽 Calendario de México</h2>" +
      '<p class="sub">Las fechas fuertes del año. Agrégalas a tus fechas con tu presupuesto y te avisamos antes, poco a poco.</p>';
    h += proximas.map(function (c) {
      var dias = diasFaltantes(c.fecha, false);
      var yaEsta = S.fechas.some(function (f) { return f.titulo === c.titulo; });
      return '<div class="card"><div class="row space"><h3>' + esc(TIPO_FECHA_TXT[c.tipo] || "📌") + " · " + esc(c.titulo) + "</h3>" + semaforoHTML(dias) + "</div>" +
        '<p class="meta">📅 ' + esc(fechaBonita(c.fecha)) + (c.aproximada ? " (fecha aproximada)" : "") + " · " + esc(diasTxt(dias)) + "</p>" +
        '<p class="meta">' + esc(c.nota) + "</p>" +
        (yaEsta
          ? '<p class="meta">✅ Ya está en tus fechas.</p>'
          : '<form data-form="agregar-calendario" data-clave="' + esc(c.clave) + '" novalidate>' +
            campo("cal-pres-" + c.clave, "Presupuesto pensado ($)", 'name="presupuesto" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 1500"', "") +
            '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">➕ Agregar a mis fechas</button></form>") +
        "</div>";
    }).join("");
    return h;
  }

  /* ---------------------------------------------------------------- vista: personas e ideas */
  function ideasDe(personaId) {
    return S.ideas.filter(function (i) { return String(i.persona_id) === String(personaId); });
  }
  function formPersona(p) {
    p = p || {};
    return '<form data-form="' + (p.id ? "editar-persona" : "crear-persona") + '" data-id="' + esc(p.id || "") + '" novalidate>' +
      campo("pe-nombre", '¿Para quién es? <span class="req">*</span>', 'name="nombre" required maxlength="80" placeholder="Ej. Mamá, mi hija Ana…"', p.nombre) +
      campo("pe-relacion", "Relación", 'name="relacion" maxlength="60" placeholder="Ej. Mamá, esposa, amigo…"', p.relacion) +
      campo("pe-gustos", "Qué le gusta", 'name="gustos" maxlength="160" placeholder="Ej. Perfume dulce, flores, libros…"', p.gustos) +
      campo("pe-tallas", "Tallas y datos útiles", 'name="tallas" maxlength="120" placeholder="Ej. Blusa M, zapato 24…"', p.tallas) +
      '<div class="field"><label for="pe-notas">Notas</label><textarea id="pe-notas" name="notas" maxlength="200" placeholder="Lo que mencionó que quiere…">' + esc(p.notas || "") + "</textarea></div>" +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">" +
      (p.id ? "Guardar cambios" : "Guardar persona") + "</button></form>" +
      (p.id ? '<p><a class="btn btn-ghost btn-block" href="#/regalos">Cancelar edición</a></p>' : "");
  }
  function formIdea(idea) {
    idea = idea || {};
    var opciones = S.personas.map(function (p) { return p.id; });
    var textos = {};
    S.personas.forEach(function (p) { textos[p.id] = p.nombre; });
    return '<form data-form="' + (idea.id ? "editar-idea" : "crear-idea") + '" data-id="' + esc(idea.id || "") + '" novalidate>' +
      selectCampo("id-persona", "¿Para quién?", opciones, textos, idea.persona_id || (S.personas[0] && S.personas[0].id)) +
      campo("id-titulo", 'Idea de regalo <span class="req">*</span>', 'name="titulo" required maxlength="100" placeholder="Ej. Perfume, mochila, cena…"', idea.titulo) +
      campo("id-precio", "Precio estimado ($)", 'name="precio_estimado" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 600"', idea.precio_estimado) +
      selectCampo("id-estado", "Estado", ESTADOS_IDEA, ESTADO_IDEA_TXT, idea.estado || "idea") +
      campo("id-fecha", "¿Para qué día?", 'name="fecha_objetivo" type="date"', soloFecha(idea.fecha_objetivo)) +
      '<div class="field"><label for="id-notas">Notas</label><textarea id="id-notas" name="notas" maxlength="200" placeholder="Dónde lo viste, color, talla…">' + esc(idea.notas || "") + "</textarea></div>" +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">" +
      (idea.id ? "Guardar cambios" : "Guardar idea") + "</button></form>" +
      (idea.id ? '<p><a class="btn btn-ghost btn-block" href="#/regalos">Cancelar edición</a></p>' : "");
  }
  function cardIdea(i) {
    var dias = i.fecha_objetivo ? diasFaltantes(i.fecha_objetivo, false) : null;
    return '<div class="card"><div class="row space"><b>' + esc(i.titulo) + '</b>' +
      '<span class="pill idea-' + esc(i.estado) + '">' + esc(ESTADO_IDEA_TXT[i.estado] || i.estado) + "</span></div>" +
      (Number(i.precio_estimado || 0) > 0 ? '<p class="meta">💰 Estimado: <b>' + pesos(i.precio_estimado) + "</b></p>" : "") +
      (i.fecha_objetivo ? '<p class="meta">📅 Para el ' + esc(fechaBonita(i.fecha_objetivo)) + " · " + esc(diasTxt(dias)) + "</p>" : "") +
      (i.notas ? '<p class="meta">📝 ' + esc(i.notas) + "</p>" : "") +
      '<div class="row acciones">' +
      '<button class="btn btn-sm btn-verde" data-act="estado-idea" data-id="' + esc(i.id) + '">➡️ Marcar: ' + esc(ESTADO_IDEA_TXT[siguienteEstadoIdea(i.estado)]) + "</button>" +
      '<a class="btn btn-sm" href="#/regalos/idea:' + esc(i.id) + '">✏️ Editar</a>' +
      '<button class="btn btn-sm btn-danger" data-act="borrar-idea" data-id="' + esc(i.id) + '">Borrar</button></div></div>';
  }
  function viewRegalos() {
    var h = "<h1>🎁 Personas e ideas de regalo</h1>" + bannerDB();
    if (!S.user) {
      return h + '<p class="sub">Entra con tu cuenta para guardar ideas de regalo por persona, con gustos, tallas y qué ya le regalaste.</p>' +
        '<p><a class="btn btn-primary btn-block" href="#/registro/cliente">Crear mi cuenta</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/login">Ya tengo cuenta · Entrar</a></p>';
    }
    if (esAdmin()) return h + '<p class="sub">Como fundador ves la app desde <a href="#/admin">Gestión</a>.</p>';
    h += '<p class="sub">Apunta la idea cuando la veas, no el día de la fecha. Marca comprado, envuelto y entregado con un toque.</p>';
    var editPersona = null, editIdea = null;
    if (S.param && String(S.param).indexOf("idea:") === 0) {
      var iid = String(S.param).slice(5);
      S.ideas.forEach(function (i) { if (String(i.id) === iid) editIdea = i; });
    } else if (S.param) {
      S.personas.forEach(function (p) { if (String(p.id) === String(S.param)) editPersona = p; });
    }
    h += "<h2>" + (editPersona ? "✏️ Editar persona" : "➕ Agregar una persona") + "</h2>" + formPersona(editPersona);
    if (S.personas.length) {
      h += "<h2>" + (editIdea ? "✏️ Editar idea" : "💡 Nueva idea de regalo") + "</h2>" + formIdea(editIdea);
    }
    h += "<h2>🎁 Tus personas (" + S.personas.length + ")</h2>";
    if (S.cargando && !S.personas.length) h += '<p class="small">Cargando…</p>';
    else if (!S.personas.length) h += vacio("🎁", "Aún no agregas personas", "Agrega a mamá, tu pareja, tus hijos… y guarda ideas para cada quien.");
    else {
      h += S.personas.map(function (p) {
        var ideas = ideasDe(p.id);
        var vivas = ideas.filter(function (i) { return i.estado !== "entregado"; });
        var historial = ideas.filter(function (i) { return i.estado === "entregado"; });
        var totalIdeas = vivas.reduce(function (sum, i) { return sum + Number(i.precio_estimado || 0); }, 0);
        return '<div class="card"><div class="row space"><h3>🎁 ' + esc(p.nombre) + "</h3>" +
          (p.relacion ? '<span class="pill">' + esc(p.relacion) + "</span>" : "") + "</div>" +
          (p.gustos ? '<p class="meta">❤️ Le gusta: ' + esc(p.gustos) + "</p>" : "") +
          (p.tallas ? '<p class="meta">📏 Tallas y datos: ' + esc(p.tallas) + "</p>" : "") +
          (p.notas ? '<p class="meta">📝 ' + esc(p.notas) + "</p>" : "") +
          '<p class="meta">' + vivas.length + " idea(s) en camino" +
          (totalIdeas > 0 ? " · estimado <b>" + pesos(totalIdeas) + "</b>" : "") + "</p>" +
          '<div class="row acciones"><a class="btn btn-sm" href="#/regalos/' + esc(p.id) + '">✏️ Editar persona</a>' +
          '<button class="btn btn-sm btn-danger" data-act="borrar-persona" data-id="' + esc(p.id) + '">Borrar</button></div></div>' +
          vivas.map(cardIdea).join("") +
          (historial.length
            ? "<h3>✅ Ya le regalaste</h3>" + historial.map(cardIdea).join("")
            : "");
      }).join("");
    }
    return h + privacidadHTML();
  }

  /* ---------------------------------------------------------------- vista: inicio */
  function viewInicio() {
    var h = '<div class="hero"><h1>🛍️ ' + esc(APP_NAME) + '</h1><p class="lema">Compra a tiempo, sin prisas y sin estrés.</p>' +
      '<p class="sub">Te recordamos tus compras <b>antes</b> de la fecha, poco a poco, para que no pagues más caro a última hora.</p></div>' + bannerDB();
    h += '<div class="card"><h3>😰 ¿Te suena conocido?</h3>' +
      '<p class="meta">El 23 de diciembre corriendo por el regalo, todo caro y agotado. El cumpleaños que se acordó el mismo día. La despensa cuando ya no hay nada en casa.</p>' +
      '<p class="meta">El problema no eres tú: es comprar a última hora. Aquí guardas tus fechas y tus listas, y la app te avisa como alerta en tu pantalla con 30, 15, 7, 1 y 0 días de anticipación, con cuánto guardar cada semana.</p></div>';
    if (!S.user) {
      h += '<p class="row"><a class="btn btn-primary" href="#/registro/cliente">Crear mi cuenta</a> <a class="btn btn-ghost" href="#/login">Entrar</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/registro/negocio">🏪 Tengo un negocio · Registrarme</a></p>';
    } else {
      var nombre = (S.perfil && S.perfil.nombre ? S.perfil.nombre : "").split(" ")[0];
      h += '<div class="saludo">Hola, <b>' + esc(nombre) + "</b> 👋</div>";
      if (esAdmin()) {
        h += '<p><a class="btn btn-primary btn-block" href="#/admin">🛠️ Ir a Gestión</a></p>';
      } else {
        var proximas = ordenarFechas(S.fechas).filter(function (f) {
          var d = diasFaltantes(f.fecha, f.se_repite_anual);
          return d != null && d >= 0;
        }).slice(0, 3);
        if (proximas.length) {
          h += "<h2>⏰ Tus próximas fechas</h2>" + proximas.map(cardFecha).join("") +
            '<p><a class="btn btn-ghost btn-block" href="#/fechas">Ver todas mis fechas</a></p>';
        } else {
          h += '<div class="card"><h3>⏰ Empieza con tu primera fecha</h3>' +
            '<p class="meta">Guarda un cumpleaños, Navidad o la quincena y te avisamos antes, con plan de ahorro por semana.</p>' +
            '<p><a class="btn btn-primary btn-block" href="#/fechas">Agregar una fecha</a></p></div>';
        }
        h += avisosHTML();
        h += '<p><a class="btn btn-ghost btn-block" href="#/regalos">🎁 Personas e ideas de regalo</a></p>';
        if (esNegocio()) h += '<p><a class="btn btn-primary btn-block" href="#/mi-negocio">🏪 Mi negocio y mis ofertas</a></p>';
      }
    }
    var vigentes = S.ofertas.filter(function (o) { return ofertaVigente(o); }).slice(0, 4);
    h += "<h2>🔥 Ofertas de preventa cerca de ti</h2>";
    if (S.cargando && !S.ofertas.length) h += '<p class="small">Cargando ofertas…</p>';
    else if (!vigentes.length) {
      h += vacio("🛍️", "Todavía no hay ofertas publicadas",
        "Estamos invitando primero a los negocios de " + esc(CIUDAD) + ". Si tienes un negocio, regístralo y publica tu preventa.",
        '<p><a class="btn btn-primary" href="#/registro/negocio">🏪 Tengo un negocio · Registrarme</a></p>');
    } else {
      h += vigentes.map(function (o) { return cardOferta(o, true); }).join("") +
        '<p><a class="btn btn-ghost btn-block" href="#/ofertas">Ver todas las ofertas</a></p>';
    }
    if (S.instalar) h += '<p><button class="btn btn-ghost btn-block" data-act="instalar">📲 Instalar Compra a Tiempo en mi celular</button></p>';
    return h + privacidadHTML();
  }

  /* ---------------------------------------------------------------- vista: fechas */
  function formFecha(f) {
    f = f || {};
    return '<form data-form="' + (f.id ? "editar-fecha" : "crear-fecha") + '" data-id="' + esc(f.id || "") + '" novalidate>' +
      campo("f-titulo", '¿Qué fecha es? <span class="req">*</span>', 'name="titulo" required maxlength="80" placeholder="Ej. Cumpleaños de mamá"', f.titulo) +
      selectCampo("f-tipo", "Tipo de fecha", TIPOS_FECHA, TIPO_FECHA_TXT, f.tipo || "cumpleanos") +
      campo("f-fecha", 'Fecha <span class="req">*</span>', 'name="fecha" required type="date"', soloFecha(f.fecha)) +
      '<div class="field"><label class="checkline"><input type="checkbox" name="se_repite_anual"' + (f.se_repite_anual ? " checked" : "") + "> Se repite cada año (cumpleaños, Navidad…)</label></div>" +
      campo("f-presupuesto", "Presupuesto pensado ($)", 'name="presupuesto" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 1500"', f.presupuesto) +
      '<div class="field"><label for="f-notas">Notas (opcional)</label><textarea id="f-notas" name="notas" maxlength="200" placeholder="Ej. Le gusta el perfume, talla M…">' + esc(f.notas || "") + "</textarea></div>" +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">" +
      (f.id ? "Guardar cambios" : "Guardar mi fecha") + "</button></form>" +
      (f.id ? '<p><a class="btn btn-ghost btn-block" href="#/fechas">Cancelar edición</a></p>' : "");
  }
  function viewFechas() {
    var h = "<h1>⏰ Mis fechas importantes</h1>" + bannerDB();
    if (!S.user) {
      return h + '<p class="sub">Entra con tu cuenta para guardar tus fechas y recibir el aviso antes de cada una.</p>' +
        '<p><a class="btn btn-primary btn-block" href="#/registro/cliente">Crear mi cuenta</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/login">Ya tengo cuenta · Entrar</a></p>';
    }
    if (esAdmin()) return h + '<p class="sub">Como fundador ves la app desde <a href="#/admin">Gestión</a>.</p>';
    var editando = null;
    if (S.param) S.fechas.forEach(function (f) { if (String(f.id) === String(S.param)) editando = f; });
    h += '<p class="sub">Te avisamos como <b>alerta en tu pantalla</b> con <b>30, 15, 7, 1 y 0 días</b> de anticipación y te decimos cuánto guardar cada semana.</p>' + avisosHTML();
    h += "<h2>" + (editando ? "✏️ Editar fecha" : "➕ Agregar una fecha") + "</h2>" + formFecha(editando);
    h += "<h2>📅 Tus fechas (" + S.fechas.length + ")</h2>";
    if (S.cargando && !S.fechas.length) h += '<p class="small">Cargando tus fechas…</p>';
    else if (!S.fechas.length) h += vacio("⏰", "Aún no guardas ninguna fecha", "Agrega la primera arriba: un cumpleaños, Navidad, la quincena…");
    else h += ordenarFechas(S.fechas).map(cardFecha).join("");
    h += calendarioHTML();
    h += '<p><a class="btn btn-ghost btn-block" href="#/regalos">🎁 Personas e ideas de regalo</a></p>';
    return h;
  }

  /* ---------------------------------------------------------------- vista: listas */
  function formLista() {
    return '<form data-form="crear-lista" novalidate>' +
      campo("li-titulo", 'Nombre de la lista <span class="req">*</span>', 'name="titulo" required maxlength="80" placeholder="Ej. Despensa de la quincena"', "") +
      selectCampo("li-tipo", "Tipo de lista", TIPOS_LISTA, TIPO_LISTA_TXT, "despensa") +
      campo("li-fecha-objetivo", "¿Para qué día la necesitas?", 'name="fecha_objetivo" type="date"', "") +
      campo("li-presupuesto", "Presupuesto pensado ($)", 'name="presupuesto" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 2000"', "") +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">Crear mi lista</button></form>";
  }
  function viewListas() {
    var h = "<h1>🧺 Mis listas de compras</h1>" + bannerDB();
    if (!S.user) {
      return h + '<p class="sub">Entra con tu cuenta para hacer tus listas de despensa, hogar y fechas especiales.</p>' +
        '<p><a class="btn btn-primary btn-block" href="#/registro/cliente">Crear mi cuenta</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/login">Ya tengo cuenta · Entrar</a></p>';
    }
    if (esAdmin()) return h + '<p class="sub">Como fundador ves la app desde <a href="#/admin">Gestión</a>.</p>';
    h += '<p class="sub">Apunta poco a poco, marca la palomita cuando compres y mira cuánto te falta. Sin prisas.</p>';
    h += "<h2>➕ Nueva lista</h2>" + formLista();
    h += "<h2>🧺 Tus listas (" + S.listas.length + ")</h2>";
    if (S.cargando && !S.listas.length) h += '<p class="small">Cargando tus listas…</p>';
    else if (!S.listas.length) h += vacio("🧺", "Aún no tienes listas", "Crea la primera arriba: la despensa, los regalos de Navidad, lo del hogar…");
    else h += S.listas.map(cardLista).join("");
    return h;
  }
  function viewLista() {
    var l = null;
    S.listas.forEach(function (x) { if (String(x.id) === String(S.param)) l = x; });
    if (!S.user) return "<h1>🧺 Lista</h1><p class=\"sub\">Entra con tu cuenta para ver tus listas.</p><p><a class=\"btn btn-primary btn-block\" href=\"#/login\">Entrar</a></p>";
    if (!l) return S.cargando ? '<p class="small">Cargando…</p>' :
      "<h1>No encontramos esa lista</h1><p class=\"sub\">Quizá ya se borró.</p><p><a class=\"btn btn-primary\" href=\"#/listas\">Ver mis listas</a></p>";
    var items = itemsDe(l.id);
    var t = totalesLista(items);
    var dias = l.fecha_objetivo ? diasFaltantes(l.fecha_objetivo, false) : null;
    var h = "<h1>" + esc(TIPO_LISTA_TXT[l.tipo] || "🧺") + " · " + esc(l.titulo) + "</h1>" + bannerDB() +
      (l.fecha_objetivo ? '<p class="sub">📅 Para el ' + esc(fechaBonita(l.fecha_objetivo)) + " · " + esc(diasTxt(dias)) + " " + semaforoHTML(dias) + "</p>" : "") +
      '<div class="resumen"><div><b>' + t.progreso + "%</b><span>comprado</span></div><div><b>" + pesos(t.estimado) +
      "</b><span>total estimado</span></div><div><b>" + pesos(t.falta) + "</b><span>te falta</span></div></div>" +
      '<div class="barra"><div style="width:' + t.progreso + '%"></div></div>' +
      (Number(l.presupuesto || 0) > 0 ? '<p class="meta">💰 Presupuesto: <b>' + pesos(l.presupuesto) + "</b></p>" + planHTML(l.presupuesto, dias) : "");
    h += "<h2>➕ Agregar algo</h2>" +
      '<form data-form="crear-item" data-lista="' + esc(l.id) + '" novalidate>' +
      campo("it-nombre", '¿Qué necesitas? <span class="req">*</span>', 'name="nombre" required maxlength="80" placeholder="Ej. Arroz, regalo para mamá…"', "") +
      campo("it-cantidad", "Cantidad", 'name="cantidad" type="number" inputmode="decimal" min="0.5" step="0.5" value="1"', "1") +
      campo("it-precio", "Precio estimado ($)", 'name="precio_estimado" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 120"', "") +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">Agregar a la lista</button></form>";
    h += "<h2>🛒 En tu lista (" + items.length + ")</h2>";
    if (!items.length) h += vacio("🛒", "La lista está vacía", "Agrega la primera cosa arriba.");
    else {
      h += '<div class="card">' + items.map(function (it) {
        var sub = Number(it.cantidad || 0) * Number(it.precio_estimado || 0);
        return '<div class="item' + (it.comprado ? " comprado" : "") + '">' +
          '<button class="palomita" data-act="toggle-item" data-id="' + esc(it.id) + '" aria-label="Marcar comprado">' + (it.comprado ? "✓" : "") + "</button>" +
          '<div class="crece"><span class="nombre"><b>' + esc(it.nombre) + "</b></span>" +
          (it.se_esta_acabando && !it.comprado ? ' <span class="pill acabando">⚠️ Se está acabando</span>' : "") +
          '<p class="meta" style="margin:0">' + esc(it.cantidad) + " × " + pesos(it.precio_estimado) + " = <b>" + pesos(sub) + "</b>" +
          (Number(it.ultimo_precio || 0) > 0 ? " · última vez " + pesos(it.ultimo_precio) : "") + "</p>" +
          '<div class="row acciones"><button class="btn btn-sm" data-act="toggle-acabando" data-id="' + esc(it.id) + '">' +
          (it.se_esta_acabando ? "Ya hay suficiente" : "⚠️ Se está acabando") + "</button></div></div>" +
          '<button class="btn btn-sm btn-danger" data-act="borrar-item" data-id="' + esc(it.id) + '">Borrar</button></div>';
      }).join("") + "</div>" +
        '<p class="small">Toca el círculo para marcar lo ya comprado: guardamos el precio como «última vez». Marca «se está acabando» para no quedarte sin lo básico.</p>';
    }
    h += '<p style="margin-top:16px"><button class="btn btn-primary btn-block" data-act="repetir-lista" data-id="' + esc(l.id) + '">🔁 Repetir esta lista</button></p>' +
      '<p class="small">Crea una copia nueva sin palomitas, con el precio de la última vez. Ideal para la despensa de cada quincena.</p>' +
      '<p><button class="btn btn-danger btn-block" data-act="borrar-lista" data-id="' + esc(l.id) + '">Borrar esta lista</button></p>' +
      '<p><a class="btn btn-ghost btn-block" href="#/listas">← Volver a mis listas</a></p>';
    return h;
  }

  /* ---------------------------------------------------------------- vista: ofertas */
  function viewOfertas() {
    var h = "<h1>🔥 Ofertas de preventa</h1>" + bannerDB() +
      '<p class="sub">Negocios locales de ' + esc(CIUDAD) + " con precio anticipado. Apartas hoy y recoges sin prisas. Sin pago en la app: se arregla con el negocio.</p>";
    if (esCliente()) h += '<p><a class="btn btn-ghost btn-block" href="#/mis-apartados">📌 Mis apartados</a></p>';
    h += '<div class="field"><label for="f-buscar">Buscar oferta, negocio o colonia</label>' +
      '<input id="f-buscar" type="search" placeholder="Ej. juguetes, Centro, papelería…" value="' + esc(S.filtro) + '" data-filtro autocomplete="off"></div>';
    var filtro = norm(S.filtro);
    var lista = S.ofertas.filter(function (o) {
      if (!ofertaVigente(o)) return false;
      if (!filtro) return true;
      var n = negocioPorId(o.negocio_id);
      return norm(o.titulo).indexOf(filtro) !== -1 || norm(o.descripcion).indexOf(filtro) !== -1 ||
        (n && (norm(n.nombre).indexOf(filtro) !== -1 || norm(n.colonia).indexOf(filtro) !== -1 || norm(n.giro).indexOf(filtro) !== -1));
    });
    if (S.cargando && !S.ofertas.length) h += '<p class="small">Cargando ofertas…</p>';
    else if (!lista.length) {
      h += vacio("🛍️", S.filtro ? "No encontramos ofertas con eso" : "Todavía no hay ofertas publicadas",
        S.filtro ? "Prueba con otra palabra o quita el filtro." : "Estamos invitando primero a los negocios. Si tienes uno, regístralo y publica tu preventa.",
        '<p><a class="btn btn-primary" href="#/registro/negocio">🏪 Tengo un negocio · Registrarme</a></p>');
    } else h += lista.map(function (o) { return cardOferta(o, true); }).join("");
    return h + privacidadHTML();
  }
  function cardApartadoCliente(a) {
    var o = ofertaPorId(a.oferta_id);
    var n = negocioPorId(a.negocio_id);
    var wa = n ? waLink(n.telefono, "Hola, aparté \"" + (o ? o.titulo : "un producto") + "\" en Compra a Tiempo. Soy " + (a.nombre_cliente || "") + ".") : "";
    return '<div class="card"><div class="row space"><b>' + esc(o ? o.titulo : "Apartado") + "</b>" + pillApartado(a.estado) + "</div>" +
      '<p class="meta">🏪 ' + esc(n ? n.nombre : "Negocio") + (n ? " · 📍 " + esc(n.colonia) : "") + "</p>" +
      '<p class="meta">Cantidad: <b>' + esc(a.cantidad) + "</b> · Total: <b>" + pesos(a.total) + "</b> · apartado el " + esc(fechaCorta(a.creado_en)) + "</p>" +
      (Number(a.abono_total || 0) > 0 || a.fecha_recoger
        ? '<p class="meta">💵 Abonos: <b>' + pesos(a.abono_total) + "</b> · te falta <b>" + pesos(saldoApartado(a)) + "</b>" +
          (saldoApartado(a) === 0 ? " ✅ pagado completo" : "") +
          (a.fecha_recoger ? " · 📅 recoges el " + esc(fechaBonita(a.fecha_recoger)) : "") + "</p>"
        : "") +
      '<p class="meta">Confirma tu apartado con el negocio por WhatsApp o llamada. El anticipo y el pago se arreglan directo con ellos.</p>' +
      '<div class="row acciones">' +
      (wa ? '<a class="btn btn-sm" href="' + esc(wa) + '" target="_blank" rel="noopener">💬 WhatsApp al negocio</a>' : "") +
      (n ? '<a class="btn btn-sm" href="' + esc(telLink(n.telefono)) + '">📞 Llamar</a>' : "") +
      (a.estado === "apartado" ? '<button class="btn btn-sm btn-danger" data-act="cancelar-apartado" data-id="' + esc(a.id) + '">Cancelar apartado</button>' : "") +
      "</div></div>";
  }
  function viewMisApartados() {
    var h = "<h1>📌 Mis apartados</h1>" + bannerDB();
    if (!S.user || !esCliente()) {
      return h + '<p class="sub">Entra con tu cuenta de cliente para ver tus apartados.</p>' +
        '<p><a class="btn btn-primary btn-block" href="#/login">Entrar</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/registro/cliente">Crear mi cuenta</a></p>';
    }
    if (S.cargando && !S.misApartados.length) return h + '<p class="small">Cargando tus apartados…</p>';
    if (!S.misApartados.length) {
      return h + vacio("📌", "Aún no apartas nada", "Mira las ofertas de preventa y aparta con tiempo, sin prisas.",
        '<p><a class="btn btn-primary" href="#/ofertas">Ver ofertas</a></p>');
    }
    return h + S.misApartados.map(cardApartadoCliente).join("");
  }

  /* ---------------------------------------------------------------- vistas: cuentas */
  function viewRegistro() {
    var tipo = S.param;
    if (S.user) {
      return "<h1>📝 Registro</h1>" + '<div class="card"><h3>Ya entraste como ' + esc(S.perfil ? S.perfil.nombre : S.user.email) + "</h3>" +
        '<p><a class="btn btn-primary" href="#/inicio">Ir al inicio</a> <button class="btn" data-act="salir">Cerrar sesión</button></p></div>';
    }
    if (tipo === "cliente") return viewRegistroCliente();
    if (tipo === "negocio") return viewRegistroNegocio();
    return "<h1>📝 Crear cuenta</h1>" + bannerDB() + '<p class="sub">¿Quieres comprar a tiempo o vender en preventa?</p>' +
      '<a class="card eleccion" href="#/registro/cliente"><div class="big">🛍️</div><h3>Quiero comprar a tiempo</h3>' +
      '<p class="meta">Mis fechas, mis listas y mis apartados, sin prisas ni estrés.</p><span class="btn btn-primary btn-block">Crear cuenta de cliente</span></a>' +
      '<a class="card eleccion" href="#/registro/negocio"><div class="big">🏪</div><h3>Tengo un negocio</h3>' +
      '<p class="meta">Quiero publicar ofertas de preventa y recibir apartados antes de la fecha fuerte.</p><span class="btn btn-ghost btn-block">Crear cuenta de negocio</span></a>' +
      '<p class="hint">¿Ya tienes cuenta? <a href="#/login">Entra aquí</a>.</p>';
  }
  function viewRegistroCliente() {
    return "<h1>🛍️ Crear mi cuenta</h1>" + bannerDB() +
      '<p class="sub">Una sola vez. Tu nombre, teléfono y colonia quedan guardados para apartar más rápido.</p>' +
      '<form data-form="registro-cliente" novalidate>' +
      campo("rc-nombre", 'Tu nombre <span class="req">*</span>', 'name="nombre" required maxlength="80" autocomplete="name" placeholder="Ej. María López"') +
      campo("rc-correo", 'Tu correo <span class="req">*</span>', 'name="correo" required type="email" maxlength="120" autocomplete="email" placeholder="maria@correo.com"') +
      campo("rc-clave", 'Contraseña <span class="req">*</span>', 'name="clave" required type="password" minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"') +
      campo("rc-tel", 'Tu teléfono (10 dígitos) <span class="req">*</span>', 'name="telefono" required inputmode="tel" maxlength="20" autocomplete="tel" placeholder="6671234567"') +
      campo("rc-colonia", 'Tu colonia <span class="req">*</span>', 'name="colonia" required maxlength="80" placeholder="Ej. Centro"') +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">Crear mi cuenta</button></form>" +
      '<p class="hint">¿Ya tienes cuenta? <a href="#/login">Entra aquí</a>.</p>' + privacidadHTML();
  }
  function viewRegistroNegocio() {
    return "<h1>🏪 Cuenta para negocios</h1>" + bannerDB() +
      '<p class="sub">Primero tu cuenta. Después registras tu negocio y lo revisamos para publicarlo.</p>' +
      '<form data-form="registro-negocio" novalidate>' +
      campo("rn-nombre", 'Tu nombre <span class="req">*</span>', 'name="nombre" required maxlength="80" autocomplete="name"') +
      campo("rn-tel", 'Tu teléfono (10 dígitos) <span class="req">*</span>', 'name="telefono" required inputmode="tel" maxlength="20" autocomplete="tel"') +
      campo("rn-colonia", 'Colonia de tu negocio <span class="req">*</span>', 'name="colonia" required maxlength="80"') +
      campo("rn-correo", 'Tu correo <span class="req">*</span>', 'name="correo" required type="email" maxlength="120" autocomplete="email"') +
      campo("rn-clave", 'Contraseña <span class="req">*</span>', 'name="clave" required type="password" minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"') +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">Crear mi cuenta</button></form>" +
      '<p class="hint">¿Ya tienes cuenta? <a href="#/login">Entra aquí</a>.</p>';
  }
  function viewLogin() {
    if (S.user) return "<h1>👤 Entrar</h1><p class=\"sub\">Ya entraste como " + esc(S.perfil ? S.perfil.nombre : S.user.email) + '.</p><p><a class="btn btn-primary" href="#/inicio">Ir al inicio</a></p>';
    return "<h1>👤 Entrar</h1>" + bannerDB() +
      '<form data-form="login" novalidate>' +
      campo("c-correo", "Correo", 'name="correo" required type="email" autocomplete="email"') +
      campo("c-clave", "Contraseña", 'name="clave" required type="password" autocomplete="current-password"') +
      '<button class="btn btn-primary btn-block" type="submit">Entrar</button></form>' +
      '<p style="margin-top:12px"><a href="#/olvide">¿Olvidaste tu contraseña?</a></p>' +
      '<p><a class="btn btn-ghost btn-block" href="#/registro">¿No tienes cuenta? Crear cuenta</a></p>';
  }
  function viewOlvide() {
    return "<h1>🔑 Recuperar contraseña</h1>" +
      '<p class="sub">Escribe tu correo y te mandamos un enlace para crear una nueva. Si no llega en unos minutos, revisa spam.</p>' +
      '<form data-form="olvide" novalidate>' + campo("ol-correo", "Correo", 'name="correo" required type="email" autocomplete="email"') +
      '<button class="btn btn-primary btn-block" type="submit">Enviar enlace</button></form>' +
      '<p style="margin-top:12px"><a href="#/login">Volver a entrar</a></p>';
  }
  function viewNuevaClave() {
    return "<h1>🔑 Nueva contraseña</h1>" +
      '<form data-form="nueva-clave" novalidate>' + campo("nc-clave", "Nueva contraseña", 'name="clave" required type="password" minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"') +
      '<button class="btn btn-primary btn-block" type="submit">Guardar contraseña</button></form>';
  }
  /* Guía de funciones por rol: qué ve y qué puede hacer cada persona. */
  function viewGuia() {
    return "<h1>📖 Guía de funciones por rol</h1>" +
      '<p class="sub">Qué ve y qué puede hacer cada persona en Compra a Tiempo.</p>' +
      '<div class="card"><h3>🛍️ Cliente</h3><p class="meta">El que compra. Pestañas: Inicio · Fechas · Listas · Ofertas · Cuenta.</p><ul>' +
      "<li><b>Fechas importantes:</b> cumpleaños, Navidad, Día de las Madres, regreso a clases, quincena. Semáforo de aviso con 30, 15, 7 y 1 día de anticipación.</li>" +
      "<li><b>Plan poco a poco:</b> con tu presupuesto, la app te dice cuánto guardar por semana y por quincena para llegar sin deuda.</li>" +
      "<li><b>Listas:</b> despensa, hogar o para una fecha, con cantidad, precio estimado, palomita de comprado, total y progreso.</li>" +
      "<li><b>Ofertas y apartados:</b> ve ofertas de preventa de negocios locales, aparta y confirma con el negocio por WhatsApp. Sin pago en la app.</li>" +
      "<li><b>Avisos tipo alerta:</b> como mensaje en la pantalla del teléfono a los 30, 15, 7, 1 y 0 días, con la app instalada y el permiso activado.</li>" +
      "<li><b>Personas e ideas de regalo:</b> gustos, tallas, ideas con estado idea, comprado, envuelto y entregado, e historial de lo ya regalado.</li>" +
      "<li><b>Calendario de México:</b> Navidad, Reyes, Madres, Padre, regreso a clases y Buen Fin, listos para agregar.</li>" +
      "<li><b>Cuenta:</b> su nombre, teléfono y colonia. Su rol se muestra como <b>Cliente</b>.</li></ul></div>" +
      '<div class="card"><h3>🏪 Dueño de negocio</h3><p class="meta">El que vende en preventa. Pestañas: Inicio · Fechas · Listas · Mi negocio · Cuenta.</p><ul>' +
      "<li><b>Mi negocio:</b> registra su negocio (queda por aprobar) y lo edita o pausa cuando quiera.</li>" +
      "<li><b>Ofertas de preventa:</b> precio anticipado, precio normal, fecha límite y apartado con anticipo.</li>" +
      "<li><b>Apartados recibidos:</b> ve quién apartó, con teléfono para llamar o escribir por WhatsApp, registra abonos y fecha de recoger, y marca recogido o cancelado.</li>" +
      "<li><b>También es persona:</b> puede usar sus fechas y listas como cualquier cliente.</li>" +
      "<li><b>Cuenta:</b> sus datos. Su rol se muestra como <b>Dueño</b>.</li></ul></div>" +
      '<div class="card"><h3>🛠️ Administrador — Dueño de la app</h3><p class="meta">El fundador. Ve y gestiona todo, pero no es un negocio. Pestañas: Inicio · Gestión · Cuenta.</p><ul>' +
      "<li><b>Tablero:</b> negocios por aprobar y activos, ofertas, apartados y clientes.</li>" +
      "<li><b>Por aprobar:</b> los negocios que se registraron y esperan aprobación. Los aprueba, rechaza o suspende.</li>" +
      "<li><b>Apartados recientes:</b> todos los apartados de todos los negocios.</li>" +
      "<li><b>Cuenta:</b> sus datos. Su rol se muestra como <b>Dueño</b>.</li></ul></div>" +
      '<p class="small">Nota: el pago y el anticipo se arreglan directo con el negocio. Compra a Tiempo no cobra nada dentro de la app.</p>' +
      '<p><a class="btn btn-ghost btn-block" href="#/inicio">← Volver al inicio</a></p>';
  }
  function viewCuenta() {
    var h = "<h1>👤 Cuenta</h1>" + bannerDB();
    if (!S.user) {
      return h + '<p class="sub">Entra o crea tu cuenta.</p><p><a class="btn btn-primary btn-block" href="#/login">Entrar</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/registro">Crear cuenta</a></p>' +
        '<p><a class="btn btn-ghost btn-block" href="#/guia">📖 Guía de funciones por rol</a></p>' +
        (S.instalar ? '<p><button class="btn btn-ghost btn-block" data-act="instalar">📲 Instalar Compra a Tiempo</button></p>' : "") + privacidadHTML() + pie();
    }
    var p = S.perfil || {};
    h += '<div class="card"><h3>' + esc(p.nombre || S.user.email) + '</h3><p class="meta">✉️ ' + esc(S.user.email || "") +
      '</p><p class="meta">Rol: <b>' + esc(rolTexto(p.rol)) + "</b></p>" +
      '<p><button class="btn" data-act="salir">Cerrar sesión</button></p></div>' +
      '<p><a class="btn btn-ghost btn-block" href="#/guia">📖 Guía de funciones por rol</a></p>';
    if (p.rol === "cliente" || p.rol === "negocio") {
      h += "<h2>Mis datos</h2>" + '<p class="sub">Se usan para apartar más rápido y para que el negocio te confirme.</p>' +
        '<form data-form="editar-perfil" novalidate>' +
        campo("e-nombre", 'Nombre <span class="req">*</span>', 'name="nombre" required maxlength="80"', p.nombre) +
        campo("e-tel", 'Teléfono <span class="req">*</span>', 'name="telefono" required inputmode="tel" maxlength="20"', p.telefono) +
        campo("e-colonia", 'Colonia <span class="req">*</span>', 'name="colonia" required maxlength="80"', p.colonia) +
        '<button class="btn btn-primary btn-block" type="submit">Guardar mis datos</button></form>';
    }
    h += avisosHTML();
    if (S.instalar) h += '<p style="margin-top:12px"><button class="btn btn-ghost btn-block" data-act="instalar">📲 Instalar Compra a Tiempo</button></p>';
    return h + privacidadHTML() + pie();
  }
  function pie() {
    return '<p class="small" style="margin-top:14px">' + esc(APP_NAME) + " v" + esc(CFG.VERSION || "1.0.0") + " · " + esc(CIUDAD) +
      ' · Sin pago dentro de la app. · <a href="#/privacidad">Aviso de privacidad</a></p>';
  }
  /* Aviso de privacidad completo. */
  function viewPrivacidad() {
    return "<h1>🔒 Aviso de privacidad</h1>" +
      '<p class="sub">Compra a Tiempo · ' + esc(CIUDAD) + " · Última actualización: diciembre de 2026.</p>" +
      '<div class="card"><h3>Qué datos pedimos y para qué</h3>' +
      "<p><b>Clientes:</b> nombre, teléfono y colonia. <b>Tu colonia es privada: nadie la ve, solo el negocio donde apartas</b>, para que sepa de qué colonia viene su cliente y te confirme por teléfono o WhatsApp. Ningún otro cliente la ve, nunca aparece en listas ni ofertas, y en la gestión de la app solo se ven conteos por colonia, sin nombres ni teléfonos.</p>" +
      "<p><b>Tus fechas, tus listas, tus personas e ideas de regalo</b> son solo tuyas: ningún negocio ni otro cliente las ve.</p>" +
      "<p><b>Avisos tipo alerta:</b> si los activas, guardamos solo el código de aviso de tu teléfono para mandarte la alerta de tus fechas. No guardamos tu ubicación.</p>" +
      "<p><b>Dueños de negocios:</b> nombre del negocio, giro, teléfono, colonia y dirección. Solo se usan para publicar tu negocio y tus ofertas.</p>" +
      "<p><b>Cuenta:</b> tu correo y tu contraseña. La contraseña nunca se muestra ni se comparte.</p></div>" +
      '<div class="card"><h3>Quién ve tus datos</h3>' +
      "<p>Tu colonia y tu teléfono <b>solo los ve el negocio donde apartas algo</b>, y nadie más. La colonia que sí es pública es la del <b>negocio</b>, para que los clientes lo encuentren; esa no es dato privado de una persona. No hay acceso anónimo a fechas, listas ni apartados.</p></div>" +
      '<div class="card"><h3>Qué NO hacemos</h3>' +
      "<p>No vendemos ni compartimos tus datos con terceros. No usamos publicidad ni rastreo. No usamos GPS ni tu ubicación en tiempo real.</p></div>" +
      '<div class="card"><h3>Pagos y apartados</h3>' +
      "<p>El anticipo y el pago se arreglan <b>directo con el negocio</b>, por WhatsApp, llamada o en persona. La app no guarda tarjetas ni cobra nada dentro de la aplicación.</p></div>" +
      '<div class="card"><h3>Tus derechos</h3>' +
      "<p>Puedes cambiar tus datos en <b>Cuenta</b>, borrar tus fechas y listas cuando quieras, y pedir que tu cuenta se borre escribiendo al administrador.</p></div>" +
      '<p><a class="btn btn-ghost btn-block" href="#/inicio">← Volver al inicio</a></p>';
  }

  /* ---------------------------------------------------------------- vista: negocio */
  function formNegocio(n) {
    n = n || {};
    return '<form data-form="' + (n.id ? "editar-negocio" : "crear-negocio") + '" novalidate>' +
      campo("n-nombre", 'Nombre del negocio <span class="req">*</span>', 'name="nombre" required maxlength="80" placeholder="Ej. Papelería El Sol"', n.nombre) +
      campo("n-giro", 'Giro <span class="req">*</span>', 'name="giro" required maxlength="60" placeholder="Ej. Papelería, juguetes, ropa…"', n.giro) +
      campo("n-tel", 'Teléfono / WhatsApp del negocio <span class="req">*</span>', 'name="telefono" required inputmode="tel" maxlength="20"', n.telefono) +
      campo("n-colonia", 'Colonia <span class="req">*</span>', 'name="colonia" required maxlength="80"', n.colonia) +
      campo("n-dir", 'Dirección <span class="req">*</span>', 'name="direccion" required maxlength="160"', n.direccion) +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">" +
      (n.id ? "Guardar cambios" : "Enviar mi negocio a revisión") + "</button></form>";
  }
  function formOferta(o) {
    o = o || {};
    return '<form data-form="' + (o.id ? "editar-oferta" : "crear-oferta") + '" data-id="' + esc(o.id || "") + '" novalidate>' +
      campo("of-titulo", '¿Qué ofreces en preventa? <span class="req">*</span>', 'name="titulo" required maxlength="90" placeholder="Ej. Mochilas escolares en preventa"', o.titulo) +
      '<div class="field"><label for="of-descripcion">Descripción</label><textarea id="of-descripcion" name="descripcion" maxlength="300" placeholder="Ej. Aparta hoy y recoge antes del regreso a clases.">' + esc(o.descripcion || "") + "</textarea></div>" +
      campo("of-precio", 'Precio de preventa ($) <span class="req">*</span>', 'name="precio" required type="number" inputmode="decimal" min="1" step="1"', o.precio) +
      campo("of-precio-antes", "Precio normal ($)", 'name="precio_antes" type="number" inputmode="decimal" min="0" step="1"', o.precio_antes) +
      campo("of-fecha-limite", "Fecha límite de la preventa", 'name="fecha_limite" type="date"', soloFecha(o.fecha_limite)) +
      '<div class="field"><label class="checkline"><input type="checkbox" name="apartado_disponible"' + (o.id ? (o.apartado_disponible ? " checked" : "") : " checked") + "> Se puede apartar</label></div>" +
      campo("of-anticipo", "Anticipo para apartar ($)", 'name="anticipo" type="number" inputmode="decimal" min="0" step="1" placeholder="0 si no pides anticipo"', o.anticipo) +
      '<button class="btn btn-primary btn-block" type="submit"' + (CONFIG_OK ? "" : " disabled") + ">" +
      (o.id ? "Guardar cambios" : "Publicar mi oferta") + "</button></form>" +
      (o.id ? '<p><a class="btn btn-ghost btn-block" href="#/mi-negocio">Cancelar edición</a></p>' : "");
  }
  function cardApartadoNegocio(a) {
    var o = ofertaPorId(a.oferta_id);
    var wa = waLink(a.telefono_cliente, "Hola " + (a.nombre_cliente || "") + ", te escribo de tu apartado \"" + (o ? o.titulo : "") + "\" en Compra a Tiempo.");
    return '<div class="card"><div class="row space"><b>' + esc(a.nombre_cliente) + "</b>" + pillApartado(a.estado) + "</div>" +
      '<p class="meta">📌 ' + esc(o ? o.titulo : "Oferta") + " · cantidad <b>" + esc(a.cantidad) + "</b> · total <b>" + pesos(a.total) + "</b></p>" +
      (a.colonia_cliente ? '<p class="meta">📍 Viene de la colonia <b>' + esc(a.colonia_cliente) + "</b> (solo tú ves esto)</p>" : "") +
      '<p class="meta">Apartado el ' + esc(fechaCorta(a.creado_en)) + "</p>" +
      '<p class="meta">💵 Abonos: <b>' + pesos(a.abono_total) + "</b> · falta <b>" + pesos(saldoApartado(a)) + "</b>" +
      (saldoApartado(a) === 0 && Number(a.total || 0) > 0 ? " ✅ pagado completo" : "") +
      (a.fecha_recoger ? " · 📅 recoge el " + esc(fechaBonita(a.fecha_recoger)) : "") + "</p>" +
      (a.estado === "apartado"
        ? '<form data-form="registrar-abono" data-id="' + esc(a.id) + '" novalidate>' +
          campo("ab-monto-" + a.id, "Registrar abono ($)", 'name="abono" type="number" inputmode="decimal" min="0" step="1" placeholder="Ej. 100"', "") +
          campo("ab-fecha-" + a.id, "Fecha de recoger", 'name="fecha_recoger" type="date"', soloFecha(a.fecha_recoger)) +
          '<button class="btn btn-sm btn-primary" type="submit">💵 Guardar abono</button></form>'
        : "") +
      '<div class="row acciones">' +
      (telLink(a.telefono_cliente) ? '<a class="btn btn-sm" href="' + esc(telLink(a.telefono_cliente)) + '">📞 ' + esc(telBonito(a.telefono_cliente)) + "</a>" : "") +
      (wa ? '<a class="btn btn-sm" href="' + esc(wa) + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : "") +
      (a.estado === "apartado" ? '<button class="btn btn-sm btn-verde" data-act="apartado-recogido" data-id="' + esc(a.id) + '">✅ Ya recogió</button>' +
        '<button class="btn btn-sm btn-danger" data-act="apartado-cancelado" data-id="' + esc(a.id) + '">Cancelar</button>' : "") +
      "</div></div>";
  }
  function viewMiNegocio() {
    var h = "<h1>🏪 Mi negocio</h1>" + bannerDB();
    if (!S.user || !esNegocio()) {
      return h + '<p class="sub">Esta pantalla es para dueños de negocios.</p>' +
        '<p><a class="btn btn-primary btn-block" href="#/registro/negocio">Crear cuenta de negocio</a></p>';
    }
    var n = S.miNegocio;
    if (!n) {
      return h + '<p class="sub">Registra tu negocio. Lo revisamos y, al aprobarlo, tus ofertas aparecen para los clientes.</p>' + formNegocio(null);
    }
    var estado = !n.aprobado ? '<div class="warn">⏳ <b>En revisión.</b> Todavía no aparece para los clientes. Te avisamos por teléfono cuando lo aprobemos. Mientras, puedes preparar tus ofertas.</div>' :
      n.pausado ? '<div class="warn">⏸️ <b>Pausado.</b> Tus ofertas no se ven hasta que lo reactives.</div>' :
        '<div class="ok">✅ <b>Activo.</b> Los clientes ya ven tus ofertas.</div>';
    h += estado;
    if (n.aprobado) {
      h += '<p><button class="btn ' + (n.pausado ? "btn-verde" : "") + ' btn-block" data-act="pausar-negocio" data-pausado="' + (n.pausado ? "false" : "true") + '">' +
        (n.pausado ? "▶️ Reactivar mi negocio" : "⏸️ Pausar mi negocio") + "</button></p>";
    }
    var vivos = S.apartadosRecibidos.filter(function (a) { return a.estado === "apartado"; });
    var totalApartado = vivos.reduce(function (s, a) { return s + Number(a.total || 0); }, 0);
    h += '<div class="resumen"><div><b>' + S.misOfertas.length + "</b><span>ofertas</span></div><div><b>" + vivos.length +
      "</b><span>apartados por recoger</span></div><div><b>" + pesos(totalApartado) + "</b><span>en apartados</span></div></div>";
    var editando = null;
    if (S.param) S.misOfertas.forEach(function (o) { if (String(o.id) === String(S.param)) editando = o; });
    h += "<h2>" + (editando ? "✏️ Editar oferta" : "🔥 Nueva oferta de preventa") + "</h2>" + formOferta(editando);
    h += "<h2>🔥 Mis ofertas (" + S.misOfertas.length + ")</h2>";
    if (!S.misOfertas.length) h += vacio("🔥", "Aún no publicas ofertas", "Publica tu primera preventa arriba: precio anticipado, fecha límite y apartado.");
    else {
      h += S.misOfertas.map(function (o) {
        return '<div class="card"><div class="row space"><h3>' + esc(o.titulo) + "</h3>" +
          '<span class="pill ' + (o.activa && ofertaVigente(o) ? "recogido" : "cancelado") + '">' +
          (o.activa && ofertaVigente(o) ? "Activa" : "No visible") + "</span></div>" +
          '<p class="meta"><span class="precio">' + pesos(o.precio) + "</span>" +
          (Number(o.precio_antes || 0) > Number(o.precio || 0) ? ' <span class="precio-antes">' + pesos(o.precio_antes) + "</span>" : "") +
          (o.fecha_limite ? " · hasta el " + esc(fechaBonita(o.fecha_limite)) : "") +
          (o.apartado_disponible ? " · apartado" + (Number(o.anticipo || 0) > 0 ? " con anticipo de " + pesos(o.anticipo) : "") : " · sin apartado") + "</p>" +
          '<div class="row acciones"><a class="btn btn-sm" href="#/mi-negocio/' + esc(o.id) + '">✏️ Editar</a>' +
          '<button class="btn btn-sm" data-act="oferta-activa" data-id="' + esc(o.id) + '" data-activa="' + (o.activa ? "false" : "true") + '">' +
          (o.activa ? "⏸️ Ocultar" : "▶️ Mostrar") + "</button>" +
          '<button class="btn btn-sm btn-danger" data-act="borrar-oferta" data-id="' + esc(o.id) + '">Borrar</button></div></div>';
      }).join("");
    }
    h += "<h2>📌 Apartados recibidos (" + S.apartadosRecibidos.length + ")</h2>";
    if (!S.apartadosRecibidos.length) h += vacio("📌", "Aún no recibes apartados", "Cuando un cliente aparte una oferta, aquí verás su nombre y teléfono para confirmarle.");
    else h += S.apartadosRecibidos.map(cardApartadoNegocio).join("");
    h += "<h2>🏪 Datos de mi negocio</h2>" + formNegocio(n);
    return h;
  }

  /* ---------------------------------------------------------------- vista: admin */
  function viewAdmin() {
    var h = "<h1>🛠️ Gestión</h1>";
    if (!esAdmin()) return h + '<p class="sub">Esta pantalla es solo para el administrador.</p>';
    var pend = S.admNegocios.filter(function (n) { return !n.aprobado; });
    var ok = S.admNegocios.filter(function (n) { return n.aprobado; });
    var clientes = 0;
    S.admConteo.forEach(function (x) { if (x.rol === "cliente") clientes = Number(x.total || 0); });
    var apartadosVivos = S.admApartados.filter(function (a) { return a.estado === "apartado"; });
    h += '<div class="resumen"><div><b>' + pend.length + "</b><span>por aprobar</span></div><div><b>" + ok.length +
      "</b><span>negocios activos</span></div><div><b>" + S.admOfertas.length + "</b><span>ofertas</span></div><div><b>" +
      clientes + "</b><span>clientes</span></div></div>" +
      '<p><a class="btn btn-ghost btn-block" href="#/guia">📖 Guía de funciones por rol</a></p>';
    h += "<h2>📊 Tablero</h2>" +
      '<div class="resumen"><div><b>' + apartadosVivos.length + "</b><span>apartados por recoger</span></div><div><b>" +
      S.admApartados.length + "</b><span>apartados en total</span></div><div><b>" +
      ok.filter(function (n) { return !n.pausado; }).length + "</b><span>negocios visibles</span></div><div><b>" +
      S.admOfertas.filter(function (o) { return ofertaVigente(o); }).length + "</b><span>ofertas vigentes</span></div></div>";
    h += "<h2>⏳ Por aprobar (" + pend.length + ")</h2>";
    if (!pend.length) h += '<p class="small">No hay negocios esperando.</p>';
    pend.forEach(function (n) {
      var wa = waLink(n.telefono, "Hola, soy de Compra a Tiempo. Revisamos el registro de " + n.nombre + ".");
      h += '<div class="card"><h3>' + esc(n.nombre) + '</h3><p class="meta">🏪 ' + esc(n.giro || "") + " · 📍 " + esc(n.colonia) + " · " + esc(n.direccion || "") + "</p>" +
        '<p class="meta">📞 ' + esc(telBonito(n.telefono)) + "</p>" +
        '<div class="row acciones">' + (wa ? '<a class="btn btn-sm" href="' + esc(wa) + '" target="_blank" rel="noopener">💬 Verificar por WhatsApp</a>' : "") +
        '<button class="btn btn-sm btn-verde" data-act="aprobar-negocio" data-id="' + esc(n.id) + '" data-valor="true">✅ Aprobar</button>' +
        '<button class="btn btn-sm btn-danger" data-act="rechazar-negocio" data-id="' + esc(n.id) + '">Rechazar</button></div></div>';
    });
    h += "<h2>✅ Negocios activos (" + ok.length + ")</h2>";
    if (!ok.length) h += '<p class="small">Aún no hay negocios aprobados.</p>';
    ok.forEach(function (n) {
      h += '<div class="card"><div class="row space"><b>' + esc(n.nombre) + "</b>" +
        (n.pausado ? '<span class="pill apartado">Pausado</span>' : '<span class="pill recogido">Activo</span>') + "</div>" +
        '<p class="meta">🏪 ' + esc(n.giro || "") + " · 📍 " + esc(n.colonia) + " · 📞 " + esc(telBonito(n.telefono)) + "</p>" +
        '<div class="row acciones"><button class="btn btn-sm btn-danger" data-act="aprobar-negocio" data-id="' + esc(n.id) + '" data-valor="false">Suspender</button></div></div>';
    });
    h += "<h2>📍 Apartados por colonia (solo conteos)</h2>" +
      '<p class="small">Solo números: sin nombres, sin teléfonos. La colonia de cada persona es privada y solo la ve el negocio donde apartó.</p>';
    if (!S.admColonias.length) h += '<p class="small">Aún no hay apartados.</p>';
    else h += S.admColonias.map(function (x, i) {
      return '<div class="kv"><span class="k">' + (i + 1) + ". " + esc(x.colonia || "Sin colonia") + '</span><span class="v">' + esc(x.total) + " apartado(s)</span></div>";
    }).join("");
    h += "<h2>📌 Apartados recientes (" + S.admApartados.length + ")</h2>";
    if (!S.admApartados.length) h += '<p class="small">Aún no hay apartados.</p>';
    S.admApartados.slice(0, 60).forEach(function (a) {
      h += '<div class="card"><div class="row space"><b>' + esc(a.oferta_titulo || "Apartado") + "</b>" + pillApartado(a.estado) + "</div>" +
        '<p class="meta">🏪 ' + esc(a.negocio_nombre || "") + " · cantidad " + esc(a.cantidad) +
        " · " + pesos(a.total) + " · " + esc(fechaCorta(a.creado_en)) + "</p></div>";
    });
    return h;
  }

  /* ---------------------------------------------------------------- pestañas y render */
  function renderTabs() {
    var tabs = [{ id: "inicio", href: "#/inicio", ico: "🛍️", txt: "Inicio" }];
    if (esAdmin()) {
      tabs.push({ id: "admin", href: "#/admin", ico: "🛠️", txt: "Gestión" });
    } else if (esNegocio()) {
      tabs.push({ id: "fechas", href: "#/fechas", ico: "⏰", txt: "Fechas" });
      tabs.push({ id: "listas", href: "#/listas", ico: "🧺", txt: "Listas" });
      tabs.push({ id: "mi-negocio", href: "#/mi-negocio", ico: "🏪", txt: "Mi negocio" });
    } else if (esCliente()) {
      tabs.push({ id: "fechas", href: "#/fechas", ico: "⏰", txt: "Fechas" });
      tabs.push({ id: "listas", href: "#/listas", ico: "🧺", txt: "Listas" });
      tabs.push({ id: "ofertas", href: "#/ofertas", ico: "🔥", txt: "Ofertas" });
    } else if (!S.user) {
      tabs.push({ id: "ofertas", href: "#/ofertas", ico: "🔥", txt: "Ofertas" });
      tabs.push({ id: "registro", href: "#/registro", ico: "📝", txt: "Crear cuenta" });
    }
    tabs.push({ id: "cuenta", href: "#/cuenta", ico: "👤", txt: "Cuenta" });
    var nav = $("#tabs"); if (!nav) return;
    nav.innerHTML = tabs.map(function (t) {
      var activo = S.route === t.id ||
        (S.route === "lista" && t.id === "listas") ||
        (S.route === "regalos" && t.id === "fechas") ||
        (S.route === "mis-apartados" && t.id === "ofertas") ||
        ((S.route === "login" || S.route === "olvide" || S.route === "nueva-clave") && t.id === "cuenta");
      return '<a href="' + t.href + '" class="' + (activo ? "activo" : "") + '"' + (activo ? ' aria-current="page"' : "") +
        '><span class="ico" aria-hidden="true">' + t.ico + "</span>" + t.txt + "</a>";
    }).join("");
  }
  var VISTAS = {
    inicio: viewInicio, fechas: viewFechas, listas: viewListas, lista: viewLista,
    ofertas: viewOfertas, "mis-apartados": viewMisApartados, "mi-negocio": viewMiNegocio, regalos: viewRegalos,
    registro: viewRegistro, login: viewLogin, olvide: viewOlvide, "nueva-clave": viewNuevaClave,
    admin: viewAdmin, cuenta: viewCuenta, guia: viewGuia, privacidad: viewPrivacidad
  };
  function render() {
    var r = parseHash();
    S.route = r.route; S.param = r.param;
    var city = $("#city"); if (city) city.textContent = CIUDAD;
    renderTabs();
    var view = $("#view"); if (!view) return;
    var html = "";
    try { html = VISTAS[S.route](); } catch (e) { html = '<div class="warn">Algo salió mal al mostrar esta pantalla. <a href="#/inicio">Volver al inicio</a></div>'; }
    view.innerHTML = html;
  }

  /* ---------------------------------------------------------------- carga de datos por pantalla */
  var cargaId = 0;
  async function cargarPublico() {
    var a = await DB.negociosPublicos();
    var b = await DB.ofertasPublicas();
    S.negocios = a.data || [];
    S.ofertas = b.data || [];
    return a.error || b.error;
  }
  async function cargar() {
    var id = ++cargaId;
    var r = S.route;
    try {
      if (r === "inicio" || r === "ofertas") {
        S.cargando = true; render();
        var err = await cargarPublico();
        if (S.user && !esAdmin()) {
          var f = await DB.misFechas(S.user.id); S.fechas = f.data || S.fechas;
          mostrarAvisosLocales(S.fechas);
        }
        if (err && err.message !== "BASE_NO_ACTIVA") toast("No se pudieron cargar las ofertas", true);
      } else if (r === "fechas") {
        if (!S.user || esAdmin()) { render(); return; }
        S.cargando = true; if (!S.fechas.length) render();
        var f2 = await DB.misFechas(S.user.id);
        if (f2.error && f2.error.message !== "BASE_NO_ACTIVA") toast("No se pudieron cargar tus fechas", true);
        else { S.fechas = f2.data || []; mostrarAvisosLocales(S.fechas); }
      } else if (r === "regalos") {
        if (!S.user || esAdmin()) { render(); return; }
        S.cargando = true; if (!S.personas.length) render();
        var pe = await DB.misPersonas(S.user.id);
        var id2 = await DB.misIdeas(S.user.id);
        if (pe.error && pe.error.message !== "BASE_NO_ACTIVA") toast("No se pudieron cargar tus personas e ideas. ¿Ya corriste el SQL de la Etapa 2?", true);
        else { S.personas = pe.data || []; S.ideas = id2.data || []; }
      } else if (r === "listas" || r === "lista") {
        if (!S.user || esAdmin()) { render(); return; }
        S.cargando = true; if (!S.listas.length) render();
        var l = await DB.misListas(S.user.id);
        var it = await DB.itemsDeListas(S.user.id);
        if (l.error && l.error.message !== "BASE_NO_ACTIVA") toast("No se pudieron cargar tus listas", true);
        else { S.listas = l.data || []; S.items = it.data || []; }
      } else if (r === "mis-apartados") {
        if (!S.user || !esCliente()) { render(); return; }
        S.cargando = true; if (!S.misApartados.length) render();
        await cargarPublico();
        var ap = await DB.apartadosCliente(S.user.id);
        if (ap.error && ap.error.message !== "BASE_NO_ACTIVA") toast("No se pudieron cargar tus apartados", true); else S.misApartados = ap.data || [];
      } else if (r === "mi-negocio") {
        if (!S.user || !esNegocio()) { render(); return; }
        S.cargando = true; render();
        var mn = await DB.miNegocio(S.user.id); if (mn.data) S.miNegocio = mn.data;
        if (S.miNegocio) {
          var of = await DB.ofertasNegocio(S.miNegocio.id); S.misOfertas = of.data || [];
          var ar = await DB.apartadosNegocio(S.miNegocio.id); S.apartadosRecibidos = ar.data || [];
        }
      } else if (r === "admin") {
        if (!esAdmin()) { render(); return; }
        S.cargando = true; if (!S.admNegocios.length) render();
        var x = await DB.negociosTodos(), y = await DB.ofertasTodas(),
            z = await DB.apartadosTodos(), w = await DB.conteoPerfiles(),
            v = await DB.apartadosPorColonia();
        S.admNegocios = x.data || []; S.admOfertas = y.data || [];
        S.admApartados = z.data || []; S.admConteo = w.data || [];
        S.admColonias = v.data || [];
      }
    } catch (e) { toast("Algo falló al cargar. Intenta de nuevo.", true); }
    if (id === cargaId) { S.cargando = false; if (!typing()) render(); }
  }

  /* ---------------------------------------------------------------- formularios */
  function formData(form) {
    var d = {};
    $$("input, select, textarea", form).forEach(function (el) {
      if (!el.name) return;
      if (el.type === "radio") { if (el.checked) d[el.name] = el.value; return; }
      if (el.type === "checkbox") { d[el.name] = !!el.checked; return; }
      d[el.name] = el.value;
    });
    return d;
  }
  function vacioTxt(v) { return !v || !String(v).trim(); }
  function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
  function mensajeAuth(err) {
    var m = String((err && err.message) || "").toLowerCase();
    if (m.indexOf("already") !== -1 || m.indexOf("registered") !== -1) return "Ese correo ya tiene cuenta. Entra o recupera tu contraseña.";
    if (m.indexOf("invalid login") !== -1 || m.indexOf("invalid_credentials") !== -1) return "Correo o contraseña incorrectos.";
    if (m.indexOf("email not confirmed") !== -1) return "Falta confirmar tu correo. Revisa tu bandeja y el spam.";
    if (m.indexOf("rate") !== -1 || m.indexOf("too many") !== -1) return "Demasiados intentos. Espera unos minutos.";
    if (m.indexOf("password") !== -1) return "La contraseña necesita mínimo 8 caracteres.";
    if (m.indexOf("failed to fetch") !== -1 || m.indexOf("network") !== -1) return "Sin conexión. Revisa tu internet.";
    return "Algo salió mal. Intenta de nuevo.";
  }
  async function registrar(d, rol) {
    var c = sb(); if (!c) { toast("La base aún no está activada.", true); return; }
    if (vacioTxt(d.nombre) || vacioTxt(d.correo) || vacioTxt(d.clave)) { toast("Faltan datos: nombre, correo y contraseña.", true); return; }
    if (!telValido(d.telefono)) { toast("Escribe tu teléfono de 10 dígitos.", true); return; }
    if (String(d.clave).length < 8) { toast("La contraseña necesita mínimo 8 caracteres.", true); return; }
    var r = await c.auth.signUp({
      email: String(d.correo).trim(), password: d.clave,
      options: { data: { nombre: String(d.nombre).trim(), telefono: digitos10(d.telefono), colonia: String(d.colonia || "").trim(), rol: rol } }
    });
    if (r.error) { toast(mensajeAuth(r.error), true); return; }
    await cargarSesion();
    if (S.user) {
      toast("¡Cuenta creada! Bienvenido a Compra a Tiempo 🎉");
      ir(rol === "negocio" ? "#/mi-negocio" : "#/fechas");
    } else {
      toast("Cuenta creada. Revisa tu correo para confirmarla y luego entra.");
      ir("#/login");
    }
    render(); cargar();
  }
  async function onSubmit(form) {
    var tipo = form.getAttribute("data-form");
    var d = formData(form);
    try {
      if (tipo === "registro-cliente") return registrar(d, "cliente");
      if (tipo === "registro-negocio") return registrar(d, "negocio");
      if (tipo === "login") {
        var c = sb(); if (!c) { toast("La base aún no está activada.", true); return; }
        var r = await c.auth.signInWithPassword({ email: String(d.correo || "").trim(), password: d.clave || "" });
        if (r.error) { toast(mensajeAuth(r.error), true); return; }
        await cargarSesion();
        toast("¡Hola de nuevo! 👋");
        ir(esAdmin() ? "#/admin" : esNegocio() ? "#/mi-negocio" : "#/inicio");
        render(); cargar();
        return;
      }
      if (tipo === "olvide") {
        var c2 = sb(); if (!c2) { toast("La base aún no está activada.", true); return; }
        var r2 = await c2.auth.resetPasswordForEmail(String(d.correo || "").trim());
        if (r2.error) { toast(mensajeAuth(r2.error), true); return; }
        toast("Te mandamos un enlace a tu correo para crear una contraseña nueva.");
        return;
      }
      if (tipo === "nueva-clave") {
        var c3 = sb(); if (!c3) { toast("La base aún no está activada.", true); return; }
        if (String(d.clave || "").length < 8) { toast("La contraseña necesita mínimo 8 caracteres.", true); return; }
        var r3 = await c3.auth.updateUser({ password: d.clave });
        if (r3.error) { toast(mensajeAuth(r3.error), true); return; }
        toast("Contraseña guardada ✅");
        ir("#/inicio"); render(); cargar();
        return;
      }
      if (tipo === "editar-perfil") {
        if (vacioTxt(d.nombre) || !telValido(d.telefono) || vacioTxt(d.colonia)) { toast("Revisa tu nombre, teléfono de 10 dígitos y colonia.", true); return; }
        var rp = await DB.editarPerfil(S.user.id, { nombre: String(d.nombre).trim(), telefono: digitos10(d.telefono), colonia: String(d.colonia).trim() });
        if (rp.error) { toast("No se pudieron guardar tus datos.", true); return; }
        S.perfil = rp.data; toast("Datos guardados ✅"); render();
        return;
      }
      if (tipo === "crear-fecha" || tipo === "editar-fecha") {
        if (vacioTxt(d.titulo) || !fechaValida(d.fecha)) { toast("Escribe qué fecha es y el día.", true); return; }
        var filaF = {
          usuario_id: S.user.id, titulo: String(d.titulo).trim(),
          tipo: TIPOS_FECHA.indexOf(d.tipo) !== -1 ? d.tipo : "otro",
          fecha: soloFecha(d.fecha), se_repite_anual: !!d.se_repite_anual,
          presupuesto: Math.max(0, num(d.presupuesto)), notas: String(d.notas || "").trim()
        };
        var rf = tipo === "crear-fecha" ? await DB.crearFecha(filaF) : await DB.editarFecha(form.getAttribute("data-id"), filaF);
        if (rf.error) { toast("No se pudo guardar la fecha.", true); return; }
        toast(tipo === "crear-fecha" ? "Fecha guardada ⏰ Te avisaremos antes." : "Fecha actualizada ✅");
        ir("#/fechas"); cargar();
        return;
      }
      if (tipo === "crear-lista") {
        if (vacioTxt(d.titulo)) { toast("Escribe el nombre de la lista.", true); return; }
        var rl = await DB.crearLista({
          usuario_id: S.user.id, titulo: String(d.titulo).trim(),
          tipo: TIPOS_LISTA.indexOf(d.tipo) !== -1 ? d.tipo : "despensa",
          fecha_objetivo: fechaValida(d.fecha_objetivo) ? soloFecha(d.fecha_objetivo) : null,
          presupuesto: Math.max(0, num(d.presupuesto))
        });
        if (rl.error) { toast("No se pudo crear la lista.", true); return; }
        toast("Lista creada 🧺");
        ir("#/lista/" + rl.data.id); cargar();
        return;
      }
      if (tipo === "crear-item") {
        if (vacioTxt(d.nombre)) { toast("Escribe qué necesitas.", true); return; }
        var ri = await DB.crearItem({
          lista_id: form.getAttribute("data-lista"), usuario_id: S.user.id,
          nombre: String(d.nombre).trim(), cantidad: Math.max(0.5, num(d.cantidad) || 1),
          precio_estimado: Math.max(0, num(d.precio_estimado)), comprado: false,
          se_esta_acabando: false, ultimo_precio: 0
        });
        if (ri.error) { toast("No se pudo agregar.", true); return; }
        S.items.push(ri.data); render();
        return;
      }
      if (tipo === "agregar-calendario") {
        var clave = form.getAttribute("data-clave");
        var cal = null;
        calendarioProximo().forEach(function (c) { if (c.clave === clave) cal = c; });
        if (!cal) { toast("No encontramos esa fecha del calendario.", true); return; }
        var rc = await DB.crearFecha({
          usuario_id: S.user.id, titulo: cal.titulo, tipo: cal.tipo,
          fecha: cal.fecha, se_repite_anual: true,
          presupuesto: Math.max(0, num(d.presupuesto)),
          notas: cal.aproximada ? "Fecha aproximada del calendario de México." : "Del calendario de México."
        });
        if (rc.error) { toast("No se pudo agregar la fecha.", true); return; }
        toast(cal.titulo + " agregado a tus fechas ⏰ Te avisaremos antes.");
        cargar();
        return;
      }
      if (tipo === "crear-persona" || tipo === "editar-persona") {
        if (vacioTxt(d.nombre)) { toast("Escribe para quién es.", true); return; }
        var filaP = {
          usuario_id: S.user.id, nombre: String(d.nombre).trim(),
          relacion: String(d.relacion || "").trim(), gustos: String(d.gustos || "").trim(),
          tallas: String(d.tallas || "").trim(), notas: String(d.notas || "").trim()
        };
        var rp2 = tipo === "crear-persona" ? await DB.crearPersona(filaP) : await DB.editarPersona(form.getAttribute("data-id"), filaP);
        if (rp2.error) { toast("No se pudo guardar. ¿Ya corriste el SQL de la Etapa 2?", true); return; }
        toast(tipo === "crear-persona" ? "Persona guardada 🎁" : "Persona actualizada ✅");
        ir("#/regalos"); cargar();
        return;
      }
      if (tipo === "crear-idea" || tipo === "editar-idea") {
        if (vacioTxt(d.titulo) || vacioTxt(d.persona)) { toast("Elige la persona y escribe la idea.", true); return; }
        var filaI = {
          usuario_id: S.user.id, persona_id: d.persona, titulo: String(d.titulo).trim(),
          precio_estimado: Math.max(0, num(d.precio_estimado)),
          estado: ESTADOS_IDEA.indexOf(d.estado) !== -1 ? d.estado : "idea",
          fecha_objetivo: fechaValida(d.fecha_objetivo) ? soloFecha(d.fecha_objetivo) : null,
          notas: String(d.notas || "").trim()
        };
        var ri2 = tipo === "crear-idea" ? await DB.crearIdea(filaI) : await DB.editarIdea(form.getAttribute("data-id"), filaI);
        if (ri2.error) { toast("No se pudo guardar la idea. ¿Ya corriste el SQL de la Etapa 2?", true); return; }
        toast(tipo === "crear-idea" ? "Idea guardada 💡" : "Idea actualizada ✅");
        ir("#/regalos"); cargar();
        return;
      }
      if (tipo === "registrar-abono") {
        var ap = null;
        S.apartadosRecibidos.forEach(function (a) { if (String(a.id) === String(form.getAttribute("data-id"))) ap = a; });
        if (!ap) { toast("No encontramos ese apartado.", true); return; }
        var abonoNuevo = Math.min(Number(ap.total || 0),
          Math.max(0, Number(ap.abono_total || 0) + Math.max(0, num(d.abono))));
        var rab = await DB.editarApartado(ap.id, {
          abono_total: abonoNuevo,
          fecha_recoger: fechaValida(d.fecha_recoger) ? soloFecha(d.fecha_recoger) : (ap.fecha_recoger || null)
        });
        if (rab.error) { toast("No se pudo guardar el abono. ¿Ya corriste el SQL de la Etapa 2?", true); return; }
        ap.abono_total = abonoNuevo;
        if (fechaValida(d.fecha_recoger)) ap.fecha_recoger = soloFecha(d.fecha_recoger);
        toast(saldoApartado(ap) === 0 ? "Abono guardado: pagado completo ✅" : "Abono guardado 💵 Falta " + pesos(saldoApartado(ap)) + ".");
        render();
        return;
      }
      if (tipo === "crear-negocio" || tipo === "editar-negocio") {
        if (vacioTxt(d.nombre) || vacioTxt(d.giro) || !telValido(d.telefono) || vacioTxt(d.colonia) || vacioTxt(d.direccion)) {
          toast("Completa nombre, giro, teléfono de 10 dígitos, colonia y dirección.", true); return;
        }
        var filaN = {
          nombre: String(d.nombre).trim(), giro: String(d.giro).trim(),
          telefono: digitos10(d.telefono), colonia: String(d.colonia).trim(), direccion: String(d.direccion).trim()
        };
        if (tipo === "crear-negocio") {
          filaN.dueno_id = S.user.id; filaN.aprobado = false; filaN.pausado = false; filaN.activo = true;
          var rn = await DB.crearNegocio(filaN);
          if (rn.error) { toast("No se pudo registrar tu negocio.", true); return; }
          S.miNegocio = rn.data;
          toast("Negocio enviado a revisión ⏳ Te avisamos por teléfono.");
        } else {
          var rn2 = await DB.editarNegocio(S.miNegocio.id, filaN);
          if (rn2.error) { toast("No se pudieron guardar los cambios.", true); return; }
          S.miNegocio = rn2.data; toast("Datos guardados ✅");
        }
        render(); cargar();
        return;
      }
      if (tipo === "crear-oferta" || tipo === "editar-oferta") {
        if (!S.miNegocio) { toast("Primero registra tu negocio.", true); return; }
        if (vacioTxt(d.titulo) || !(num(d.precio) > 0)) { toast("Escribe la oferta y su precio de preventa.", true); return; }
        var filaO = {
          negocio_id: S.miNegocio.id, titulo: String(d.titulo).trim(),
          descripcion: String(d.descripcion || "").trim(),
          precio: num(d.precio), precio_antes: Math.max(0, num(d.precio_antes)),
          fecha_limite: fechaValida(d.fecha_limite) ? soloFecha(d.fecha_limite) : null,
          apartado_disponible: !!d.apartado_disponible,
          anticipo: Math.max(0, num(d.anticipo)), activa: true
        };
        var ro = tipo === "crear-oferta" ? await DB.crearOferta(filaO) : await DB.editarOferta(form.getAttribute("data-id"), filaO);
        if (ro.error) { toast("No se pudo guardar la oferta.", true); return; }
        toast(tipo === "crear-oferta" ? "Oferta publicada 🔥" : "Oferta actualizada ✅");
        ir("#/mi-negocio"); cargar();
        return;
      }
      if (tipo === "apartar") {
        var o = ofertaPorId(form.getAttribute("data-oferta"));
        if (!o || !esCliente()) { toast("Entra con tu cuenta de cliente para apartar.", true); return; }
        var cant = Math.max(1, Math.min(99, Math.floor(num(d.cantidad) || 1)));
        var ra = await DB.crearApartado({
          oferta_id: o.id, negocio_id: o.negocio_id, cliente_id: S.user.id,
          nombre_cliente: S.perfil ? S.perfil.nombre : "", telefono_cliente: S.perfil ? S.perfil.telefono : "",
          colonia_cliente: S.perfil ? S.perfil.colonia : "",
          cantidad: cant, total: cant * Number(o.precio || 0), estado: "apartado"
        });
        if (ra.error) { toast("No se pudo apartar. Intenta de nuevo.", true); return; }
        toast("¡Apartado listo! 📌 Confírmalo con el negocio por WhatsApp.");
        ir("#/mis-apartados"); cargar();
        return;
      }
    } catch (e) { toast("Algo salió mal. Intenta de nuevo.", true); }
  }

  /* ---------------------------------------------------------------- acciones */
  async function onAction(act, el) {
    var id = el.getAttribute("data-id");
    if (act === "salir") {
      var c = sb(); if (c && c.auth) { try { await c.auth.signOut(); } catch (e) { /* ok */ } }
      S.user = null; S.perfil = null; S.miNegocio = null;
      S.fechas = []; S.listas = []; S.items = []; S.personas = []; S.ideas = [];
      S.misApartados = []; S.misOfertas = []; S.apartadosRecibidos = [];
      toast("Sesión cerrada. ¡Hasta pronto! 👋");
      ir("#/inicio"); render(); cargar();
      return;
    }
    if (act === "activar-avisos") { await activarAvisos(); return; }
    if (act === "instalar") {
      if (S.instalar && S.instalar.prompt) { S.instalar.prompt(); }
      return;
    }
    if (act === "borrar-fecha") {
      if (!window.confirm("¿Borrar esta fecha? Ya no te avisaremos de ella.")) return;
      var r1 = await DB.borrarFecha(id);
      if (r1.error) { toast("No se pudo borrar.", true); return; }
      S.fechas = S.fechas.filter(function (f) { return String(f.id) !== String(id); });
      toast("Fecha borrada."); render();
      return;
    }
    if (act === "borrar-lista") {
      if (!window.confirm("¿Borrar esta lista con todo lo que trae?")) return;
      var r2 = await DB.borrarLista(id);
      if (r2.error) { toast("No se pudo borrar la lista.", true); return; }
      S.listas = S.listas.filter(function (l) { return String(l.id) !== String(id); });
      S.items = S.items.filter(function (it) { return String(it.lista_id) !== String(id); });
      toast("Lista borrada."); ir("#/listas");
      return;
    }
    if (act === "toggle-item") {
      var it = null;
      S.items.forEach(function (x) { if (String(x.id) === String(id)) it = x; });
      if (!it) return;
      var nuevoEstado = !it.comprado;
      var cambio = { comprado: nuevoEstado };
      if (nuevoEstado) {
        cambio.ultimo_precio = Number(it.precio_estimado || 0);
        cambio.se_esta_acabando = false;
      }
      var r3 = await DB.editarItem(id, cambio);
      if (r3.error) { toast("No se pudo marcar.", true); return; }
      it.comprado = nuevoEstado;
      if (nuevoEstado) { it.ultimo_precio = cambio.ultimo_precio; it.se_esta_acabando = false; }
      render();
      return;
    }
    if (act === "toggle-acabando") {
      var it2 = null;
      S.items.forEach(function (x) { if (String(x.id) === String(id)) it2 = x; });
      if (!it2) return;
      var nuevoAcabando = !it2.se_esta_acabando;
      var rAc = await DB.editarItem(id, { se_esta_acabando: nuevoAcabando });
      if (rAc.error) { toast("No se pudo marcar. ¿Ya corriste el SQL de la Etapa 2?", true); return; }
      it2.se_esta_acabando = nuevoAcabando;
      toast(it2.se_esta_acabando ? "Marcado: se está acabando ⚠️" : "Ya hay suficiente ✅");
      render();
      return;
    }
    if (act === "repetir-lista") {
      var orig = null;
      S.listas.forEach(function (l) { if (String(l.id) === String(id)) orig = l; });
      if (!orig) return;
      var rL = await DB.crearLista({
        usuario_id: S.user.id, titulo: orig.titulo, tipo: orig.tipo,
        fecha_objetivo: (orig.fecha_objetivo && soloFecha(orig.fecha_objetivo) >= hoyISO()) ? soloFecha(orig.fecha_objetivo) : null,
        presupuesto: Number(orig.presupuesto || 0)
      });
      if (rL.error || !rL.data) { toast("No se pudo repetir la lista.", true); return; }
      var copiaItems = itemsParaRepetir(itemsDe(orig.id));
      for (var ci = 0; ci < copiaItems.length; ci++) {
        copiaItems[ci].lista_id = rL.data.id;
        copiaItems[ci].usuario_id = S.user.id;
        await DB.crearItem(copiaItems[ci]);
      }
      toast("Lista repetida 🔁 Sin palomitas y con precios de la última vez.");
      ir("#/lista/" + rL.data.id); cargar();
      return;
    }
    if (act === "estado-idea") {
      var idea = null;
      S.ideas.forEach(function (i) { if (String(i.id) === String(id)) idea = i; });
      if (!idea) return;
      var nuevoEst = siguienteEstadoIdea(idea.estado);
      var rEst = await DB.editarIdea(id, { estado: nuevoEst });
      if (rEst.error) { toast("No se pudo cambiar el estado.", true); return; }
      idea.estado = nuevoEst;
      toast("Marcado: " + ESTADO_IDEA_TXT[nuevoEst]);
      render();
      return;
    }
    if (act === "borrar-persona") {
      if (!window.confirm("¿Borrar esta persona con sus ideas de regalo?")) return;
      var rP = await DB.borrarPersona(id);
      if (rP.error) { toast("No se pudo borrar.", true); return; }
      S.personas = S.personas.filter(function (p) { return String(p.id) !== String(id); });
      S.ideas = S.ideas.filter(function (i) { return String(i.persona_id) !== String(id); });
      toast("Persona borrada."); ir("#/regalos"); render();
      return;
    }
    if (act === "borrar-idea") {
      if (!window.confirm("¿Borrar esta idea de regalo?")) return;
      var rI = await DB.borrarIdea(id);
      if (rI.error) { toast("No se pudo borrar.", true); return; }
      S.ideas = S.ideas.filter(function (i) { return String(i.id) !== String(id); });
      toast("Idea borrada."); ir("#/regalos"); render();
      return;
    }
    if (act === "borrar-item") {
      var r4 = await DB.borrarItem(id);
      if (r4.error) { toast("No se pudo borrar.", true); return; }
      S.items = S.items.filter(function (x) { return String(x.id) !== String(id); });
      render();
      return;
    }
    if (act === "pausar-negocio") {
      var pausado = el.getAttribute("data-pausado") === "true";
      var r5 = await DB.editarNegocio(S.miNegocio.id, { pausado: pausado });
      if (r5.error) { toast("No se pudo cambiar el estado.", true); return; }
      S.miNegocio = r5.data;
      toast(pausado ? "Negocio pausado ⏸️" : "Negocio reactivado ▶️");
      render();
      return;
    }
    if (act === "oferta-activa") {
      var activa = el.getAttribute("data-activa") === "true";
      var r6 = await DB.editarOferta(id, { activa: activa });
      if (r6.error) { toast("No se pudo cambiar la oferta.", true); return; }
      S.misOfertas.forEach(function (o) { if (String(o.id) === String(id)) o.activa = activa; });
      toast(activa ? "Oferta visible ▶️" : "Oferta oculta ⏸️");
      render();
      return;
    }
    if (act === "borrar-oferta") {
      if (!window.confirm("¿Borrar esta oferta?")) return;
      var r7 = await DB.borrarOferta(id);
      if (r7.error) { toast("No se pudo borrar la oferta.", true); return; }
      S.misOfertas = S.misOfertas.filter(function (o) { return String(o.id) !== String(id); });
      toast("Oferta borrada."); render();
      return;
    }
    if (act === "cancelar-apartado" || act === "apartado-cancelado" || act === "apartado-recogido") {
      var estado = act === "apartado-recogido" ? "recogido" : "cancelado";
      if (estado === "cancelado" && !window.confirm("¿Cancelar este apartado?")) return;
      var r8 = await DB.estadoApartado(id, estado);
      if (r8.error) { toast("No se pudo cambiar el apartado.", true); return; }
      S.misApartados.forEach(function (a) { if (String(a.id) === String(id)) a.estado = estado; });
      S.apartadosRecibidos.forEach(function (a) { if (String(a.id) === String(id)) a.estado = estado; });
      toast(estado === "recogido" ? "Marcado como recogido ✅" : "Apartado cancelado.");
      render();
      return;
    }
    if (act === "aprobar-negocio") {
      var valor = el.getAttribute("data-valor") === "true";
      var r9 = await DB.editarNegocio(id, { aprobado: valor, pausado: false });
      if (r9.error) { toast("No se pudo cambiar el negocio.", true); return; }
      toast(valor ? "Negocio aprobado ✅ Ya aparece para los clientes." : "Negocio suspendido.");
      cargar();
      return;
    }
    if (act === "rechazar-negocio") {
      if (!window.confirm("¿Rechazar y borrar este negocio?")) return;
      var r10 = await DB.borrarNegocio(id);
      if (r10.error) { toast("No se pudo rechazar.", true); return; }
      toast("Negocio rechazado.");
      cargar();
      return;
    }
  }

  /* ---------------------------------------------------------------- arranque */
  function boot() {
    document.title = APP_NAME + " · Compra a tiempo, sin prisas y sin estrés";
    document.addEventListener("click", function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!el) return;
      ev.preventDefault();
      Promise.resolve(onAction(el.getAttribute("data-act"), el)).catch(function () { toast("Algo salió mal. Intenta de nuevo.", true); });
    });
    document.addEventListener("submit", function (ev) {
      var form = ev.target && ev.target.closest ? ev.target.closest("form[data-form]") : null;
      if (!form) return;
      ev.preventDefault();
      onSubmit(form);
    });
    document.addEventListener("input", function (ev) {
      var el = ev.target; if (!el || !el.hasAttribute) return;
      if (el.hasAttribute("data-filtro")) {
        S.filtro = el.value; var pos = el.selectionStart;
        render(); var i2 = $("#f-buscar"); if (i2) { i2.focus(); try { i2.setSelectionRange(pos, pos); } catch (e) { /* ok */ } }
      }
    });
    window.addEventListener("hashchange", function () { render(); cargar(); window.scrollTo(0, 0); });
    window.addEventListener("online", function () { var o = $("#offline"); if (o) o.hidden = true; cargar(); });
    window.addEventListener("offline", function () { var o = $("#offline"); if (o) o.hidden = false; });
    window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); S.instalar = e; if (!typing()) render(); });
    window.addEventListener("appinstalled", function () { S.instalar = null; });
    if (!navigator.onLine) { var of = $("#offline"); if (of) of.hidden = false; }

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () { /* sin SW no se rompe */ }); });
    }

    var c = sb();
    if (c && c.auth && c.auth.onAuthStateChange) {
      c.auth.onAuthStateChange(function (evento) {
        if (evento === "PASSWORD_RECOVERY") setTimeout(function () { window.location.hash = "#/nueva-clave"; }, 0);
      });
    }

    setInterval(function () {
      if (document.visibilityState !== "visible" || typing()) return;
      if (["inicio", "ofertas", "mis-apartados", "mi-negocio", "admin"].indexOf(S.route) !== -1) cargar();
    }, 30000);

    render();
    cargarSesion().then(function () { render(); cargar(); });
  }

  window.__COMPRA__ = {
    S: S, DB: DB, render: render, CONFIG_OK: CONFIG_OK,
    diasFaltantes: diasFaltantes, proximaFecha: proximaFecha, semaforo: semaforo, diasTxt: diasTxt,
    ahorro: ahorro, ahorroTxt: ahorroTxt, totalesLista: totalesLista, ordenarFechas: ordenarFechas,
    ofertaVigente: ofertaVigente, descuento: descuento, rolTexto: rolTexto,
    telValido: telValido, digitos10: digitos10, waLink: waLink, norm: norm, pesos: pesos, hoyISO: hoyISO,
    calendarioMexico: calendarioMexico, calendarioProximo: calendarioProximo,
    tercerDomingoJunio: tercerDomingoJunio, tercerViernesNoviembre: tercerViernesNoviembre,
    diasFaltantesFecha: diasFaltantesFecha, proximaFechaDe: proximaFechaDe,
    saldoApartado: saldoApartado, avisosQueTocan: avisosQueTocan,
    mostrarAvisosLocales: mostrarAvisosLocales, activarAvisos: activarAvisos,
    siguienteEstadoIdea: siguienteEstadoIdea, itemsParaRepetir: itemsParaRepetir,
    VAPID_OK: VAPID_OK, DIAS_AVISO: DIAS_AVISO
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
