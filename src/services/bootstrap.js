import { DEFAULT_DOKONCZ_PROMPTS } from '../lib/defaults.js';
import { LEVEL_RANKS, LEVEL_THRESHOLDS } from '../lib/leveling.js';

/** Jednorazowo dodaje autorskie prompty gry „Dokończ tekst” dla nowej bazy. */
export function seedDefaults(store, guildId) {
  if (!guildId) return;
  const key = `dokoncz_default_seeded:${guildId}`;
  if (!store.getMeta(key)) {
    const count = store.get("SELECT COUNT(*) AS count FROM game_prompts WHERE guild_id = ? AND game = 'dokoncz'", guildId).count;
    if (count === 0) {
      const ts = Date.now();
      store.transaction(() => {
        for (const prompt of DEFAULT_DOKONCZ_PROMPTS) {
          store.run(
            "INSERT INTO game_prompts (guild_id, game, prompt, expected, active, created_at, updated_at) VALUES (?, 'dokoncz', ?, ?, 1, ?, ?)",
            guildId,
            prompt.prompt,
            JSON.stringify(prompt.expected || []),
            ts,
            ts,
          );
        }
      });
    }
    store.setMeta(key, String(Date.now()));
  }
  seedLevelRanks(store, guildId);
}

/** Zapewnia 30 domyślnych rang poziomów w tabeli level_ranks (nie nadpisuje edycji). */
export function seedLevelRanks(store, guildId) {
  const ts = Date.now();
  const insert = store.db.query(
    'INSERT OR IGNORE INTO level_ranks (guild_id, level, name, color, icon, role_id, xp_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)',
  );
  store.transaction(() => {
    for (const def of LEVEL_RANKS) {
      insert.run(guildId, def.level, def.name, def.color, def.icon, LEVEL_THRESHOLDS[def.level - 1] ?? 0, ts, ts);
    }
  });
}
