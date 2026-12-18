FROM oven/bun:1

WORKDIR /app

ENV NODE_ENV=production \
    TZ=Europe/Warsaw \
    DATABASE_PATH=/app/data/bot.sqlite \
    BACKUP_DIR=/app/data/backups \
    LOG_DIR=/app/logs

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY src ./src
COPY public ./public

RUN mkdir -p /app/data /app/logs && chown -R bun:bun /app/data /app/logs

USER bun

EXPOSE 3000 3001

CMD ["bun", "run", "src/bot/main.js"]
