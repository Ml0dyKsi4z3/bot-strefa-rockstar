/**
 * Domyślne ustawienia, presety i słowniki.
 * Presety rang są inspirowane publicznie potwierdzonymi faktami o artystach.
 * Nie oznaczają oficjalnej przynależności ani współpracy z California Records.
 */
import { LEVEL_THRESHOLDS } from './leveling.js';

export const GAME_KEYS = ['jamnik', 'skojarzenia', 'liczenie', 'dokoncz'];

export const GAME_META = {
  jamnik: {
    name: 'Jamnik',
    icon: '🐕',
    description: 'Kolejne słowo zaczyna się na literę, na którą skończyło się poprzednie.',
    accent: '#F5B642',
  },
  skojarzenia: {
    name: 'Skojarzenia',
    icon: '💭',
    description: 'Dopisujesz skojarzenie do ostatniego słowa. Bez powtórek i spamu.',
    accent: '#3DD6C6',
  },
  liczenie: {
    name: 'Liczenie',
    icon: '🔢',
    description: 'Kolejne liczby bez pomijania i powtarzania. Wynik przetrwa restart bota.',
    accent: '#F0506E',
  },
  dokoncz: {
    name: 'Dokończ tekst',
    icon: '✍️',
    description: 'Uzupełnij rozpoczęty tekst. Baza promptów należy do administratora.',
    accent: '#A78BFA',
  },
};

export const MODULE_META = {
  moderation: { name: 'Moderacja', description: 'Komendy moderacyjne, kary, sprawy i akcje z panelu.' },
  leveling: { name: 'Poziomy i XP', description: 'XP za wiadomości, poziomy i automatyczne rangi.' },
  activity: { name: 'Statystyki aktywności', description: 'Liczenie wiadomości, aktywnych użytkowników i wykresy.' },
  invites: { name: 'Zaproszenia', description: 'Śledzenie zaproszeń, kto kogo zaprosił i ranking.' },
  logs: { name: 'Logi serwerowe', description: 'Zapis zdarzeń w panelu i na kanałach Discord.' },
  welcome: { name: 'Powitania i role', description: 'Wiadomości powitalne, pożegnalne i automatyczne role.' },
  games: { name: 'Gry na serwerze', description: 'Jamnik, Skojarzenia, Liczenie i Dokończ tekst.' },
  embeds: { name: 'Embed Builder', description: 'Wysyłanie embedów i przycisków z panelu na Discorda.' },
};

export const ACTIVITY_TYPES = ['Playing', 'Watching', 'Listening', 'Competing'];
export const BOT_STATUSES = ['online', 'idle', 'dnd'];

export const LOG_CATEGORIES = [
  { key: 'moderation', name: 'Moderacja' },
  { key: 'messages', name: 'Wiadomości' },
  { key: 'members', name: 'Członkowie' },
  { key: 'roles', name: 'Role' },
  { key: 'invites', name: 'Zaproszenia' },
  { key: 'games', name: 'Gry' },
  { key: 'server', name: 'Serwer i panel' },
];

