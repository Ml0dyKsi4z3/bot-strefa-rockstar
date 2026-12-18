import { createLogger } from '../logger.js';
import { isSnowflake } from '../lib/util.js';

const log = createLogger('invites');

export function snapshotInvites(invites) {
  const out = {};
  for (const invite of invites.values ? invites.values() : invites) {
    if (!invite || !invite.code) continue;
    const inviter = invite.inviter || null;
    out[invite.code] = {
      code: invite.code,
      uses: Number(invite.uses) || 0,
      inviterId: inviter?.id || null,
      inviterTag: inviter?.username || inviter?.tag || '',
      channelId: invite.channelId || invite.channel?.id || null,
      maxUses: Number(invite.maxUses) || 0,
      maxAge: Number(invite.maxAge) || 0,
      temporary: invite.temporary ? 1 : 0,
      createdAt: invite.createdTimestamp || null,
    };
  }
  return out;
}

/**
 * Dopasowuje partię dołączeń do różnic w licznikach użyć zaproszeń.
 *
 * Discord nie wysyła informacji, którego zaproszenia użył nowy członek.
 * Algorytm celowo jest konserwatywny:
 *  - jeden kod z przyrostem użyć -> wszystkie dołączenia z partii pochodzą z tego kodu,
 *  - kilka kodów z przyrostem -> nie da się wiarygodnie przypisać dołączeń, więc wszystkie są "nieznane",
 *  - sam przyrost linku vanity -> źródło "vanity" bez konkretnego zapraszającego,
 *  - brak przyrostu -> "nieznane".
 */
export function resolveInviteBatch({ before, after, joins, vanityBefore = 0, vanityAfter = 0, vanityCode = null }) {
  const assignments = [];
  const deltas = [];
  for (const [code, next] of Object.entries(after)) {
    const prev = before[code];
    const delta = (Number(next.uses) || 0) - (prev ? Number(prev.uses) || 0 : 0);
    if (delta > 0) deltas.push({ code, delta, ...next });
  }
  const regularUses = deltas.reduce((sum, item) => sum + item.delta, 0);
  const vanityDelta = Math.max(0, (Number(vanityAfter) || 0) - (Number(vanityBefore) || 0));

  const unknown = (join, reason) =>
    assignments.push({
      userId: join.userId,
      inviteCode: null,
      inviterId: null,
      inviterTag: null,
      source: 'unknown',
      isUnknown: 1,
      reason,
    });

  if (joins.length === 0) return { assignments, deltas, regularUses, vanityDelta };

  if (deltas.length === 1 && vanityDelta === 0) {
    const only = deltas[0];
    if (regularUses >= joins.length) {
      for (const join of joins) {
        assignments.push({
          userId: join.userId,
          inviteCode: only.code,
          inviterId: only.inviterId || null,
          inviterTag: only.inviterTag || null,
          source: only.inviterId ? 'invite' : 'unknown',
          isUnknown: only.inviterId ? 0 : 1,
          reason: only.inviterId ? 'unique_delta' : 'invite_without_creator',
        });
      }
      return { assignments, deltas, regularUses, vanityDelta };
    }
    for (const join of joins) unknown(join, 'delta_smaller_than_joins');
    return { assignments, deltas, regularUses, vanityDelta };
  }

  if (deltas.length === 0 && vanityDelta > 0 && vanityCode) {
    if (vanityDelta >= joins.length) {
      for (const join of joins) {
        assignments.push({
          userId: join.userId,
          inviteCode: vanityCode,
          inviterId: null,
          inviterTag: null,
          source: 'vanity',
          isUnknown: 0,
          reason: 'vanity_delta',
        });
      }
    } else {
      for (const join of joins) unknown(join, 'vanity_delta_smaller_than_joins');
    }
    return { assignments, deltas, regularUses, vanityDelta };
  }

  const reason = deltas.length > 1 ? 'multiple_invite_deltas' : deltas.length === 0 ? 'no_invite_delta' : 'invite_and_vanity_delta';
  for (const join of joins) unknown(join, reason);
  return { assignments, deltas, regularUses, vanityDelta };
}

export class InviteTracker {
  constructor({ client, store, settings, logs, guildId, settleMs = 1200 }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
    this.settleMs = settleMs;
    this.cache = {};
    this.vanity = { code: null, uses: 0 };
    this.pending = [];
    this.timer = null;
    this.flushing = false;
    this.lastError = null;
    this.lastSyncAt = null;
  }

