import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { Command, CommandContext } from "./index.js";
import { createInteractionResponder } from "./interactionHelper.js";
import {
  GoogleSheetsVagaRepository,
  IVagaRepository,
  ParkingSpot,
} from "../services/vaga/vagaRepository.js";

function buildVagaEmbed(spot: ParkingSpot, isNew: boolean): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(isNew ? "🅿️ Vaga de Estacionamento Salva!" : "🅿️ Última Vaga Registrada")
    .setColor(isNew ? 0x2ecc71 : 0x3498db)
    .addFields({ name: "📍 Local", value: spot.local, inline: true });

  if (spot.piso) {
    embed.addFields({ name: "🏢 Piso", value: spot.piso, inline: true });
  }
  if (spot.setor) {
    embed.addFields({ name: "🔤 Setor / Vaga", value: spot.setor, inline: true });
  }
  if (spot.observacao) {
    embed.addFields({ name: "📝 Observação", value: spot.observacao });
  }
  if (spot.fotoUrl) {
    embed.setImage(spot.fotoUrl);
  }

  const formattedDate = spot.savedAt
    ? new Date(spot.savedAt).toLocaleString("pt-BR")
    : "Agora";
  embed.setFooter({ text: `Registrado por ${spot.savedBy} • ${formattedDate}` });

  return embed;
}

/**
 * Slash Command /vaga para salvar ou consultar rapidamente onde o carro foi estacionado.
 */
export const vagaCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("vaga")
    .setDescription("Salva ou consulta a última vaga de estacionamento (shopping, aeroporto, etc.)")
    .addStringOption((opt) =>
      opt.setName("local").setDescription("Local (ex: Shopping Barra, Aeroporto SSA)").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("piso").setDescription("Piso ou andar (ex: G2, Subsolo 1)").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("setor").setDescription("Setor, cor ou número da vaga (ex: Azul B4)").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("observacao").setDescription("Ponto de referência (ex: Perto do elevador)").setRequired(false)
    )
    .addAttachmentOption((opt) =>
      opt.setName("foto").setDescription("Foto opcional da vaga ou pilar").setRequired(false)
    ),

  async execute(interaction, context: CommandContext) {
    const respond = await createInteractionResponder(interaction);
    const repo: IVagaRepository =
      (context as { vagaRepository?: IVagaRepository }).vagaRepository ||
      new GoogleSheetsVagaRepository();

    const local = interaction.options.getString("local")?.trim();
    const piso = interaction.options.getString("piso")?.trim();
    const setor = interaction.options.getString("setor")?.trim();
    const observacao = interaction.options.getString("observacao")?.trim();
    const foto = interaction.options.getAttachment?.("foto");
    const fotoUrl = foto?.url || interaction.options.getString("foto_url")?.trim();

    const hasInput = Boolean(local || piso || setor || observacao || fotoUrl);

    if (!hasInput) {
      const latest = await repo.getLatest();
      if (!latest) {
        await respond({
          content:
            "ℹ️ Nenhuma vaga de estacionamento registrada ainda. Use `/vaga local:... piso:... setor:...` para salvar!",
        });
        return;
      }

      await respond({ embeds: [buildVagaEmbed(latest, false)] });
      return;
    }

    const spot: ParkingSpot = {
      local: local || "Estacionamento",
      piso: piso || undefined,
      setor: setor || undefined,
      observacao: observacao || undefined,
      fotoUrl: fotoUrl || undefined,
      savedBy: interaction.user?.username || "Usuário",
      savedAt: new Date().toISOString(),
    };

    await repo.saveLatest(spot);
    await respond({ embeds: [buildVagaEmbed(spot, true)] });
  },
};