export const LOG_TYPES = {
  member_join: { name: 'Dołączenie na serwer', category: 'members', color: '#3DD6C6' },
  member_leave: { name: 'Opuszczenie serwera', category: 'members', color: '#8B8E99' },
  nickname_change: { name: 'Zmiana nicku', category: 'members', color: '#60A5FA' },
  roles_change: { name: 'Zmiana ról', category: 'roles', color: '#A78BFA' },
  message_delete: { name: 'Usunięta wiadomość', category: 'messages', color: '#F0506E' },
  message_edit: { name: 'Edytowana wiadomość', category: 'messages', color: '#FBBF24' },
  moderation: { name: 'Działanie moderacji', category: 'moderation', color: '#F5B642' },
  punishment_revoke: { name: 'Uchylenie kary', category: 'moderation', color: '#34D399' },
  punishment_expire: { name: 'Wygaszenie kary', category: 'moderation', color: '#94A3B8' },
  settings_change: { name: 'Zmiana ustawień', category: 'server', color: '#60A5FA' },
  server_change: { name: 'Zmiana na serwerze', category: 'server', color: '#60A5FA' },
  invite_create: { name: 'Utworzenie zaproszenia', category: 'invites', color: '#34D399' },
  invite_delete: { name: 'Usunięcie zaproszenia', category: 'invites', color: '#94A3B8' },
  invite_join: { name: 'Dołączenie z zaproszenia', category: 'invites', color: '#3DD6C6' },
  welcome: { name: 'Powitanie / pożegnanie', category: 'members', color: '#F5B642' },
  game: { name: 'Zdarzenie gry', category: 'games', color: '#A78BFA' },
  panel_action: { name: 'Działanie administratora panelu', category: 'server', color: '#F472B6' },
  system: { name: 'Zdarzenie systemowe', category: 'server', color: '#94A3B8' },
  suggestion: { name: 'Propozycja', category: 'messages', color: '#3DD6C6' },
  bot_status: { name: 'Status bota', category: 'server', color: '#3DD6C6' },
  embed_sent: { name: 'Wysłanie embeda', category: 'server', color: '#F472B6' },
};

export const DEFAULT_GAME_CONFIGS = {
  jamnik: {
    enabled: true,
    channelId: null,
    errorMessage: '❌ {user}, słowo musi zaczynać się na literę **{letter}** i być jednym słowem. Ostatnie słowo: **{lastWord}**.',
    moderatorBypass: true,
    errorDeleteSeconds: 8,
    minLength: 2,
    allowRepeatedWords: false,
  },
  skojarzenia: {
    enabled: true,
    channelId: null,
    mode: 'manual',
    errorMessage: '❌ {user}, to słowo już padło albo nie jest jednym słowem. Ostatnie słowo: **{lastWord}**.',
    unrelatedMessage: '❌ {user}, to skojarzenie nie pasuje do **{lastWord}**. Spróbuj ponownie.',
    moderatorBypass: true,
    errorDeleteSeconds: 8,
    aiMinConfidence: 0.9,
  },
  liczenie: {
    enabled: true,
    channelId: null,
    preventSameUserTwice: true,
    errorMessage: '❌ {user}, następna liczba to **{expected}**.',
    moderatorBypass: true,
    errorDeleteSeconds: 8,
    milestones: [10, 25, 50, 100, 250, 500, 1000],
  },
  dokoncz: {
    enabled: true,
    channelId: null,
    responseTimeSeconds: 180,
    autoNext: true,
    autoNextDelaySeconds: 8,
    errorMessage: '❌ {user}, to nie jest poprawne dokończenie. Spróbuj jeszcze raz.',
    successMessage: '✅ Dokończenie **{user}** zostało zaliczone!',
    timeoutMessage: '⏰ Czas minął. Runda zakończona.',
    moderatorBypass: true,
    errorDeleteSeconds: 8,
  },
};

