require("dotenv").config();
const { Client, GatewayIntentBits, EmbedBuilder, ActivityType, ActionRowBuilder, ButtonBuilder, ButtonStyle, REST, Routes } = require("discord.js");
const http = require("node:http");
const fs = require("fs");
const path = require("path");

const token = process.env.DISCORD_BOT_TOKEN;
if (!token) { console.error("DISCORD_BOT_TOKEN manquant"); process.exit(1); }

const CONFIG_FILE = path.join(__dirname, "botconfig.json");
function loadConfig() { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch (_) { return {}; } }
function saveConfig(cfg) { try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2)); } catch (_) {} }

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] });
let NOTIFY_CHANNEL = loadConfig().notifyChannel || process.env.NOTIFY_CHANNEL_ID || "1333125256445038773";
const SITE_URL = (process.env.SITE_URL || "https://raykowebsite.site").replace(/\/$/, "");
const BOT_SECRET = process.env.BOT_SECRET || "";

function getMoney() { return loadConfig().money || 0; }
function setMoney(v) { const c = loadConfig(); c.money = v; saveConfig(c); }

client.once("ready", async () => {
  console.log(`Bot RaykoStream connecté en tant que ${client.user.tag}`);
  client.user.setPresence({
    activities: [{ name: "Regarde RaykoStream (raykowebsite.site)", type: ActivityType.Streaming, url: "https://www.twitch.tv/raykostream" }],
    status: "online"
  });

  try {
    const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
    await rest.put(Routes.applicationCommands(client.user.id), {
      body: [
        { name: "ping", description: "Vérifie que le bot est en ligne" },
        { name: "statut", description: "Affiche le statut du site" },
        { name: "setup", description: "Définir le salon de notification des paiements", options: [{ name: "salon", type: 7, description: "Salon où envoyer les notifs", required: true }] },
        { name: "chiffres", description: "Affiche le total d'argent gagné" },
        { name: "reset", description: "Remet le total d'argent à 0" },
        { name: "raykomoney", description: "Ajouter ou retirer de l'argent", options: [
          { name: "action", type: 3, description: "add ou remove", required: true, choices: [{ name: "add", value: "add" }, { name: "remove", value: "remove" }] },
          { name: "montant", type: 10, description: "Montant en euros", required: true }
        ]}
      ]
    });
    console.log("Commandes slash enregistrées.");
  } catch (e) { console.error("Erreur enregistrement commandes:", e.message); }

  setInterval(async () => {
    try {
      const r = await fetch(SITE_URL + "/api/payment/pending", { headers: { "X-Bot-Secret": BOT_SECRET } });
      const d = await r.json();
      console.log("Poll:", r.status, JSON.stringify(d));
      if (!r.ok || !Array.isArray(d.pending)) return;
      const channel = await client.channels.fetch(NOTIFY_CHANNEL);
      if (!channel) { console.log("Channel not found:", NOTIFY_CHANNEL); return; }
      for (const username of d.pending) {
        const embed = new EmbedBuilder()
          .setTitle("💰 Nouveau paiement VIP")
          .setDescription(`**${username}** a payé la VIP (2€) !\nValider l'accès ?`)
          .setColor(0x8b5cf6)
          .setFooter({ text: "RaykoStream" });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`vip_approve:${username}`).setLabel("✅ Oui").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`vip_reject:${username}`).setLabel("❌ Non").setStyle(ButtonStyle.Danger)
        );
        await channel.send({ embeds: [embed], components: [row] });
        console.log("Notif envoyée pour", username);
      }
    } catch (e) { console.error("Poll error:", e.message); }
  }, 10000);
});

client.on("interactionCreate", async (interaction) => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === "ping") await interaction.reply("Pong ! RaykoStream en ligne.");
    if (interaction.commandName === "statut") {
      const embed = new EmbedBuilder().setTitle("RaykoStream").setDescription("Site : https://raykowebsite.site").setColor(0x8b5cf6);
      await interaction.reply({ embeds: [embed] });
    }
    if (interaction.commandName === "setup") {
      const ch = interaction.options.getChannel("salon");
      if (!ch) { await interaction.reply("Salon invalide."); return; }
      NOTIFY_CHANNEL = ch.id;
      saveConfig({ ...loadConfig(), notifyChannel: ch.id });
      await interaction.reply(`✅ Salon de notification défini : <#${ch.id}>`);
    }
    if (interaction.commandName === "chiffres") {
      await interaction.reply(`💰 Total gagné : **${getMoney().toFixed(2)}€**`);
    }
    if (interaction.commandName === "reset") {
      setMoney(0);
      await interaction.reply("🔄 Total remis à 0.");
    }
    if (interaction.commandName === "raykomoney") {
      const action = interaction.options.getString("action");
      const montant = interaction.options.getNumber("montant");
      let m = getMoney();
      if (action === "add") { m += montant; setMoney(m); await interaction.reply(`➕ ${montant}€ ajouté. Total : **${m.toFixed(2)}€**`); }
      else { m -= montant; setMoney(m); await interaction.reply(`➖ ${montant}€ retiré. Total : **${m.toFixed(2)}€**`); }
    }
    return;
  }

  if (interaction.isButton()) {
    const [action, username] = interaction.customId.split(":");
    if (action === "vip_approve") {
      await interaction.deferUpdate();
      try {
        const r = await fetch(SITE_URL + "/api/payment/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Bot-Secret": BOT_SECRET },
          body: JSON.stringify({ username })
        });
        const d = await r.json();
        if (r.ok && d.ok) {
          setMoney(getMoney() + 2);
          await interaction.editReply({ content: `✅ **${username}** a reçu l'accès VIP.`, embeds: [], components: [] });
        } else {
          await interaction.editReply({ content: `❌ Erreur pour **${username}** : ${d.error || "inconnue"}`, embeds: [], components: [] });
        }
      } catch (e) {
        await interaction.editReply({ content: `❌ Erreur réseau.`, embeds: [], components: [] });
      }
    }
    if (action === "vip_reject") {
      await interaction.deferUpdate();
      await interaction.editReply({ content: `⛔ **${username}** : demande rejetée.`, embeds: [], components: [] });
    }
  }
});

/* Serveur HTTP keep-alive pour Railway : empêche la mise en veille
   du service par inactivité (pas de heartbeat sur le port PORT). */
const KEEPALIVE_PORT = Number(process.env.PORT || 3000);
const keepaliveServer = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
  res.end("OK");
});
keepaliveServer.listen(KEEPALIVE_PORT, "0.0.0.0", () => {
  console.log(`Keep-alive HTTP sur le port ${KEEPALIVE_PORT}`);
});

client.login(token);
