import { SlashCommandBuilder } from "discord.js";
import { Command, CommandContext } from "./index.js";
import { SefazParser } from "../services/sefazParser.js";
import { GoogleDriveService } from "../services/googleDriveService.js";
import { buildInvoiceEmbed } from "../handlers/domain/notasFiscaisHandler.js";

/**
 * Slash Command /nfce para processar uma NFC-e da SEFAZ e salvar no Google Drive e Sheets.
 * Opera 100% via HTTP/Interactions (sem depender de eventos WebSocket).
 */
export const nfceCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("nfce")
    .setDescription("Processa uma Nota Fiscal (NFC-e / SEFAZ) e salva no Google Drive e Sheets")
    .addStringOption((option) =>
      option
        .setName("url")
        .setDescription("URL da NFC-e ou link do QR Code da SEFAZ")
        .setRequired(true)
    ),

  async execute(interaction, context: CommandContext) {
    if (interaction.deferReply) {
      await interaction.deferReply();
    }

    const respond = async (payload: any) => {
      if (interaction.deferred || interaction.replied) {
        return interaction.editReply(payload);
      }
      return interaction.reply(payload);
    };

    const url = interaction.options.getString("url", true)?.trim();
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      await respond({
        content:
          "⚠️ Por favor, forneça uma URL válida de NFC-e começando com `http://` ou `https://`.",
      });
      return;
    }

    const author = interaction.user?.username || "Usuário";

    try {
      const parser = context.parser || new SefazParser();
      const driveService = context.driveService || new GoogleDriveService();

      const invoice = await parser.parseUrl(url);
      const syncResult = await driveService.syncInvoice(invoice);
      const embed = buildInvoiceEmbed(invoice, syncResult, author);

      await respond({ embeds: [embed] });
    } catch (error: any) {
      console.error("[SlashCommand:nfce] Erro ao processar nota fiscal:", error);
      await respond({
        content: `❌ Falha ao processar a Nota Fiscal: ${error?.message || "Verifique se a URL da SEFAZ está acessível."}`,
      });
    }
  },
};
