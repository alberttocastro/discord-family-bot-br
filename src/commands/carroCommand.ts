import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { Command, CommandContext } from "./index.js";
import { createInteractionResponder } from "./interactionHelper.js";
import { CarroService } from "../services/carro/carroService.js";
import { FuelType, MaintenanceType } from "../services/carro/types.js";

const MAINTENANCE_LABELS: Record<MaintenanceType, string> = {
  rodizio_alinhamento: "Rodízio / Alinhamento / Balanceamento",
  filtro_cabine: "Filtro de Cabine / Higienização do Ar",
  troca_oleo: "Troca de Óleo",
  revisao: "Revisão Periódica",
  outro: "Outro Serviço",
};

/**
 * Slash Command /carro unificado (abastecer, manutencao, custo-km, revisoes).
 */
export const carroCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("carro")
    .setDescription("Gestão do veículo: abastecimentos, manutenções, R$/km e alertas preventivos")
    .addSubcommand((sub) =>
      sub
        .setName("abastecer")
        .setDescription("Registra um abastecimento, calcula km/L e verifica alertas de km")
        .addNumberOption((opt) =>
          opt.setName("km").setDescription("Quilometragem atual do odômetro").setRequired(true)
        )
        .addNumberOption((opt) =>
          opt.setName("litros").setDescription("Quantidade de litros abastecidos").setRequired(true)
        )
        .addNumberOption((opt) =>
          opt.setName("valor").setDescription("Valor total pago (R$)").setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("combustivel")
            .setDescription("Tipo de combustível")
            .setRequired(false)
            .addChoices(
              { name: "Gasolina", value: "gasolina" },
              { name: "Etanol", value: "etanol" }
            )
        )
        .addStringOption((opt) =>
          opt.setName("posto").setDescription("Nome do posto (opcional)").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("manutencao")
        .setDescription("Registra uma manutenção realizada e reseta o contador preventivo")
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Tipo de serviço realizado")
            .setRequired(true)
            .addChoices(
              { name: "Rodízio / Alinhamento", value: "rodizio_alinhamento" },
              { name: "Filtro de Cabine / Ar", value: "filtro_cabine" },
              { name: "Troca de Óleo", value: "troca_oleo" },
              { name: "Revisão Periódica", value: "revisao" },
              { name: "Outro", value: "outro" }
            )
        )
        .addNumberOption((opt) =>
          opt.setName("km").setDescription("Quilometragem no momento do serviço").setRequired(true)
        )
        .addNumberOption((opt) =>
          opt.setName("valor").setDescription("Valor gasto no serviço (R$)").setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName("descricao").setDescription("Detalhes ou oficina (opcional)").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("custo-km")
        .setDescription("Calcula o custo real por quilômetro rodado (R$/km) e consumo médio")
    )
    .addSubcommand((sub) =>
      sub
        .setName("revisoes")
        .setDescription("Verifica alertas pendentes de rodízio, alinhamento e filtro de cabine")
    ),

  async execute(interaction, context: CommandContext) {
    const respond = await createInteractionResponder(interaction);
    const service: CarroService =
      (context as { carroService?: CarroService }).carroService || new CarroService();
    const subcommand = interaction.options.getSubcommand?.() || "custo-km";
    const author = interaction.user?.username || "Usuário";

    try {
      switch (subcommand) {
        case "abastecer": {
          const km = interaction.options.getNumber("km") ?? 0;
          const litros = interaction.options.getNumber("litros") ?? 0;
          const valor = interaction.options.getNumber("valor") ?? 0;
          const combustivel = (interaction.options.getString("combustivel") || "gasolina") as FuelType;
          const posto = interaction.options.getString("posto") || undefined;

          const { record, alerts } = await service.registerFueling({
            km,
            liters: litros,
            totalValue: valor,
            fuelType: combustivel,
            station: posto,
            author,
          });

          const embed = new EmbedBuilder()
            .setTitle("⛽ Abastecimento Registrado!")
            .setColor(alerts.length > 0 ? 0xf39c12 : 0x2ecc71)
            .addFields(
              { name: "🛣️ Odômetro", value: `${record.km.toLocaleString("pt-BR")} km`, inline: true },
              { name: "⛽ Litros", value: `${record.liters.toFixed(2)} L`, inline: true },
              { name: "💰 Valor Total", value: `R$ ${record.totalValue.toFixed(2)}`, inline: true },
              { name: "🏷️ Preço/Litro", value: `R$ ${record.pricePerLiter.toFixed(3)}`, inline: true },
              {
                name: "📊 Consumo",
                value: record.kmPerLiter ? `**${record.kmPerLiter.toFixed(2)} km/L**` : "Primeiro registro",
                inline: true,
              },
              {
                name: "🔥 Combustível",
                value: record.fuelType === "etanol" ? "Etanol" : "Gasolina",
                inline: true,
              }
            );

          if (record.station) {
            embed.addFields({ name: "🏪 Posto", value: record.station, inline: true });
          }

          if (alerts.length > 0) {
            embed.addFields({
              name: "⚠️ Alertas de Manutenção Atingidos",
              value: alerts.map((a) => `• **${a.title}:** ${a.message}`).join("\n"),
            });
          }

          embed.setFooter({ text: `Registrado por ${author}` }).setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        case "manutencao": {
          const tipo = (interaction.options.getString("tipo") || "outro") as MaintenanceType;
          const km = interaction.options.getNumber("km") ?? 0;
          const valor = interaction.options.getNumber("valor") ?? 0;
          const descricao = interaction.options.getString("descricao") || undefined;

          const record = await service.registerMaintenance({
            type: tipo,
            km,
            totalValue: valor,
            description: descricao,
            author,
          });

          const embed = new EmbedBuilder()
            .setTitle("🔧 Manutenção Registrada!")
            .setColor(0x3498db)
            .addFields(
              { name: "🛠️ Serviço", value: MAINTENANCE_LABELS[record.type], inline: true },
              { name: "🛣️ Odômetro", value: `${record.km.toLocaleString("pt-BR")} km`, inline: true },
              { name: "💰 Valor", value: `R$ ${record.totalValue.toFixed(2)}`, inline: true }
            );

          if (record.description) {
            embed.addFields({ name: "📝 Descrição", value: record.description });
          }

          if (record.type === "rodizio_alinhamento" || record.type === "filtro_cabine") {
            embed.setDescription("✅ Contador preventivo resetado a partir desta quilometragem/data.");
          }

          embed.setFooter({ text: `Registrado por ${author}` }).setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        case "custo-km": {
          const summary = await service.getCostPerKmSummary();

          if (summary.fuelCount === 0 && summary.maintenanceCount === 0) {
            await respond({
              content:
                "ℹ️ Ainda não há registros de abastecimento ou manutenção. Use `/carro abastecer` para começar!",
            });
            return;
          }

          const embed = new EmbedBuilder()
            .setTitle("📈 Custo por Quilômetro Rodado (R$/km)")
            .setColor(0x9b59b6)
            .addFields(
              {
                name: "📏 Distância Monitorada",
                value: `${summary.kmDriven.toLocaleString("pt-BR")} km (${summary.initialKm.toLocaleString("pt-BR")} → ${summary.currentKm.toLocaleString("pt-BR")} km)`,
              },
              {
                name: "💵 Custo Total / km",
                value: summary.kmDriven > 0 ? `**R$ ${summary.costPerKm.toFixed(2)} / km**` : "Aguardando 2º registro de km",
                inline: true,
              },
              {
                name: "⛽ Combustível / km",
                value: summary.kmDriven > 0 ? `R$ ${summary.fuelCostPerKm.toFixed(2)} / km` : "-",
                inline: true,
              },
              {
                name: "🔧 Manutenção / km",
                value: summary.kmDriven > 0 ? `R$ ${summary.maintenanceCostPerKm.toFixed(2)} / km` : "-",
                inline: true,
              },
              {
                name: "🧾 Totais Acumulados",
                value: `• Combustível: **R$ ${summary.totalFuelCost.toFixed(2)}** (${summary.fuelCount} reg.)\n• Manutenções: **R$ ${summary.totalMaintenanceCost.toFixed(2)}** (${summary.maintenanceCount} reg.)\n• **Total Geral:** R$ ${summary.totalCost.toFixed(2)}`,
              }
            );

          if (summary.avgKmPerLiter !== null) {
            embed.addFields({
              name: "⚡ Consumo Médio",
              value: `**${summary.avgKmPerLiter.toFixed(2)} km/L**`,
              inline: true,
            });
          }

          embed.setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        case "revisoes": {
          const { currentKm, alerts } = await service.evaluateMaintenanceAlerts();
          const embed = new EmbedBuilder()
            .setTitle("🛡️ Status de Manutenções Preventivas")
            .setColor(alerts.length > 0 ? 0xe74c3c : 0x2ecc71)
            .setDescription(
              currentKm > 0
                ? `Odômetro atual registrado: **${currentKm.toLocaleString("pt-BR")} km**`
                : "Nenhum registro de quilometragem encontrado ainda."
            );

          if (alerts.length === 0) {
            embed.addFields({
              name: "✅ Tudo em dia",
              value: "Nenhum alerta pendente de rodízio, alinhamento ou filtro de cabine no momento.",
            });
          } else {
            for (const alert of alerts) {
              embed.addFields({
                name: `${alert.severity === "urgent" ? "🚨" : "⚠️"} ${alert.title}`,
                value: alert.message,
              });
            }
          }

          embed.setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        default:
          await respond({ content: `⚠️ Subcomando \`${subcommand}\` não reconhecido.` });
      }
    } catch (error: any) {
      await respond({
        content: `⚠️ Erro ao executar \`/carro ${subcommand}\`: ${error?.message || "Erro desconhecido."}`,
      });
    }
  },
};