  guild() {
    return this.client?.guilds?.cache?.get(this.guildId) || null;
  }

  async fetchInvites(guild) {
    const collection = await guild.invites.fetch();
    return snapshotInvites(collection);
  }

  async fetchVanity(guild) {
    const fallbackCode = guild.vanityURLCode || null;
    if (!fallbackCode) return { code: null, uses: 0 };
    try {
      const data = await guild.fetchVanityData();
      return { code: data?.code || fallbackCode, uses: Number(data?.uses) || 0 };
    } catch {
      return { code: fallbackCode, uses: null };
    }
  }

  async sync() {
    const guild = this.guild();
    if (!guild) throw new Error('Bot nie jest połączony z serwerem.');
    try {
      const [after, vanity] = await Promise.all([this.fetchInvites(guild), this.fetchVanity(guild)]);
      this.cache = after;
      if (vanity.uses !== null) this.vanity = vanity;
      this.lastSyncAt = Date.now();
      this.lastError = null;
      this.persistInvites(after);
      return { count: Object.keys(after).length, vanity: this.vanity };
    } catch (error) {
      this.lastError = error.message;
      throw new Error(`Nie udało się pobrać zaproszeń. Bot potrzebuje uprawnienia „Zarządzanie serwerem”: ${error.message}`);
    }
  }

  persistInvites(snapshot) {
    const ts = Date.now();
    this.store.transaction(() => {
      for (const invite of Object.values(snapshot)) {
        this.store.run(
          `INSERT INTO invites (guild_id, code, inviter_id, inviter_tag, channel_id, uses, max_uses, max_age, temporary, created_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(guild_id, code) DO UPDATE SET
             inviter_id = excluded.inviter_id, inviter_tag = excluded.inviter_tag, channel_id = excluded.channel_id,
             uses = excluded.uses, max_uses = excluded.max_uses, max_age = excluded.max_age,
             temporary = excluded.temporary, last_seen_at = excluded.last_seen_at`,
          this.guildId,
          invite.code,
          invite.inviterId,
          invite.inviterTag || '',
          invite.channelId,
          invite.uses,
          invite.maxUses,
          invite.maxAge,
          invite.temporary,
          invite.createdAt,
          ts,
        );
      }
    });
  }

  handleInviteCreate(invite) {
    const snap = snapshotInvites([invite])[invite.code];
    if (!snap) return;
    this.cache[invite.code] = snap;
    this.persistInvites({ [invite.code]: snap });
    if (this.settings.get('bot').modules.invites) {
      this.logs.log({
        type: 'invite_create',
        actorId: snap.inviterId,
        actorTag: snap.inviterTag || 'nieznany',
        channelId: snap.channelId,
        summary: `Utworzono zaproszenie discord.gg/${invite.code}${snap.inviterTag ? ` (${snap.inviterTag})` : ''}`,
        details: { Kod: invite.code, Twórca: snap.inviterTag || snap.inviterId || 'nieznany', Kanał: snap.channelId ? `<#${snap.channelId}>` : 'brak' },
      });
    }
  }

  handleInviteDelete(invite) {
    const code = invite?.code;
    if (!code) return;
    const previous = this.cache[code];
    delete this.cache[code];
    this.store.run('DELETE FROM invites WHERE guild_id = ? AND code = ?', this.guildId, code);
    if (this.settings.get('bot').modules.invites) {
      this.logs.log({
        type: 'invite_delete',
        actorId: previous?.inviterId || null,
        actorTag: previous?.inviterTag || 'nieznany',
        channelId: invite.channelId || previous?.channelId || null,
        summary: `Usunięto zaproszenie discord.gg/${code}`,
        details: { Kod: code, Użycia: String(previous?.uses ?? invite.uses ?? 0) },
      });
    }
  }