export const DEFAULT_SETTINGS = {
  moderation: {
    modRoles: [],
    adminRoles: [],
    defaultTimeoutMinutes: 60,
    warnExpiryDays: 0,
    defaultBanDeleteDays: 0,
    dmOnPunishment: true,
    saveAllActions: true,
    logChannels: {
      moderation: null,
      messages: null,
      members: null,
      roles: null,
      invites: null,
      games: null,
      server: null,
    },
  },
  leveling: {
    xpEnabled: true,
    xpMin: 15,
    xpMax: 25,
    cooldownSeconds: 60,
    antiSpamMinLength: 4,
    antiSpamDuplicateWindowSeconds: 30,
    antiSpamMaxDuplicates: 1,
    thresholds: [...LEVEL_THRESHOLDS],
    excludedChannels: [],
    excludedCategories: [],
    excludedRoles: [],
    voiceEnabled: true,
    voiceXp: 10,
    voiceIntervalSeconds: 60,
    voiceMinUsers: 2,
    voiceIgnoreMuted: false,
    voiceIgnoreDeafened: false,
    voiceExcludedChannels: [],
    voiceExcludedCategories: [],
    announce: true,
    announceChannelId: null,
    announceTemplate: '🎉 {mention} wchodzi na poziom **{level}** — ranga **{rank}**! Następny próg: **{nextXp} XP**.',
    announceCard: true,
    dmEnabled: false,
    dmTemplate: '🎉 Awans na **STREFA ROCKSTAR**! Poziom **{level}** — ranga **{rank}**. Łącznie masz **{xp} XP**.',
    autoAssignRoles: true,
    eventAnnounceChannelId: null,
    eventEndAnnounce: true,
    stackRewards: true,
    base: 100,
    exponent: 1.5,
  },
  welcome: {
    enabled: true,
    channelId: null,
    content: '',
    embed: {
      title: 'Witaj, {username}!',
      description: 'Wpadłeś do **California Records** — miejsca, w którym zachodnie wybrzeże spotyka polski rap.\n\nRozgość się, poznaj ekipę i złap pierwsze XP. Miłego grania! 🎶',
      color: '#F5B642',
      image: '',
      thumbnail: '{avatar}',
      footer: 'California Records • {memberCount} osób w ekipie',
    },
    deleteAfterSeconds: 0,
    leave: {
      enabled: true,
      channelId: null,
      content: '',
      embed: {
        title: 'Do zobaczenia, {username}',
        description: '{username} opuszcza serwer. Trzymaj się i wracaj, gdy zatęsknisz za kalifornijskim klimatem.',
        color: '#8B8E99',
        image: '',
        thumbnail: '',
        footer: 'California Records • zostało {memberCount} osób',
      },
    },
    autoRoles: [],
  },
  bot: {
    status: 'online',
    activities: [{ type: 'Listening', text: 'California Records' }],
    rotationIntervalSeconds: 30,
    modules: {
      moderation: true,
      leveling: true,
      activity: true,
      invites: true,
      logs: true,
      welcome: true,
      games: true,
      embeds: true,
    },
  },
  games: DEFAULT_GAME_CONFIGS,
  suggestions: {
    enabled: true,
    channelId: null,
    deleteOriginal: true,
    color: '#F5B642',
  },
};

export const WELCOME_PRESETS = [
  {
    id: 'classic',
    name: 'Klasyczne powitanie',
    description: 'Uniwersalny tekst powitalny w klimacie California Records.',
    embed: {
      title: 'Witaj, {username}!',
      description: 'Wpadłeś do **California Records** — miejsca, w którym zachodnie wybrzeże spotyka polski rap.\n\nRozgość się, poznaj ekipę i złap pierwsze XP. Miłego grania! 🎶',
      color: '#F5B642',
      image: '',
      thumbnail: '{avatar}',
      footer: 'California Records • {memberCount} osób w ekipie',
    },
  },
  {
    id: 'california-love',
    name: 'California Love',
    description: 'Ciepłe, letnie powitanie inspirowane tytułem singla i EP „California Love”.',
    embed: {
      title: 'California Love wita, {username}!',
      description: 'Od dziś jesteś częścią kalifornijskiej ekipy. Sprawdź kanały, przywitaj się w rozmowach i zostań na dłużej. ☀️',
      color: '#F0506E',
      image: '',
      thumbnail: '{avatar}',
      footer: 'California Records • {memberCount} osób w ekipie',
    },
  },
  {
    id: 'rockst4r',
    name: 'ROCKST4R',
    description: 'Energiczne powitanie inspirowane albumem „ROCKST4R” White’a 2115.',
    embed: {
      title: '{username} wchodzi na scenę!',
      description: 'Backstage pełny, publika gotowa. Rozpocznij swoją historię na California Records i zbieraj XP jak prawdziwy headliner. 🎸',
      color: '#FACC15',
      image: '',
      thumbnail: '{avatar}',
      footer: 'California Records • {memberCount} osób w ekipie',
    },
  },
  {
    id: 'west-coast',
    name: 'West Coast',
    description: 'Klimatyczny tekst z motywem zachodniego wybrzeża.',
    embed: {
      title: 'Zachodnie wybrzeże mówi: witaj, {username}!',
      description: 'Nowy rozdział zaczyna się dzisiaj. Złap miejsce przy ogniu, włącz ulubiony numer i poznaj ludzi z ekipy. 🌴',
      color: '#3DD6C6',
      image: '',
      thumbnail: '{avatar}',
      footer: 'California Records • {memberCount} osób w ekipie',
    },
  },
];

