/**
 * Tizen-OWN Spanish (es) catalog — full translation of `TIZEN_EN`.
 *
 * Language decisions (translation-judgment inventory, estate review):
 * - Neutral Latin-American Spanish, "tú" register — mirroring the ui SSOT es
 *   bundle voice ("your cinema" friendly English → informal tú).
 * - Brands/technical tokens kept verbatim: Phlix, Samsung TV, PiP, SDH, Mono,
 *   AM/PM, kbps.
 * - "Picture-in-picture" → "imagen en imagen" (Apple/Google es convention).
 * - Skip labels: "Saltar introducción" / "Saltar cierre"; marker tooltips use
 *   the matching nouns ("Introducción" / "Final"… see below) — outro renders
 *   as "Final" in badges to avoid the awkward loanword "Outro".
 * - Plurals: the English catalog encodes singular/plural as One/Other KEY
 *   pairs (call-site selection) and hardcodes plurals in `{count}` aria/heading
 *   strings. Where English hardcoded a plural AND the call site passes
 *   `count`, es adds the honest CLDR two-segment pipe template
 *   ({count} capítulo | {count} capítulos …) — the same additive-plural
 *   doctrine the ui SSOT applied to player.subtitleDownloads.
 * - Heading keys keep English-style sentence capitalization for display
 *   parity ("{count} Capítulos").
 * - Values legitimately identical to English (allow-listed in
 *   tests/unit/i18nLocales.test.ts): tracks.durationAria, chapters.itemAria,
 *   audioTracks.bitrateKbps, audioTracks.mono, parentalControls.bandwidthKbps,
 *   parentalControls.timeAm, parentalControls.timePm,
 *   subtitleTracks.sdhBadge.
 *   parentalControls.stepMinusHour, parentalControls.stepMinusQuarter,
 *   parentalControls.stepPlusQuarter, parentalControls.stepPlusHour
 *   (m3 schedule-stepper symbols, 2026-11-03).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import type { TizenCatalog } from './en';

const common = {
  retry: 'Reintentar',
  goBack: 'Volver',
  loading: 'Cargando…',
  loadMore: 'Cargar más',
  noMediaId: 'No hay nada que mostrar: abre esto desde un título.',
  unknown: 'Desconocido',
  edit: 'Editar',
  delete: 'Eliminar',
  cancel: 'Cancelar',
  save: 'Guardar',
  saving: 'Guardando…',
  add: 'Añadir',
  adding: 'Añadiendo…',
  active: 'Activo',
  inactive: 'Inactivo',
  unlimited: 'Ilimitado',
  name: 'Nombre',
};

const menu = {
  browse: 'Explorar',
  forYou: 'Para ti',
  settings: 'Ajustes',
  tvSettings: 'Ajustes de TV',
  parentalControls: 'Control parental',
  admin: 'Administración',
  playback: 'Menú de reproducción',
};

const boot = {
  failedStart: 'Phlix no pudo iniciarse: {message}',
  retryHint: 'Cierra Phlix y vuelve a abrir la aplicación.',
  recentFailures: 'Fallos recientes:',
  splashHint: 'Iniciando',
};

const hub = {
  pausedNotice: 'Conexión con el hub en pausa — se reanuda al abrir la aplicación de nuevo.',
  unresolvedNotice: 'No se pudo iniciar {title} — no está disponible ahora mismo.',
  staleNotice: 'Esa solicitud de reproducir {title} era demasiado antigua para iniciarla — vuelve a pedirlo.',
};

const chapters = {
  loadFailed: 'No se pudieron cargar los capítulos',
  fallbackTitle: 'Capítulo {index}',
  listAria: 'Lista de capítulos',
  countAria: '{count} capítulo | {count} capítulos',
  itemAria: '{title}, {time}',
  title: 'Capítulos',
  loadingTitle: 'Capítulos…',
  loadingAria: 'Cargando capítulos',
  loading: 'Cargando capítulos…',
  empty: 'No hay capítulos disponibles para este contenido.',
  countHeadingOne: '{count} Capítulo',
  countHeadingOther: '{count} Capítulos',
};

const screensaver = {
  wakeHint: 'Pulsa cualquier tecla para activar.',
};

const exitConfirm = {
  title: '¿Salir de Phlix?',
  body: 'Esto cierra la aplicación en este televisor. Elige Quedarte para seguir viendo.',
  stay: 'Quedarte',
  exit: 'Salir',
};

const tvSettings = {
  title: 'Ajustes de TV',
  idleLabel: 'Salvapantallas',
  idleHint: 'Tiempo de inactividad antes del salvapantallas. Pulsa izquierda o derecha para cambiar.',
  minutes: '{minutes} minutos',
  telemetryLabel: 'Estadísticas de uso anónimas',
  telemetryOn: 'Activado',
  telemetryOff: 'Desactivado',
  telemetryHint: 'Pulsa OK para activar o desactivar las estadísticas de uso anónimas. Una sola señal periódica (ID del dispositivo, versión de la app), sin títulos ni cuenta.',
};

const telemetry = {
  aria: 'Ayuda a mejorar Phlix',
  title: '¿Compartir estadísticas de uso anónimas?',
  body: 'Una sola señal periódica (ID del dispositivo, versión de la app) — sin títulos, sin cuenta. No se envía nada hasta que elijas; puedes cambiarlo después en Ajustes de TV.',
  enable: 'Activar',
  notNow: 'Ahora no',
};

const audioTracks = {
  listAria: 'Lista de pistas de audio',
  countAria: '{count} pista de audio | {count} pistas de audio',
  mono: 'Mono',
  stereo: 'Estéreo',
  title: 'Pistas de audio',
  loadingAria: 'Cargando pistas de audio',
  loading: 'Cargando pistas de audio…',
  loadFailed: 'No se pudieron cargar las pistas de audio',
  empty: 'No hay pistas de audio alternativas disponibles para este contenido.',
  bitrateKbps: '{value} kbps',
  loadingTitle: 'Pistas de audio…',
  headingOne: '{count} Pista de audio',
  headingOther: '{count} Pistas de audio',
  preferredNote: 'Preferida para este título: {language}',
  rememberedNote: 'Recordé {language} como tu idioma de audio preferido para este título.',
  saveFailedNote: 'No se pudo guardar {language} en tu cuenta — este dispositivo recuerda igualmente tu elección.',
  applyRefusal: 'Este reproductor aún no puede cambiar de pista de audio — tu elección se recordará para la próxima.',
};

const subtitleTracks = {
  listAria: 'Lista de subtítulos',
  countAria: '{count} subtítulo | {count} subtítulos',
  noneAria: 'Sin subtítulos',
  off: 'Desactivados',
  sdhBadge: 'SDH',
  hearingImpaired: 'discapacidad auditiva',
  title: 'Subtítulos',
  loadingAria: 'Cargando subtítulos',
  loading: 'Cargando subtítulos…',
  loadFailed: 'No se pudieron cargar los subtítulos',
  empty: 'No hay subtítulos disponibles para este contenido.',
  loadingTitle: 'Subtítulos…',
  headingOne: '{count} Subtítulo',
  headingOther: '{count} Subtítulos',
  languageNote: 'Los subtítulos se emparejan por idioma: las filas con el mismo idioma se comportan igual.',
};

const tracks = {
  durationAria: '{title} — {duration}',
  playAria: 'Reproducir {title}',
};

const recommendations = {
  cardAria: '{title} ({year}) — {percent}% de coincidencia',
  cardAriaNoYear: '{title} — {percent}% de coincidencia',
  posterAlt: 'Póster de {title}',
  matchSuffix: '{percent}% de coincidencia',
  becauseYouWatched: 'Porque viste',
  failed: 'No se pudieron cargar las recomendaciones',
  heading: 'Para ti',
  headingEllipsis: 'Para ti…',
  headingCount: '{count} Recomendación | {count} Recomendaciones',
  loadingAria: 'Cargando recomendaciones',
  loading: 'Cargando recomendaciones…',
  empty: 'Aún no hay recomendaciones. Sigue viendo para recibir sugerencias personalizadas.',
  gridAria: '{count} recomendación | {count} recomendaciones',
};

const music = {
  artistsTitle: 'Artistas',
  albumsTitle: 'Álbumes',
  tracksTitle: 'Pistas',
  musicTitle: 'Música',
  loadingAria: 'Cargando música',
  loading: 'Cargando música…',
  noMusicFound: 'No se encontró música.',
  artistsAria: '{count} artista | {count} artistas',
  albumsAria: '{count} álbum | {count} álbumes',
  tracksAria: '{count} pista | {count} pistas',
  loadMoreArtistsAria: 'Cargar más artistas — mostrando {shown} de {total}',
  loadMoreAlbumsAria: 'Cargar más álbumes — mostrando {shown} de {total}',
  albumCardAria: '{title} ({year}) — {count} pista | {title} ({year}) — {count} pistas',
  albumCardAriaNoYear: '{title} — {count} pista | {title} — {count} pistas',
  albumArtAria: 'Portada del álbum de {title}',
  albumMeta: '{year} · {count} pista | {year} · {count} pistas',
  trackCountOne: '{count} pista',
  trackCountOther: '{count} pistas',
  artistCardAria: '{name}, {count} álbum | {name}, {count} álbumes',
  artistPhotoAlt: 'Foto de {name}',
  albumCountOne: '{count} álbum',
  albumCountOther: '{count} álbumes',
  failedToLoadArtists: 'No se pudieron cargar los artistas',
  failedToLoadMoreArtists: 'No se pudieron cargar más artistas',
  failedToLoadAlbums: 'No se pudieron cargar los álbumes',
  failedToLoadMoreAlbums: 'No se pudieron cargar más álbumes',
  failedToLoadAlbum: 'No se pudo cargar el álbum',
  failedToLoadTrack: 'No se pudo cargar la pista',
};

const quickConnect = {
  aria: 'Empareja con tu teléfono',
  eyebrow: 'Phlix para Samsung TV',
  title: 'Inicia sesión sin teclado',
  // RT-097 chooser (the takeover opens on this decision, not on a ceremony).
  chooseTitle: 'Inicia sesión en este TV',
  chooseLead: '¿Cómo quieres iniciar sesión?',
  choosePassword: 'Iniciar sesión con contraseña',
  chooseCode: 'Iniciar sesión con código de emparejamiento',
  preparing: 'Preparando tu código…',
  instruction: 'Introduce este código en otro dispositivo Phlix con sesión iniciada para emparejar el TV.',
  declined: 'El emparejamiento fue rechazado.',
  expired: 'Ese código caducó.',
  unreachable: 'No se pudo contactar con el servidor.',
  malformed: 'El servidor respondió, pero no en un formato que este TV pudo leer. Inténtalo de nuevo o usa tu contraseña.',
  unsupported: 'Este servidor aún no admite el inicio de sesión con código — necesita una actualización. Usa tu contraseña en su lugar.',
  expiryNote: 'Caduca en unos minutos — no hay prisa.',
  tryAgain: 'Intentar de nuevo',
  usePassword: 'Introducir la contraseña en su lugar',
  hint: 'Ninguna app compañera puede aprobar un código todavía — si caduca, usa tu contraseña.',
};

const days = {
  mon: 'Lun',
  tue: 'Mar',
  wed: 'Mié',
  thu: 'Jue',
  fri: 'Vie',
  sat: 'Sáb',
  sun: 'Dom',
};

const parentalControls = {
  noProfileSelected: 'Ningún perfil seleccionado',
  failedSchedules: 'No se pudieron cargar los horarios',
  failedTags: 'No se pudieron cargar las etiquetas',
  failedStreamLimits: 'No se pudo cargar el límite de transmisión',
  tagMutationFailed: 'No se pudo guardar el cambio de etiquetas — inténtalo de nuevo.',
  scheduleDeleteFailed: 'No se pudo eliminar ese horario — inténtalo de nuevo.',
  scheduleSaveFailed: 'No se pudo guardar ese horario — inténtalo de nuevo.',
  limitSaveFailed: 'No se pudo guardar el límite de transmisión — inténtalo de nuevo.',
  timeAm: 'AM',
  timePm: 'PM',
  noDaysSet: 'Sin días definidos',
  everyDay: 'Todos los días',
  title: 'Control parental',
  sectionsAria: 'Secciones de ajustes',
  tabSchedules: 'Horarios',
  tabBlockedTags: 'Etiquetas bloqueadas',
  tabStreamLimits: 'Límites de transmisión',
  accessSchedules: 'Horarios de acceso',
  addSchedule: '+ Añadir horario',
  loadingSchedules: 'Cargando horarios…',
  noSchedules: 'No hay horarios de acceso configurados.',
  editScheduleTitle: 'Editar horario',
  newScheduleTitle: 'Nuevo horario',
  namePlaceholder: 'P. ej., hora de tareas',
  startTime: 'Hora de inicio',
  endTime: 'Hora de fin',
  daysOfWeek: 'Días de la semana',
  blockedTagsHint: 'Las etiquetas impiden que el contenido aparezca en la búsqueda o en las recomendaciones.',
  loadingTags: 'Cargando etiquetas…',
  tagPlaceholder: 'Introduce una etiqueta para bloquear…',
  removeTagAria: 'Quitar etiqueta',
  noBlockedTags: 'No hay etiquetas bloqueadas configuradas.',
  loadingLimits: 'Cargando límites…',
  maxConcurrentStreams: 'Máximo de transmisiones simultáneas',
  maxBandwidthLabel: 'Ancho de banda máximo (kbps, 0 = sin límite)',
  maxTotalBandwidth: 'Ancho de banda total máximo',
  bandwidthKbps: '{kbps} kbps',
  editLimits: 'Editar límites',
  // m3 schedule-window stepper symbols (deferred review, 2026-11-03): locale-neutral
  // minute offsets, byte-identical to the English table (EN_LEAK_OK cohort).
  stepMinusHour: '-60',
  stepMinusQuarter: '-15',
  stepPlusQuarter: '+15',
  stepPlusHour: '+60',
  stepDownAria: 'Disminuir',
  stepUpAria: 'Aumentar',
};

const syncplay = {
  secureConnectionRequired: 'Se requiere una conexión segura — SyncPlay necesita una URL de servidor https://',
  invalidServerUrl: 'URL de servidor no válida — no se puede abrir el WebSocket de SyncPlay',
  sendFailed: 'No se pudo enviar el mensaje de WebSocket',
  reconnectFailed: 'No se pudo reconectar tras varios intentos',
  parseFailed: 'No se pudo analizar el mensaje de WebSocket',
  frameAborted: 'No se pudo aplicar la trama de WebSocket',
  connectionError: 'Error de conexión de WebSocket',
  connectFailed: 'No se pudo conectar mediante WebSocket',
};

/**
 * Complete Spanish override for the Tizen-own catalog. `satisfies
 * TizenCatalog` (not the deep-partial `TizenMessagesConfig`) is the
 * full-translation form of the key-set law: TypeScript fails the moment this
 * file drifts from English, group by group, key by key.
 */
export const ES_TIZEN_MESSAGES = {
  common,
  menu,
  boot,
  hub,
  chapters,
  screensaver,
  exitConfirm,
  tvSettings,
  telemetry,
  audioTracks,
  subtitleTracks,
  tracks,
  recommendations,
  music,
  quickConnect,
  days,
  parentalControls,
  syncplay,
} satisfies TizenCatalog;
