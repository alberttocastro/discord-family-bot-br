import { describe, it, expect } from "vitest";
import { MessageRouter } from "../routing/router.js";
import { consumoCommand } from "./consumoCommand.js";
import { ConsumoService } from "../services/consumo/consumoService.js";
import { InMemoryConsumoRepository } from "../services/consumo/consumoRepository.js";

function createMockConsumoInteraction(subcommand: string, options: Record<string, any> = {}) {
  let replyPayload: any = null;
  const interaction = {
    user: { username: "Albertto" },
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => (options[name] !== undefined ? String(options[name]) : null),
      getNumber: (name: string) => (typeof options[name] === "number" ? options[name] : null),
      getInteger: (name: string) => (typeof options[name] === "number" ? options[name] : null),
    },
    reply: async (payload: any) => {
      replyPayload = payload;
      return payload;
    },
  } as any;
  return { interaction, getReply: () => replyPayload };
}

describe("Comando /consumo", () => {
  it("deve registrar leituras, emitir alerta de consumo atípico e exibir resumo", async () => {
    const service = new ConsumoService(new InMemoryConsumoRepository());
    const router = new MessageRouter();

    const { interaction: int1, getReply: rep1 } = createMockConsumoInteraction("registrar", {
      tipo: "luz",
      consumo: 240,
      valor: 220,
      dias: 30,
    });
    await consumoCommand.execute(int1, { router, consumoService: service } as any);
    expect(rep1().embeds[0].toJSON().title).toContain("Consumo Registrado — Energia");

    // Segunda leitura bem acima (+50%) -> deve incluir alerta
    const { interaction: int2, getReply: rep2 } = createMockConsumoInteraction("registrar", {
      tipo: "luz",
      consumo: 360,
      valor: 340,
      dias: 30,
    });
    await consumoCommand.execute(int2, { router, consumoService: service } as any);
    const emb2 = rep2().embeds[0].toJSON();
    expect(emb2.fields.some((f: any) => f.name.includes("Alerta de Consumo Atípico"))).toBe(true);

    // Resumo
    const { interaction: int3, getReply: rep3 } = createMockConsumoInteraction("resumo");
    await consumoCommand.execute(int3, { router, consumoService: service } as any);
    const emb3 = rep3().embeds[0].toJSON();
    expect(emb3.title).toContain("Resumo de Consumo de Utilidades");
    expect(emb3.fields).toHaveLength(2);
  });
});