export const RANK_PRESETS = [
  {
    id: 'california-records',
    name: 'California Records — droga przez wybrzeże',
    description: 'Uniwersalny zestaw społeczności. Zaczynasz jako słuchacz i pniesz się aż do Californiarki.',
    inspiration: 'Nazwa wytwórni, tytuł EP „California Love” oraz określenia „Californiaż” i „Californiarka” obecne w sociale wytwórni.',
    ranks: [
      { name: 'Słuchacz', color: '#94A3B8', xp_required: 100, description: 'Pierwszy krok w ekipie California Records.' },
      { name: 'Kalifornijczyk', color: '#3DD6C6', xp_required: 500, description: 'Wiesz już, gdzie parkować przy Pacific Coast Highway.' },
      { name: 'Złote Wybrzeże', color: '#F5B642', xp_required: 1200, description: 'Złoto zachodzącego słońca i stała obecność w rozmowach.' },
      { name: 'West Coast', color: '#FB923C', xp_required: 2500, description: 'Klimat zachodniego wybrzeża stał się Twoim drugim domem.' },
      { name: 'California Love', color: '#F0506E', xp_required: 5000, description: 'Tytuł inspirowany singlem „California Love”.' },
      { name: 'Californiaż', color: '#E63946', xp_required: 9000, description: 'Charakter, dystans i rozpoznawalność w społeczności.' },
      { name: 'Californiarka', color: '#FFD166', xp_required: 15000, description: 'Najwyższy próg presetu. Ikona kalifornijskiego klimatu.' },
    ],
  },
  {
    id: 'artysci',
    name: 'Ekipa artystów California Records',
    description: 'Rangi nazwane pseudonimami artystów związanych z California Records. Inspiracja, nie oficjalna przynależność.',
    inspiration: 'White 2115, Palar i VVSimon — artyści wspólnego wydawnictwa „California Love EP” (2026). „Katalog Lokalny” to nazwa cyklu wydawniczego widoczna w komunikacji wytwórni.',
    ranks: [
      { name: 'Katalog Lokalny', color: '#94A3B8', xp_required: 100, description: 'Wchodzisz do katalogu społeczności.' },
      { name: 'White 2115', color: '#F5B642', xp_required: 1500, description: 'Ranga inspirowana twórczością White’a 2115, gospodarza California Records.' },
      { name: 'Palar', color: '#3DD6C6', xp_required: 3500, description: 'Ranga inspirowana twórczością Palara, artysty California Records.' },
      { name: 'VVSimon', color: '#A78BFA', xp_required: 6500, description: 'Ranga inspirowana twórczością VVSimona, artysty i producenta California Records.' },
      { name: 'Ekipa California Records', color: '#E63946', xp_required: 12000, description: 'Ścisła czołówka społeczności.' },
    ],
  },
  {
    id: 'rockst4r',
    name: 'ROCKST4R — od backstage’u do headlinera',
    description: 'Zestaw inspirowany albumem White’a 2115 „ROCKST4R” (2025) i językiem koncertowym.',
    inspiration: 'Album „ROCKST4R” White’a 2115, wydany w 2025 roku (Sony Music Polska).',
    ranks: [
      { name: 'Backstage', color: '#94A3B8', xp_required: 100, description: 'Jesteś za kulisami. Zaraz wyjdziesz na scenę.' },
      { name: 'Demo', color: '#A78BFA', xp_required: 400, description: 'Pierwsze nagrania i pierwsze kroki.' },
      { name: 'Setlista', color: '#F472B6', xp_required: 1000, description: 'Twoje działania są już zaplanowane.' },
      { name: 'Refren', color: '#FB923C', xp_required: 2200, description: 'Kawałek, który wszyscy zapamiętują.' },
      { name: 'Gościnny występ', color: '#FACC15', xp_required: 4500, description: 'Wchodzisz i zmieniasz energię rozmowy.' },
      { name: 'Headliner', color: '#F5B642', xp_required: 9000, description: 'Główna gwiazda wieczoru.' },
      { name: 'ROCKST4R', color: '#E63946', xp_required: 16000, description: 'Najwyższy próg presetu.' },
    ],
  },
  {
    id: 'milanowek-malibu',
    name: 'Milanówek → Malibu',
    description: 'Podróż od Polski po Kalifornię. Dobre dla społeczności, która lubi geograficzny klimat.',
    inspiration: 'Milanówek to rodzinne miasto White’a 2115. Kalifornia, Malibu i zachodnie wybrzeże to motywy przewodnie EP „California Love” i działalności California Records.',
    ranks: [
      { name: 'Milanówek', color: '#94A3B8', xp_required: 100, description: 'Tu wszystko się zaczyna.' },
      { name: 'Lot przez Atlantyk', color: '#60A5FA', xp_required: 500, description: 'Kierunek: zachodnie wybrzeże.' },
      { name: 'Pacific Coast', color: '#3DD6C6', xp_required: 1500, description: 'Droga biegnie skrajem oceanu.' },
      { name: 'Malibu', color: '#F5B642', xp_required: 3500, description: 'Słońce, plaża i dobra muzyka.' },
      { name: 'Venice Beach', color: '#FB923C', xp_required: 6500, description: 'Energia tłumu i swobodny styl.' },
      { name: 'Sunset Boulevard', color: '#F0506E', xp_required: 10000, description: 'Zmierzch nad miastem należy do Ciebie.' },
      { name: 'California Dream', color: '#E63946', xp_required: 16000, description: 'Marzenie stało się codziennością.' },
    ],
  },
  {
    id: 'spolecznosc',
    name: 'Społeczność i klimat California',
    description: 'Rangi skupione na samej społeczności, bez pseudonimów artystów.',
    inspiration: 'Klimat społeczności California Records: wspólne rozmowy, luźny letni nastrój i określenia typowe dla polskiej sceny.',
    ranks: [
      { name: 'Nowy w ekipie', color: '#94A3B8', xp_required: 100, description: 'Pierwsze „siema” za Tobą.' },
      { name: 'Stały bywalec', color: '#3DD6C6', xp_required: 700, description: 'Znasz już większość nicków.' },
      { name: 'Ekipa 2115', color: '#F5B642', xp_required: 2115, description: 'Próg z przymrużeniem oka dla stałych graczy.' },
      { name: 'Serce społeczności', color: '#F472B6', xp_required: 5000, description: 'Ludzie wracają do rozmów dzięki Tobie.' },
      { name: 'Legenda California', color: '#FB923C', xp_required: 10000, description: 'Twój wkład widać na każdym kroku.' },
      { name: 'Ikona West Coast', color: '#E63946', xp_required: 18000, description: 'Najwyższy próg presetu.' },
    ],
  },
];

export const DEFAULT_DOKONCZ_PROMPTS = [
  { prompt: 'Nad miastem zapadał powoli zmierzch, a światła...', expected: ['rozświetlały kolejne ulice', 'zaczęły odbijać się w szybach'] },
  { prompt: 'Wystarczył jeden akord gitary i...', expected: ['cała sala zaczęła śpiewać', 'wszyscy zapomnieli o czasie'] },
  { prompt: 'Na końcu drogi stał stary...', expected: ['znak z napisem California', 'autobus bez rozkładu'] },
  { prompt: 'Kawa na stole stygła, gdy...', expected: ['za oknem zaczęło się lato', 'w radiu zagrali nasz ulubiony numer'] },
  { prompt: 'Nie potrzebowaliśmy wiele do szczęścia — wystarczył...', expected: ['zachód słońca i dobre towarzystwo', 'głośnik i wolny wieczór'] },
];

export const DEFAULT_DM_TEMPLATE = 'Otrzymujesz karę **{action}** na serwerze **{server}**.\nPowód: {reason}\nCzas: {duration}';
