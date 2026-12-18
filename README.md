<div align="center">

# Strefa Rockstar — Discord Bot & Web Panel

**Rozbudowany ekosystem Discord z moderacją, levelingiem, grami i panelem administracyjnym.**  
**A Discord ecosystem featuring moderation, leveling, community games and a web administration panel.**

[![Bun](https://img.shields.io/badge/Bun-1.x-000000?style=for-the-badge&logo=bun)](https://bun.sh/)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?style=for-the-badge&logo=discord)](https://discord.js.org/)
[![Express](https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express)](https://expressjs.com/)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

[🇵🇱 Polski](#-polski) • [🇬🇧 English](#-english)

</div>

---

## 🇵🇱 Polski

### O projekcie

**Strefa Rockstar** to ekosystem składający się z bota Discord oraz osobnego panelu WWW. Bot obsługuje funkcje społecznościowe, gry kanałowe, moderację, zaproszenia i system XP. Panel pozwala administratorom zarządzać użytkownikami, konfiguracją serwera, sprawami moderacyjnymi, rankingami, grami i treściami publikowanymi na Discordzie.

W środowisku Docker bot i panel działają jako dwie osobne usługi, współdzielące bazę danych i katalogi danych.

### Funkcje bota Discord

#### 🛡️ Moderacja i system spraw
- Ostrzeżenia oraz historia ostrzeżeń.
- Timeout i zdjęcie timeoutu.
- Kick, ban, ban czasowy i unban.
- Czyszczenie wiadomości, slowmode, blokowanie i odblokowywanie kanałów.
- Numerowane sprawy moderacyjne, notatki oraz historia użytkowników.
- Rejestrowanie akcji i obsługa wygasających kar.

#### 📈 Leveling i rankingi
- XP za wiadomości tekstowe.
- Śledzenie aktywności na kanałach głosowych i XP za VC zgodnie z ustawionymi warunkami.
- Karty poziomu użytkowników w formacie PNG.
- Rankingi według poziomu, łącznego XP, liczby wiadomości oraz aktywności głosowej.
- Role Discord przyznawane za osiągnięte poziomy.
- Eventy XP z konfigurowanym mnożnikiem, źródłem XP i czasem trwania.

#### 🎮 Gry społecznościowe
- Jamnik — gra słowna oparta na kolejnych słowach.
- Skojarzenia — gra polegająca na podawaniu powiązanych słów.
- Liczenie — wspólne liczenie z kontrolą kolejności.
- Dokończ — gra oparta na uzupełnianiu przygotowanych haseł.
- Osobna konfiguracja gier i kanałów.
- Zapisywanie stanu rozgrywek i historii ruchów.
- Opcjonalna integracja z API zgodnym z OpenAI do oceny skojarzeń.

#### 🔗 Zaproszenia i społeczność
- Śledzenie zaproszeń i źródła dołączeń.
- Obsługa linków vanity.
- Powitania i wiadomości pożegnalne.
- Kanał propozycji z reakcjami głosowania.
- Śledzenie czasu na kanałach głosowych.
- Automatyczna obecność / status bota.

#### 🧩 Wiadomości i embedy
- Tworzenie i wysyłanie embedów.
- Szablony embedów i przyciski.
- Walidacja treści, pól, adresów URL i limitów Discorda.
- Logi zdarzeń serwera i działań administracyjnych.

### Panel administracyjny WWW

Panel udostępnia moduły do zarządzania:

- **Dashboardem** — podsumowanie serwera, aktywności i najważniejszych zdarzeń.
- **Użytkownikami** — wyszukiwanie, profile, statystyki i historia aktywności.
- **Moderacją** — sprawy, kary, notatki i działania moderatorów.
- **Levelingiem** — progi poziomów, XP użytkowników, rankingi, karty PNG, role-nagrody i eventy XP.
- **Grami** — konfiguracja gier, kanałów i zasad działania.
- **Zaproszeniami** — statystyki, podgląd i ponowna synchronizacja.
- **Rolami Discord** — zarządzanie rolami i presetami rang.
- **Embedami** — szablony, edycja, duplikowanie, podgląd i wysyłanie.
- **Ustawieniami serwera** — moderacja, powitania, sugestie, kanały i moduły bota.
- **Kontami administratorów** — konta, role panelu, uprawnienia, sesje i aktywność administracyjna.
- **Logami** — przegląd zdarzeń i działań.

### Konta i bezpieczeństwo panelu

- Logowanie kontem i hasłem.
- Role panelu oraz uprawnienia do poszczególnych modułów.
- Zarządzanie kontami administratorów.
- Zmiana i resetowanie haseł.
- Blokowanie kont i unieważnianie aktywnych sesji.
- Rejestrowanie aktywności administracyjnej.

### Baza danych i kopie zapasowe

- SQLite jako główna baza danych.
- Automatyczne kopie zapasowe według harmonogramu.
- Konfigurowalna liczba przechowywanych kopii.
- Ręczne tworzenie kopii i narzędzie do przywracania bazy.
- Walidacja integralności kopii przed przywróceniem.

### Technologie

- **Bun 1.x** — runtime JavaScript.
- **discord.js 14** — integracja z Discordem.
- **Express 5** — serwer i API panelu WWW.
- **SQLite (bun:sqlite)** — przechowywanie danych.
- **@napi-rs/canvas** — generowanie kart poziomu PNG.
- Docker i Docker Compose.
- Testy wbudowanym runnerem Bun.

### Struktura projektu

```text
src/
  bot/             Bot Discord, zdarzenia, komendy i runtime
  web/             Panel WWW, API, logowanie i konta
  services/        Moderacja, levele, gry, logi i społeczność
  db/              Baza danych i migracje
  lib/             Funkcje pomocnicze, uprawnienia i ustawienia
  scripts/         Backup, restore, rejestracja komend
  config.js        Konfiguracja środowiska
  logger.js        Logowanie aplikacji
public/
  css/             Style panelu
  js/              Frontend panelu
tests/             Testy jednostkowe i funkcjonalne
```

### Wymagania

- Bun 1.x.
- Aplikacja Discord i bot z tokenem.
- ID serwera Discord.
- Włączone intenty wymagane przez bot: Server Members, Guild Messages, Message Content, Guild Moderation i Guild Invites.
- Uprawnienia Discord potrzebne do moderacji, zaproszeń, ról, wiadomości i kanałów.
- Dla panelu: publiczny adres URL; w produkcji zalecane HTTPS.

### Konfiguracja

Skopiuj przykładowy plik środowiskowy:

~~~bash
cp .env.example .env
~~~

Najważniejsze zmienne:

| Zmienna | Znaczenie |
|---|---|
| `DISCORD_TOKEN` | Token bota Discord |
| `DISCORD_CLIENT_ID` | ID aplikacji Discord |
| `DISCORD_GUILD_ID` | ID obsługiwanego serwera |
| `INTERNAL_API_TOKEN` | Sekret komunikacji między botem i panelem |
| `PUBLIC_URL` | Publiczny adres panelu |
| `PANEL_ADMIN_USERNAME` | Login administratora |
| `PANEL_ADMIN_PASSWORD` | Hasło administratora |
| `DATABASE_PATH` | Ścieżka do bazy SQLite |
| `BACKUP_DIR` | Katalog kopii zapasowych |
| `LOG_DIR` | Katalog logów |
| `AI_API_URL`, `AI_API_KEY`, `AI_MODEL` | Opcjonalna konfiguracja AI do gry w skojarzenia |

Pełna lista zmiennych znajduje się w `.env.example`. W środowisku produkcyjnym użyj własnego, losowego `INTERNAL_API_TOKEN`, silnego hasła administratora i adresu `PUBLIC_URL` z HTTPS.

### Instalacja lokalna

1. Zainstaluj zależności:

~~~bash
bun install --frozen-lockfile
~~~

2. Utwórz i uzupełnij plik `.env`.

3. Zarejestruj komendy slash na serwerze:

~~~bash
bun run register
~~~

4. Uruchom bota:

~~~bash
bun run start:bot
~~~

5. W drugim terminalu uruchom panel WWW:

~~~bash
bun run start:web
~~~

Uwaga: polecenie `bun run start` uruchamia samą usługę bota. Panel WWW uruchamia się osobno przez `bun run start:web`.

### Docker Compose

Projekt zawiera konfigurację dwóch usług: `bot` i `panel`. Obie korzystają ze wspólnych wolumenów danych i logów.

~~~bash
docker compose up -d --build
~~~

Podgląd logów:

~~~bash
docker compose logs -f bot panel
~~~

Zatrzymanie usług:

~~~bash
docker compose down
~~~

Przed wystawieniem panelu na publiczny internet skonfiguruj reverse proxy i HTTPS. Domyślne `PANEL_BIND` ogranicza mapowanie portu do localhost.

### Przydatne polecenia

~~~bash
bun run register
bun run backup
bun run restore -- <plik-kopii>
bun run set-admin-password -- <login> <hasło>
bun test
~~~

Przywracanie bazy zastępuje aktualną bazę danych. Przed wykonaniem operacji upewnij się, że posiadasz aktualną kopię.

### Licencja

Projekt jest udostępniany na licencji MIT. Szczegóły znajdują się w pliku [LICENSE](LICENSE).

---

## 🇬🇧 English

### About

**Strefa Rockstar** is an ecosystem consisting of a Discord bot and a separate web administration panel. The bot handles community features, channel-based games, moderation, invites and XP progression. The panel lets administrators manage users, server configuration, moderation cases, leaderboards, games and content published to Discord.

In Docker, the bot and panel run as two separate services and share the database and data directories.

### Discord bot features

#### 🛡️ Moderation and case management
- Warnings and warning history.
- Timeout and timeout removal.
- Kick, ban, temporary ban and unban.
- Message cleanup, slowmode, channel locking and unlocking.
- Numbered moderation cases, notes and user history.
- Action logging and expiring punishments.

#### 📈 Leveling and leaderboards
- XP for text messages.
- Voice-channel activity tracking and VC XP under configured conditions.
- PNG user rank cards.
- Leaderboards by level, total XP, message count and voice activity.
- Discord roles awarded for reaching configured levels.
- XP events with configurable multipliers, XP sources and duration.

#### 🎮 Community games
- Jamnik — a word game based on consecutive words.
- Associations — a game based on related words.
- Counting — a shared counting game with turn validation.
- Finish the phrase — a game based on completing prepared prompts.
- Per-game and per-channel configuration.
- Persistent game state and move history.
- Optional OpenAI-compatible API integration for evaluating associations.

#### 🔗 Invites and community
- Invite tracking and join-source attribution.
- Vanity invite support.
- Welcome and farewell messages.
- Suggestions channel with voting reactions.
- Voice-channel time tracking.
- Automatic bot presence / status management.

#### 🧩 Messages and embeds
- Create and send Discord embeds.
- Embed templates and buttons.
- Validation of content, fields, URLs and Discord limits.
- Server event and administrative action logs.

### Web administration panel

The panel provides modules for managing:

- **Dashboard** — server overview, activity and important events.
- **Users** — search, profiles, statistics and activity history.
- **Moderation** — cases, punishments, notes and moderator actions.
- **Leveling** — level thresholds, user XP, leaderboards, PNG cards, reward roles and XP events.
- **Games** — game configuration, channels and game rules.
- **Invites** — statistics, overview and resynchronization.
- **Discord roles** — role management and rank presets.
- **Embeds** — templates, editing, duplication, preview and sending.
- **Server settings** — moderation, welcome messages, suggestions, channels and bot modules.
- **Administrator accounts** — accounts, panel roles, permissions, sessions and admin activity.
- **Logs** — review of events and actions.

### Accounts and panel security

- Username-and-password login.
- Panel roles and permissions for individual modules.
- Administrator account management.
- Password changes and resets.
- Account disabling and session revocation.
- Administrative activity auditing.

### Database and backups

- SQLite as the primary database.
- Scheduled automatic backups.
- Configurable backup retention.
- Manual backup creation and database restore utility.
- Backup integrity validation before restoration.

### Technology

- **Bun 1.x** — JavaScript runtime.
- **discord.js 14** — Discord integration.
- **Express 5** — web panel server and API.
- **SQLite (bun:sqlite)** — data storage.
- **@napi-rs/canvas** — PNG rank card generation.
- Docker and Docker Compose.
- Bun's built-in test runner.

### Project structure

```text
src/
  bot/             Discord bot, events, commands and runtime
  web/             Web panel, API, authentication and accounts
  services/        Moderation, leveling, games, logs and community
  db/              Database and migrations
  lib/             Helpers, permissions and defaults
  scripts/         Backup, restore and command registration
  config.js        Environment configuration
  logger.js        Application logging
public/
  css/             Panel styles
  js/              Panel frontend
tests/             Unit and functional tests
```

### Requirements

- Bun 1.x.
- A Discord application and bot token.
- Discord server ID.
- Required bot intents: Server Members, Guild Messages, Message Content, Guild Moderation and Guild Invites.
- Discord permissions required for moderation, invites, roles, messages and channels.
- A public panel URL; HTTPS is recommended in production.

### Configuration

Copy the example environment file:

~~~bash
cp .env.example .env
~~~

Important variables:

| Variable | Purpose |
|---|---|
| `DISCORD_TOKEN` | Discord bot token |
| `DISCORD_CLIENT_ID` | Discord application ID |
| `DISCORD_GUILD_ID` | Target Discord server ID |
| `INTERNAL_API_TOKEN` | Secret used for bot-to-panel communication |
| `PUBLIC_URL` | Public panel URL |
| `PANEL_ADMIN_USERNAME` | Administrator username |
| `PANEL_ADMIN_PASSWORD` | Administrator password |
| `DATABASE_PATH` | SQLite database path |
| `BACKUP_DIR` | Backup directory |
| `LOG_DIR` | Log directory |
| `AI_API_URL`, `AI_API_KEY`, `AI_MODEL` | Optional AI configuration for the associations game |

The complete variable list is available in `.env.example`. In production, use a unique random `INTERNAL_API_TOKEN`, a strong administrator password and an HTTPS `PUBLIC_URL`.

### Local installation

1. Install dependencies:

~~~bash
bun install --frozen-lockfile
~~~

2. Create and configure `.env`.

3. Register slash commands on the server:

~~~bash
bun run register
~~~

4. Start the bot:

~~~bash
bun run start:bot
~~~

5. Open a second terminal and start the web panel:

~~~bash
bun run start:web
~~~

Note: `bun run start` starts the bot service only. The web panel runs separately through `bun run start:web`.

### Docker Compose

The project includes two services: `bot` and `panel`. Both use shared data and log volumes.

~~~bash
docker compose up -d --build
~~~

Follow logs:

~~~bash
docker compose logs -f bot panel
~~~

Stop services:

~~~bash
docker compose down
~~~

Before exposing the panel to the public internet, configure a reverse proxy and HTTPS. The default `PANEL_BIND` maps the panel port to localhost.

### Useful commands

~~~bash
bun run register
bun run backup
bun run restore -- <backup-file>
bun run set-admin-password -- <username> <password>
bun test
~~~

Restoring a database replaces the current database. Make sure you have a recent backup before performing a restore.

### License

This project is released under the MIT License. See the [LICENSE](LICENSE) file for details.

---

<div align="center">

Made for the Strefa Rockstar community.

</div>
