import { Client, GatewayIntentBits } from 'discord.js';
import { config, validateConfig } from '../config.js';
import { buildCommandDefinitions } from '../bot/commands.js';

const { errors } = validateConfig('bot');
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once('clientReady', async () => {
  try {
    const defs = buildCommandDefinitions();
    const guild = await client.guilds.fetch(config.guildId);
    await guild.commands.set(defs);
    console.log(`Zarejestrowano ${defs.length} komend na serwerze ${guild.name}.`);
    client.destroy();
    process.exit(0);
  } catch (error) {
    console.error('Nie udało się zarejestrować komend:', error.message);
    client.destroy();
    process.exit(1);
  }
});
client.login(config.discord.token).catch((error) => {
  console.error('Logowanie nie powiodło się:', error.message);
  process.exit(1);
});
