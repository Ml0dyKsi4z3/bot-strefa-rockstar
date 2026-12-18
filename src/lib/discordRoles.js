// Katalog uprawnień ról Discord dostępnych w panelu.
// Wartości bitowe są zgodne z PermissionsBitField z discord.js.

export const DISCORD_PERMISSIONS = [
  { key: 'ViewChannel', group: 'Kanały tekstowe', label: 'Wyświetlanie kanałów', desc: 'Pozwala widzieć kanały na serwerze.', bit: '1024' },
  { key: 'SendMessages', group: 'Kanały tekstowe', label: 'Wysyłanie wiadomości', desc: 'Pozwala pisać na kanałach tekstowych.', bit: '2048' },
  { key: 'SendMessagesInThreads', group: 'Kanały tekstowe', label: 'Wysyłanie na wątkach', desc: 'Pozwala pisać w wątkach.', bit: '274877906944' },
  { key: 'EmbedLinks', group: 'Kanały tekstowe', label: 'Linki i podgląd', desc: 'Pozwala wysyłać linki z podglądem.', bit: '16384' },
  { key: 'AttachFiles', group: 'Kanały tekstowe', label: 'Załączniki', desc: 'Pozwala dodawać pliki i obrazy.', bit: '32768' },
  { key: 'AddReactions', group: 'Kanały tekstowe', label: 'Reakcje', desc: 'Pozwala dodawać reakcje.', bit: '64' },
  { key: 'UseExternalEmojis', group: 'Kanały tekstowe', label: 'Zewnętrzne emoji', desc: 'Pozwala używać emoji z innych serwerów.', bit: '262144' },
  { key: 'ReadMessageHistory', group: 'Kanały tekstowe', label: 'Historia wiadomości', desc: 'Pozwala czytać starsze wiadomości.', bit: '65536' },
  { key: 'MentionEveryone', group: 'Kanały tekstowe', label: 'Oznaczanie @everyone', desc: 'Pozwala oznaczać wszystkich i role.', bit: '131072' },
  { key: 'ManageMessages', group: 'Moderacja', label: 'Zarządzanie wiadomościami', desc: 'Pozwala usuwać i przypinać wiadomości.', bit: '8192' },
  { key: 'ManageChannels', group: 'Moderacja', label: 'Zarządzanie kanałami', desc: 'Pozwala tworzyć i edytować kanały.', bit: '16' },
  { key: 'ManageRoles', group: 'Moderacja', label: 'Zarządzanie rolami', desc: 'Pozwala tworzyć i edytować role poniżej swojej najwyższej roli.', bit: '268435456' },
  { key: 'ManageNicknames', group: 'Moderacja', label: 'Zarządzanie nickami', desc: 'Pozwala zmieniać nicki członków.', bit: '134217728' },
  { key: 'ManageWebhooks', group: 'Moderacja', label: 'Zarządzanie webhookami', desc: 'Pozwala tworzyć i usuwać webhooki.', bit: '536870912' },
  { key: 'KickMembers', group: 'Moderacja', label: 'Wyrzucanie (kick)', desc: 'Pozwala wyrzucać członków z serwera.', bit: '2' },
  { key: 'BanMembers', group: 'Moderacja', label: 'Banowanie', desc: 'Pozwala banować członków.', bit: '4' },
  { key: 'ModerateMembers', group: 'Moderacja', label: 'Timeouty', desc: 'Pozwala wyciszać członków (timeout).', bit: '1099511627776' },
  { key: 'CreateInstantInvite', group: 'Kanały głosowe', label: 'Tworzenie zaproszeń', desc: 'Pozwala tworzyć linki zaproszeń.', bit: '1' },
  { key: 'Connect', group: 'Kanały głosowe', label: 'Dołączanie do VC', desc: 'Pozwala wchodzić na kanały głosowe.', bit: '1048576' },
  { key: 'Speak', group: 'Kanały głosowe', label: 'Mówienie', desc: 'Pozwala mówić na kanałach głosowych.', bit: '2097152' },
  { key: 'Stream', group: 'Kanały głosowe', label: 'Transmisja', desc: 'Pozwala udostępniać ekran.', bit: '512' },
  { key: 'MuteMembers', group: 'Kanały głosowe', label: 'Wyciszanie członków', desc: 'Pozwala wyciszać innych na VC.', bit: '4194304' },
  { key: 'DeafenMembers', group: 'Kanały głosowe', label: 'Deafowanie członków', desc: 'Pozwala ogłuszać innych na VC.', bit: '8388608' },
  { key: 'MoveMembers', group: 'Kanały głosowe', label: 'Przenoszenie na VC', desc: 'Pozwala przenosić członków między kanałami głosowymi.', bit: '16777216' },
  { key: 'Administrator', group: 'Zaawansowane', label: 'Administrator', desc: 'Pełny dostęp do wszystkich funkcji serwera. Używaj ostrożnie.', bit: '8' },
];

const BY_KEY = new Map(DISCORD_PERMISSIONS.map((p) => [p.key, p]));

export function normalizeDiscordPermissions(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const key = String(item || '');
    if (BY_KEY.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

/** Zamienia listę kluczy uprawnień na bitfield jako string dziesiętny. */
export function discordPermissionsBitfield(keys) {
  let bits = 0n;
  for (const key of normalizeDiscordPermissions(keys)) {
    bits |= BigInt(BY_KEY.get(key).bit);
  }
  return bits.toString();
}

/** Zwraca klucze uprawnień z bitfieldu roli (string lub bigint). */
export function discordPermissionKeysFromBitfield(bitfield) {
  let bits = 0n;
  try {
    bits = BigInt(String(bitfield ?? '0'));
  } catch {
    bits = 0n;
  }
  const out = [];
  for (const perm of DISCORD_PERMISSIONS) {
    if ((bits & BigInt(perm.bit)) !== 0n) out.push(perm.key);
  }
  return out;
}
