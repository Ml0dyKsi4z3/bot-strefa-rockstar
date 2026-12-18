import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { LEVEL_RANKS } from '../lib/leveling.js';

let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  fontsReady = true;
  try {
    const dir = path.join(process.cwd(), 'node_modules', '@fontsource', 'inter', 'files');
    if (fs.existsSync(dir)) {
      for (const [file, alias] of [
        ['inter-latin-400-normal.woff', 'Inter'],
        ['inter-latin-600-normal.woff', 'Inter'],
        ['inter-latin-800-normal.woff', 'Inter'],
      ]) {
        const p = path.join(dir, file);
        if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, alias);
      }
    }
  } catch {
    // Brak pliku czcionki — użyj czcionki systemowej.
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fmt(n) {
  return new Intl.NumberFormat('pl-PL').format(Math.round(Number(n) || 0));
}

function fmtVoice(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} godz. ${m} min`;
  return `${m} min ${s % 60} s`;
}

/**
 * Generuje kartę poziomu PNG (900x320) dla użytkownika.
 * Zwraca Buffer PNG.
 */
export async function generateLevelCard({ user, rankNumber, rank, progress, leaderboardTotal = null }) {
  registerFonts();
  const W = 900;
  const H = 320;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const accent = /^#[0-9a-fA-F]{6}$/.test(rank?.color || '') ? rank.color : '#F5B642';
  const level = Math.max(1, Number(user.level) || 1);
  const xp = Math.max(0, Number(user.xp) || 0);

  // Tło
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#141821');
  bg.addColorStop(0.55, '#0e1118');
  bg.addColorStop(1, '#1a1420');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Poświaty akcentowe
  const glow = ctx.createRadialGradient(W - 80, -60, 10, W - 80, -60, 360);
  glow.addColorStop(0, `${accent}55`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const glow2 = ctx.createRadialGradient(60, H + 40, 10, 60, H + 40, 300);
  glow2.addColorStop(0, '#F0506E33');
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Ramka
  ctx.strokeStyle = `${accent}55`;
  ctx.lineWidth = 2;
  roundRect(ctx, 1, 1, W - 2, H - 2, 28);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  roundRect(ctx, 10, 10, W - 20, H - 20, 22);
  ctx.stroke();

  // Nagłówek
  ctx.fillStyle = '#F5B642';
  ctx.font = '800 14px Inter, sans-serif';
  ctx.fillText('STREFA ROCKSTAR', 342, 46);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = '600 12px Inter, sans-serif';
  ctx.fillText('KARTA POZIOMU', 342 + 150, 46);

  // Avatar
  const avatarSize = 118;
  const ax = 52;
  const ay = 76;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = '#1f2430';
  ctx.fill();
  ctx.clip();
  try {
    const url = user.avatarUrl || user.avatar || null;
    if (url) {
      const img = await loadImage(url);
      ctx.drawImage(img, ax, ay, avatarSize, avatarSize);
    }
  } catch {
    // Brak avatara — zostaje inicjał.
  }
  ctx.restore();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2 + 2, 0, Math.PI * 2);
  ctx.stroke();
  const displayName = String(user.displayName || user.display_name || user.username || 'Gracz');
  if (!user.avatarUrl && !user.avatar) {
    ctx.fillStyle = accent;
    ctx.font = '800 44px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText([...displayName][0]?.toUpperCase() || '?', ax + avatarSize / 2, ay + avatarSize / 2 + 15);
    ctx.textAlign = 'left';
  }

  // Nick
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Inter, sans-serif';
  const shortName = displayName.length > 22 ? `${displayName.slice(0, 21)}…` : displayName;
  ctx.fillText(shortName, 342, 104);

  // Ranga
  const rankName = rank?.name || LEVEL_RANKS[level - 1]?.name || `Poziom ${level}`;
  ctx.fillStyle = accent;
  ctx.font = '700 17px Inter, sans-serif';
  ctx.fillText(`${rank?.icon || ''} ${rankName}`.trim(), 342, 134);

  // Poziom po prawej + pozycja
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '600 11px Inter, sans-serif';
  ctx.fillText('POZIOM', W - 40, 68);
  ctx.fillStyle = accent;
  ctx.font = '800 54px Inter, sans-serif';
  ctx.fillText(String(level), W - 40, 118);
  if (rankNumber) {
    ctx.fillStyle = '#cfd4e0';
    ctx.font = '600 13px Inter, sans-serif';
    ctx.fillText(`#${rankNumber}${leaderboardTotal ? ` z ${leaderboardTotal}` : ''} w rankingu`, W - 40, 142);
  }
  ctx.textAlign = 'left';

  // Pasek postępu
  const barX = 342;
  const barY = 176;
  const barW = W - barX - 42;
  const barH = 20;
  roundRect(ctx, barX, barY, barW, barH, 10);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  const pct = progress?.maxLevel ? 100 : Math.max(0, Math.min(100, Number(progress?.percent) || 0));
  if (pct > 0) {
    roundRect(ctx, barX, barY, Math.max(barH, (barW * pct) / 100), barH, 10);
    const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fill.addColorStop(0, accent);
    fill.addColorStop(1, '#F0506E');
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px Inter, sans-serif';
  const xpInLevel = Number(progress?.intoLevel) || 0;
  const needSpan = Math.max(1, (Number(progress?.nextLevelXp) || 0) - (Number(progress?.currentLevelXp) || 0));
  ctx.fillText(
    progress?.maxLevel
      ? 'Maksymalny poziom osiągnięty'
      : `${fmt(xpInLevel)} / ${fmt(needSpan)} XP do poziomu ${level + 1} (${pct}%)`,
    barX,
    barY + barH + 22,
  );

  // Statystyki
  const stats = [
    ['ŁĄCZNE XP', `${fmt(xp)} XP`],
    ['WIADOMOŚCI', fmt(user.message_count)],
    ['CZAS NA VC', fmtVoice(user.voice_seconds)],
    ['XP Z CZATU', fmt(user.message_xp)],
    ['XP Z VC', fmt(user.voice_xp)],
  ];
  const statY = 256;
  const cellW = (barW + 42) / stats.length;
  stats.forEach(([label, value], i) => {
    const x = barX + i * cellW;
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = '600 10px Inter, sans-serif';
    ctx.fillText(label, x, statY);
    ctx.fillStyle = '#F2F4F8';
    ctx.font = '700 14px Inter, sans-serif';
    ctx.fillText(String(value), x, statY + 22);
  });

  return canvas.toBuffer('image/png');
}
