import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { Command, CommandContext } from "./index.js";
import { createInteractionResponder } from "./interactionHelper.js";
import { ANOMALY_THRESHOLD_PERCENT, ConsumoService } from "../services/consumo/consumoService.js";
import { UtilityType } from "../services/consumo/types.js";

/**
 * Slash Command /consumo para acompanhamento de energia (Coelba) e água (Embasa).
 */
export const consumoCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("consumo")
    .setDescription("Acompanhamento de consumo de utilidades (Luz/Coelba e Água/Embasa)")
    .addSubcommand((sub) =>
      sub
        .setName("registrar")
        .setDescription("Registra uma fatura ou leitura de luz/água e compara com o histórico")
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Tipo de utilidade")
            .setRequired(true)
            .addChoices(
              { name: "Luz (Coelba — kWh)", value: "luz" },
              { name: "Água (Embasa — m³)", value: "agua" }
            )
        )
        .addNumberOption((opt) =>
          opt.setName("consumo").setDescription("Consumo do período (kWh ou m³)").setRequired(true)
        )
        .addNumberOption((opt) =>
          opt.setName("valor").setDescription("Valor total da fatura (R$)").setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt
            .setName("dias")
            .setDescription("Quantidade de dias do ciclo (padrão: intervalo ou 30)")
            .setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("observacao").setDescription("Observação opcional").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("resumo")
        .setDescription("Exibe o histórico e média diária de consumo de luz e água")
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Filtrar por luz ou água (opcional)")
            .setRequired(false)
            .addChoices(
              { name: "Luz (Coelba)", value: "luz" },
              { name: "Água (Embasa)", value: "agua" }
            )
        )
    ),

  async execute(interaction, context: CommandContext) {
    const respond = await createInteractionResponder(interaction);
    const service: ConsumoService =
      (context as { consumoService?: ConsumoService }).consumoService || new ConsumoService();
    const subcommand = interaction.options.getSubcommand?.() || "resumo";
    const author = interaction.user?.username || "Usuário";

    try {
      if (subcommand === "registrar") {
        const tipo = (interaction.options.getString("tipo") || "luz") as UtilityType;
        const consumo = interaction.options.getNumber("consumo") ?? 0;
        const valor = interaction.options.getNumber("valor") ?? 0;
        const dias = interaction.options.getInteger("dias") ?? undefined;
        const observacao = interaction.options.getString("observacao") || undefined;

        const result = await service.registerReading({
          type: tipo,
          consumption: consumo,
          value: valor,
          days: dias,
          note: observacao,
          author,
        });

        const { reading, historicalDailyAverage, variationPercent, isAboveThreshold } = result;
        const icon = reading.type === "luz" ? "💡" : "💧";
        const titleLabel = reading.type === "luz" ? "Energia (Coelba)" : "Água (Embasa)";

        const embed = new EmbedBuilder()
          .setTitle(`${icon} Consumo Registrado — ${titleLabel}`)
          .setColor(isAboveThreshold ? 0xe74c3c : 0x2ecc71)
          .addFields(
            {
              name: "📊 Consumo",
              value: `**${reading.consumption} ${reading.unit}** (${reading.days} dias)`,
              inline: true,
            },
            {
              name: "💰 Valor",
              value: `**R$ ${reading.value.toFixed(2)}**`,
              inline: true,
            },
            {
              name: "📈 Média Diária",
              value: `**${reading.dailyAverage.toFixed(2)} ${reading.unit}/dia**`,
              inline: true,
            }
          );

        if (historicalDailyAverage !== null && variationPercent !== null) {
          const sign = variationPercent > 0 ? "+" : "";
          embed.addFields({
            name: "📉 Comparativo Histórico",
            value: `Média anterior: **${historicalDailyAverage.toFixed(2)} ${reading.unit}/dia** (${sign}${variationPercent.toFixed(1)}%)`,
          });
        }

        if (isAboveThreshold && variationPercent !== null) {
          embed.addFields({
            name: "🚨 Alerta de Consumo Atípico",
            value: `A média diária ficou **+${variationPercent.toFixed(1)}%** acima do histórico (limiar: +${ANOMALY_THRESHOLD_PERCENT}%). Verifique possíveis vazamentos ou equipamentos ligados.`,
          });
        }

        if (reading.note) {
          embed.addFields({ name: "📝 Observação", value: reading.note });
        }

        embed.setFooter({ text: `Registrado por ${author}` }).setTimestamp();
        await respond({ embeds: [embed] });
        return;
      }

      if (subcommand === "resumo") {
        const tipo = (interaction.options.getString("tipo") || undefined) as UtilityType | undefined;
        const summaries = await service.getSummary(tipo);

        const embed = new EmbedBuilder()
          .setTitle("🏠 Resumo de Consumo de Utilidades")
          .setColor(0x3498db);

        for (const s of summaries) {
          const icon = s.type === "luz" ? "💡" : "💧";
          if (s.totalRecords === 0) {
            embed.addFields({
              name: `${icon} ${s.label}`,
              value: "Nenhum registro ainda.",
            });
          } else {
            embed.addFields({
              name: `${icon} ${s.label} (${s.totalRecords} reg.)`,
              value:
                `• **Última leitura:** ${s.latest?.consumption} ${s.unit} (R$ ${s.latest?.value.toFixed(2)}) — ${s.latest?.dailyAverage.toFixed(2)} ${s.unit}/dia\n` +
                `• **Média diária histórica:** ${s.averageDailyConsumption.toFixed(2)} ${s.unit}/dia\n` +
                `• **Ticket médio:** R$ ${s.averageMonthlyValue.toFixed(2)}`,
            });
          }
        }

        embed.setTimestamp();
        await respond({ embeds: [embed] });
        return;
      }

      await respond({ content: `⚠️ Subcomando \`${subcommand}\` não reconhecido.` });
    } catch (error: any) {
      await respond({
        content: `⚠️ Erro ao executar \`/consumo ${subcommand}\`: ${error?.message || "Erro desconhecido."}`,
      });
    }
  },
};
