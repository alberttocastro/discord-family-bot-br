import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { config as globalConfig, Config } from "../config/index.js";
import { Command, CommandContext } from "./index.js";
import { createInteractionResponder } from "./interactionHelper.js";

export interface TirePressureTable {
  modelo: string;
  normalDianteiro: string;
  normalTraseiro: string;
  carregadoDianteiro: string;
  carregadoTraseiro: string;
}

export function getTirePressureTable(cfg: Config = globalConfig): TirePressureTable {
  return {
    modelo: cfg.CARRO_MODELO || "Veículo da Família",
    normalDianteiro: cfg.CARRO_PSI_NORMAL_DIANTEIRO || "32",
    normalTraseiro: cfg.CARRO_PSI_NORMAL_TRASEIRO || "30",
    carregadoDianteiro: cfg.CARRO_PSI_CARREGADO_DIANTEIRO || "35",
    carregadoTraseiro: cfg.CARRO_PSI_CARREGADO_TRASEIRO || "35",
  };
}

/**
 * Slash Command /calibragem para consulta rápida das pressões ideais (PSI) a frio.
 */
export const calibragemCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("calibragem")
    .setDescription("Exibe a tabela rápida de calibragem ideal (PSI a frio) dos pneus")
    .addStringOption((opt) =>
      opt
        .setName("carga")
        .setDescription("Filtrar por condição de carga (opcional)")
        .setRequired(false)
        .addChoices(
          { name: "Carga Normal (dia a dia)", value: "normal" },
          { name: "Carga Cheia / Viagem", value: "viagem" }
        )
    ),

  async execute(interaction, context: CommandContext) {
    const respond = await createInteractionResponder(interaction);
    const carga = interaction.options.getString("carga");
    const cfg = (context as { config?: Config }).config || globalConfig;
    const table = getTirePressureTable(cfg);

    const embed = new EmbedBuilder()
      .setTitle(`🛞 Calibragem de Pneus — ${table.modelo}`)
      .setColor(0x2980b9)
      .setDescription(
        "Medições recomendadas **com os pneus frios** (antes de rodar ou após rodar no máximo 2 km em baixa velocidade)."
      );

    if (!carga || carga === "normal") {
      embed.addFields({
        name: "🚗 Carga Normal (dia a dia)",
        value: `• **Dianteiros:** \`${table.normalDianteiro} PSI\`\n• **Traseiros:** \`${table.normalTraseiro} PSI\``,
        inline: !carga,
      });
    }

    if (!carga || carga === "viagem") {
      embed.addFields({
        name: "🧳 Carga Cheia / Viagem",
        value: `• **Dianteiros:** \`${table.carregadoDianteiro} PSI\`\n• **Traseiros:** \`${table.carregadoTraseiro} PSI\``,
        inline: !carga,
      });
    }

    embed.setFooter({ text: "Dica: verifique também o estepe periodicamente." });
    embed.setTimestamp();

    await respond({ embeds: [embed] });
  },
};