  handleMemberJoin(member) {
    if (!this.settings.get('bot').modules.invites) return;
    this.pending.push({
      userId: member.id,
      userTag: member.user?.username || member.id,
      joinedAt: Date.now(),
    });
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush().catch((error) => log.error('Błąd przetwarzania zaproszeń', error));
      }, this.settleMs);
    }
  }

  async flush() {
    if (this.flushing) {
      if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.flush().catch((error) => log.error('Błąd przetwarzania zaproszeń', error));
        }, this.settleMs);
      }
      return;
    }
    if (this.pending.length === 0) return;
    this.flushing = true;
    const joins = this.pending.splice(0, this.pending.length);
    try {
      const guild = this.guild();
      if (!guild) {
        this.recordAssignments(joins, joins.map((j) => ({ userId: j.userId, inviteCode: null, inviterId: null, source: 'unknown', isUnknown: 1, reason: 'bot_offline' })));
        return;
      }
      let after = null;
      let vanity = null;
      let lastError = null;
      for (let attempt = 0; attempt < 2 && !after; attempt += 1) {
        try {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 900));
          [after, vanity] = await Promise.all([this.fetchInvites(guild), this.fetchVanity(guild)]);
        } catch (error) {
          lastError = error;
        }
      }
      if (!after) {
        this.lastError = lastError?.message || 'Nie udało się pobrać listy zaproszeń.';
        log.warn('Nie można ustalić zaproszenia dla dołączenia', { error: this.lastError });
        this.recordAssignments(joins, joins.map((j) => ({ userId: j.userId, inviteCode: null, inviterId: null, source: 'unknown', isUnknown: 1, reason: 'fetch_failed' })));
        return;
      }
      const vanityBefore = this.vanity.uses || 0;
      const vanityAfter = vanity.uses === null ? vanityBefore : vanity.uses;
      const result = resolveInviteBatch({
        before: this.cache,
        after,
        joins,
        vanityBefore,
        vanityAfter,
        vanityCode: vanity.code || guild.vanityURLCode || null,
      });
      this.cache = after;
      if (vanity.uses !== null) this.vanity = vanity;
      this.lastSyncAt = Date.now();
      this.lastError = null;
      this.persistInvites(after);
      this.recordAssignments(joins, result.assignments, result.deltas);
    } finally {
      this.flushing = false;
      if (this.pending.length > 0 && !this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.flush().catch((error) => log.error('Błąd przetwarzania zaproszeń', error));
        }, this.settleMs);
      }
    }
  }

  recordAssignments(joins, assignments, deltas = []) {
    const byUser = new Map(joins.map((j) => [j.userId, j]));
    this.store.transaction(() => {
      for (const assignment of assignments) {
        const join = byUser.get(assignment.userId) || { userTag: assignment.userId, joinedAt: Date.now() };
        this.store.run(
          `INSERT INTO invite_joins (guild_id, user_id, inviter_id, invite_code, source, is_unknown, joined_at, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          this.guildId,
          assignment.userId,
          assignment.inviterId || null,
          assignment.inviteCode || 'unknown',
          assignment.source || 'unknown',
          assignment.isUnknown ? 1 : 0,
          join.joinedAt,
        );
      }
    });
    if (!this.settings.get('bot').modules.logs) return;
    for (const assignment of assignments) {
      const join = byUser.get(assignment.userId);
      if (assignment.source === 'invite' && assignment.inviterId) {
        this.logs.log({
          type: 'invite_join',
          actorId: assignment.inviterId,
          actorTag: assignment.inviterTag || assignment.inviterId,
          targetId: assignment.userId,
          targetTag: join?.userTag || assignment.userId,
          summary: `${join?.userTag || assignment.userId} dołączył przez discord.gg/${assignment.inviteCode} (zaproszenie: ${assignment.inviterTag || assignment.inviterId})`,
          details: { Kod: assignment.inviteCode, Zapraszający: assignment.inviterTag || assignment.inviterId },
        });
      } else if (assignment.source === 'vanity') {
        this.logs.log({
          type: 'invite_join',
          targetId: assignment.userId,
          targetTag: join?.userTag || assignment.userId,
          summary: `${join?.userTag || assignment.userId} dołączył przez link vanity discord.gg/${assignment.inviteCode}`,
          details: { Kod: assignment.inviteCode, Źródło: 'Link vanity — brak konkretnego zapraszającego' },
        });
      } else {
        this.logs.log({
          type: 'invite_join',
          targetId: assignment.userId,
          targetTag: join?.userTag || assignment.userId,
          summary: `${join?.userTag || assignment.userId} dołączył, ale nie dało się wiarygodnie ustalić zaproszenia`,
          details: { Źródło: 'Nieznane', Powód: assignment.reason || 'brak danych', WykryteZmiany: deltas.map((d) => `discord.gg/${d.code}: +${d.delta}`).join(', ') || 'brak' },
        });
      }
    }
  }

  status() {
    return {
      trackedCodes: Object.keys(this.cache).length,
      vanity: this.vanity,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      pending: this.pending.length,
    };
  }
}

export function inviteUrl(code) {
  return code && code !== 'unknown' ? `discord.gg/${code}` : null;
}

export { isSnowflake };
