import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { Command, CommandContext } from "./index.js";
import { createInteractionResponder } from "./interactionHelper.js";
import { SaudeService } from "../services/saude/saudeService.js";
import { HealthRecordType } from "../services/saude/types.js";

const TYPE_LABELS: Record<HealthRecordType, string> = {
  consulta: "🩺 Consulta",
  exame: "🧪 Exame",
  vacina: "💉 Vacina",
};

/**
 * Slash Command /saude para registrar consultas/exames/vacinas (Drive + Sheets),
 * agendar exames futuros (Google Calendar) e consultar lembretes.
 */
export const saudeCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("saude")
    .setDescription("Histórico de consultas, exames, vacinas, arquivos no Drive e agenda")
    .addSubcommand((sub) =>
      sub
        .setName("registrar")
        .setDescription("Registra uma consulta, exame ou vacina realizada (com arquivo opcional no Drive)")
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Tipo de registro")
            .setRequired(true)
            .addChoices(
              { name: "Consulta", value: "consulta" },
              { name: "Exame", value: "exame" },
              { name: "Vacina", value: "vacina" }
            )
        )
        .addStringOption((opt) =>
          opt.setName("titulo").setDescription("Especialidade, exame ou vacina").setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName("data").setDescription("Data (DD/MM/AAAA, padrão: hoje)").setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("paciente").setDescription("Nome do familiar (opcional)").setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("local").setDescription("Clínica, hospital ou laboratório").setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("observacao").setDescription("Resultados ou anotações").setRequired(false)
        )
        .addAttachmentOption((opt) =>
          opt.setName("arquivo").setDescription("PDF ou foto do exame/receita para salvar no Drive").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("agendar")
        .setDescription("Agenda um exame ou consulta futura no Google Calendar e ativa lembretes")
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Tipo de compromisso")
            .setRequired(true)
            .addChoices(
              { name: "Exame", value: "exame" },
              { name: "Consulta", value: "consulta" },
              { name: "Vacina", value: "vacina" }
            )
        )
        .addStringOption((opt) =>
          opt.setName("titulo").setDescription("Nome do exame, consulta ou vacina").setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("data_hora")
            .setDescription("Data e hora (ex: 20/12/2026 14:30 ou 20/12/2026)")
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName("paciente").setDescription("Nome do familiar (opcional)").setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("local").setDescription("Clínica ou laboratório (opcional)").setRequired(false)
        )
        .addStringOption((opt) =>
          opt.setName("observacao").setDescription("Preparo, jejum ou observações").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("historico")
        .setDescription("Lista os registros recentes de saúde")
        .addStringOption((opt) =>
          opt.setName("paciente").setDescription("Filtrar por nome do familiar").setRequired(false)
        )
        .addStringOption((opt) =>
          opt
            .setName("tipo")
            .setDescription("Filtrar por tipo")
            .setRequired(false)
            .addChoices(
              { name: "Consulta", value: "consulta" },
              { name: "Exame", value: "exame" },
              { name: "Vacina", value: "vacina" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("lembretes")
        .setDescription("Verifica exames/consultas próximas e retornos anuais sugeridos")
    ),

  async execute(interaction, context: CommandContext) {
    const respond = await createInteractionResponder(interaction);
    const service: SaudeService =
      (context as { saudeService?: SaudeService }).saudeService || new SaudeService();
    const subcommand = interaction.options.getSubcommand?.() || "historico";
    const author = interaction.user?.username || "Usuário";

    try {
      switch (subcommand) {
        case "registrar": {
          const tipo = (interaction.options.getString("tipo") || "consulta") as HealthRecordType;
          const titulo = interaction.options.getString("titulo", true);
          const data = interaction.options.getString("data") || undefined;
          const paciente = interaction.options.getString("paciente") || undefined;
          const local = interaction.options.getString("local") || undefined;
          const observacao = interaction.options.getString("observacao") || undefined;
          const arquivo = interaction.options.getAttachment?.("arquivo");

          const { record, driveResult } = await service.registerDone({
            type: tipo,
            title: titulo,
            dateStr: data,
            patient: paciente,
            location: local,
            notes: observacao,
            attachmentUrl: arquivo?.url,
            attachmentName: arquivo?.name,
            attachmentMimeType: arquivo?.contentType ?? undefined,
            author,
          });

          const embed = new EmbedBuilder()
            .setTitle(`${TYPE_LABELS[record.type]} Registrada!`)
            .setColor(0x2ecc71)
            .addFields(
              { name: "📋 Descrição", value: record.title, inline: true },
              {
                name: "📅 Data",
                value: new Date(record.date).toLocaleDateString("pt-BR"),
                inline: true,
              }
            );

          if (record.patient) {
            embed.addFields({ name: "👤 Paciente", value: record.patient, inline: true });
          }
          if (record.location) {
            embed.addFields({ name: "🏥 Local", value: record.location, inline: true });
          }
          if (record.notes) {
            embed.addFields({ name: "📝 Observações", value: record.notes });
          }
          if (driveResult) {
            embed.addFields({
              name: "☁️ Arquivo no Google Drive",
              value: driveResult.isSimulated
                ? "ℹ️ *Google Drive não configurado (modo offline)*"
                : driveResult.webViewLink
                  ? `📁 [Arquivo salvo no Drive](${driveResult.webViewLink})`
                  : "📁 Arquivo salvo no Google Drive",
            });
          }

          embed.setFooter({ text: `Registrado por ${author}` }).setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        case "agendar": {
          const tipo = (interaction.options.getString("tipo") || "exame") as HealthRecordType;
          const titulo = interaction.options.getString("titulo", true);
          const dataHora = interaction.options.getString("data_hora", true);
          const paciente = interaction.options.getString("paciente") || undefined;
          const local = interaction.options.getString("local") || undefined;
          const observacao = interaction.options.getString("observacao") || undefined;

          const { record, calendarSimulated } = await service.scheduleFuture({
            type: tipo,
            title: titulo,
            dateStr: dataHora,
            patient: paciente,
            location: local,
            notes: observacao,
            author,
          });

          const embed = new EmbedBuilder()
            .setTitle(`📅 ${TYPE_LABELS[record.type]} Agendada!`)
            .setColor(0x3498db)
            .addFields(
              { name: "📋 Descrição", value: record.title, inline: true },
              {
                name: "🕒 Data/Hora",
                value: new Date(record.date).toLocaleString("pt-BR"),
                inline: true,
              }
            );

          if (record.patient) {
            embed.addFields({ name: "👤 Paciente", value: record.patient, inline: true });
          }
          if (record.location) {
            embed.addFields({ name: "🏥 Local", value: record.location, inline: true });
          }

          embed.addFields({
            name: "📆 Google Calendar",
            value: calendarSimulated
              ? "ℹ️ *Google Calendar não configurado (modo offline)*"
              : record.calendarLink
                ? `✅ [Evento criado na agenda](${record.calendarLink})`
                : "✅ Evento criado no Google Calendar",
          });

          embed.setFooter({ text: `Agendado por ${author}` }).setTimestamp();
          await respond({ embeds: [embed] });
          break;
        }

        case "historico": {
          const paciente = interaction.options.getString("paciente") || undefined;
          const tipo = (interaction.options.getString("tipo") || undefined) as
            | HealthRecordType
            | undefined;

          const records = await service.getHistory({ patient: paciente, type: tipo });
          if (records.length === 0) {
            await respond({
              content: "ℹ️ Nenhum registro de saúde encontrado para os filtros informados.",
            });
            return;
          }

          const lines = records.slice(0, 10).map((r) => {
            const dt = new Date(r.date).toLocaleDateString("pt-BR");
            const statusIcon = r.status === "agendado" ? "📅" : "✅";
            const who = r.patient ? ` (${r.patient})` : "";
            const driveLink = r.driveFileUrl ? ` • [Drive](${r.driveFileUrl})` : "";
            return `${statusIcon} **${dt}** — ${TYPE_LABELS[r.type]}: **${r.title}**${who}${driveLink}`;
          });

          const embed = new EmbedBuilder()
            .setTitle(`🏥 Histórico de Saúde (${records.length} registro(s))`)
            .setColor(0x1abc9c)
            .setDescription(lines.join("\n"))
            .setTimestamp();

          await respond({ embeds: [embed] });
          break;
        }

        case "lembretes": {
          const reminders = await service.evaluateUpcomingReminders();
          const embed = new EmbedBuilder()
            .setTitle("🔔 Lembretes de Saúde")
            .setColor(reminders.length > 0 ? 0xf39c12 : 0x2ecc71);

          if (reminders.length === 0) {
            embed.setDescription(
              "✅ Nenhum exame agendado para os próximos 7 dias nem retorno anual pendente."
            );
          } else {
            embed.setDescription(reminders.map((r) => `• ${r.message}`).join("\n"));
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
        content: `⚠️ Erro ao executar \`/saude ${subcommand}\`: ${error?.message || "Erro desconhecido."}`,
      });
    }
  },
};
