import { describe, it, expect } from "vitest";
import { MessageRouter } from "../routing/router.js";
import { saudeCommand } from "./saudeCommand.js";
import { SaudeService } from "../services/saude/saudeService.js";
import { InMemorySaudeRepository } from "../services/saude/saudeRepository.js";
import { SaudeDriveService } from "../services/saude/saudeDriveService.js";
import { GoogleCalendarService } from "../services/googleCalendarService.js";

function createMockSaudeInteraction(subcommand: string, options: Record<string, any> = {}) {
  let replyPayload: any = null;
  const interaction = {
    user: { username: "Albertto" },
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => (options[name] !== undefined ? String(options[name]) : null),
      getAttachment: (name: string) => options[name] || null,
    },
    reply: async (payload: any) => {
      replyPayload = payload;
      return payload;
    },
  } as any;
  return { interaction, getReply: () => replyPayload };
}

describe("Comando /saude", () => {
  it("deve executar registrar, agendar, historico e lembretes", async () => {
    const cfg = { NODE_ENV: "test" as const, PORT: 8080 };
    const service = new SaudeService(
      new InMemorySaudeRepository(),
      new SaudeDriveService(cfg),
      new GoogleCalendarService(cfg)
    );
    const router = new MessageRouter();

    // 1. Registrar consulta
    const { interaction: int1, getReply: rep1 } = createMockSaudeInteraction("registrar", {
      tipo: "consulta",
      titulo: "Oftalmologista",
      data: "01/12/2026",
      paciente: "Albertto",
    });
    await saudeCommand.execute(int1, { router, saudeService: service } as any);
    expect(rep1().embeds[0].toJSON().title).toContain("Consulta Registrada");

    // 2. Agendar exame futuro
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const dd = String(tomorrow.getDate()).padStart(2, "0");
    const mm = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const yyyy = tomorrow.getFullYear();

    const { interaction: int2, getReply: rep2 } = createMockSaudeInteraction("agendar", {
      tipo: "exame",
      titulo: "Checkup Anual",
      data_hora: `${dd}/${mm}/${yyyy} 08:30`,
      paciente: "Albertto",
    });
    await saudeCommand.execute(int2, { router, saudeService: service } as any);
    expect(rep2().embeds[0].toJSON().title).toContain("Exame Agendada");

    // 3. Histórico
    const { interaction: int3, getReply: rep3 } = createMockSaudeInteraction("historico", {
      paciente: "Albertto",
    });
    await saudeCommand.execute(int3, { router, saudeService: service } as any);
    expect(rep3().embeds[0].toJSON().description).toContain("Oftalmologista");
    expect(rep3().embeds[0].toJSON().description).toContain("Checkup Anual");

    // 4. Lembretes
    const { interaction: int4, getReply: rep4 } = createMockSaudeInteraction("lembretes");
    await saudeCommand.execute(int4, { router, saudeService: service } as any);
    expect(rep4().embeds[0].toJSON().description).toContain("Checkup Anual");
  });
});
