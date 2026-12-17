/* Compra a Tiempo · config.js
 * 1) Crea el proyecto en Supabase (nombre sugerido: "Compra a Tiempo").
 * 2) Copia la URL del proyecto y la clave pública "anon" / "Publishable"
 *    (Settings → API Keys).
 * 3) Pega los dos valores donde dice PON_AQUI y sube este archivo.
 *    Sin estos dos valores la app abre igual, pero avisa que la base
 *    aún no está activada y no se pueden guardar fechas ni listas.
 * La clave pública es pública por diseño (va dentro de la app).
 * NUNCA pongas aquí la clave secreta (service_role / Secret key).
 */
window.COMPRA_CONFIG = {
  SUPABASE_URL: "https://nijbywhalakfxontdnme.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_sQVftxMMcdjPcKS8J9vM6w_NjiRzfGi",
  APP_NAME: "Compra a Tiempo",
  CIUDAD: "Culiacán",
  VERSION: "1.0.0"
};
