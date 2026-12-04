import { describe, it, expect } from "vitest";
import { MessageRouter } from "../routing/router.js";
import { carroCommand } from "./carroCommand.js";
import { CarroService } from "../services/carro/carroService.js";
import { InMemoryCarroRepository } from "../services/carro/carroRepository.js";

function createMockCarroInteraction(subcommand: string, options: Record<string, any> = {}) {
  let replyPayload: any = null;
  const interaction = {
    user: { username: "Albertto" },
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => (options[name] !== undefined ? String(options[name]) : null),
      getNumber: (name: string) => (typeof options[name] === "number" ? options[name] : null),
    },
    reply: async (payload: any) => {
      replyPayload = payload;
      return payload;
    },
  } as any;
  return { interaction, getReply: () => replyPayload };
}

describe("Comando /carro", () => {
  it("deve executar o fluxo completo de abastecer, manutencao, custo-km e revisoes", async () => {
    const service = new CarroService(new InMemoryCarroRepository());
    const router = new MessageRouter();

    // 1. Primeiro abastecimento
    const { interaction: int1, getReply: rep1 } = createMockCarroInteraction("abastecer", {
      km: 50000,
      litros: 40,
      valor: 240,
      combustivel: "gasolina",
    });
    await carroCommand.execute(int1, { router, carroService: service } as any);
    expect(rep1().embeds[0].toJSON().title).toContain("Abastecimento Registrado");

    // 2. Segundo abastecimento (+600 km)
    const { interaction: int2, getReply: rep2 } = createMockCarroInteraction("abastecer", {
      km: 50600,
      litros: 40,
      valor: 240,
      combustivel: "gasolina",
    });
    await carroCommand.execute(int2, { router, carroService: service } as any);
    const emb2 = rep2().embeds[0].toJSON();
    expect(emb2.fields.some((f: any) => f.value.includes("15.00 km/L"))).toBe(true);

    // 3. Manutenção
    const { interaction: int3, getReply: rep3 } = createMockCarroInteraction("manutencao", {
      tipo: "rodizio_alinhamento",
      km: 50600,
      valor: 120,
      descricao: "Alinhamento 3D",
    });
    await carroCommand.execute(int3, { router, carroService: service } as any);
    expect(rep3().embeds[0].toJSON().title).toContain("Manutenção Registrada");

    // 4. Custo/km
    const { interaction: int4, getReply: rep4 } = createMockCarroInteraction("custo-km");
    await carroCommand.execute(int4, { router, carroService: service } as any);
    const emb4 = rep4().embeds[0].toJSON();
    expect(emb4.title).toContain("Custo por Quilômetro Rodado");
    expect(emb4.fields.some((f: any) => f.value.includes("R$ 1.00 / km"))).toBe(true);

    // 5. Revisões
    const { interaction: int5, getReply: rep5 } = createMockCarroInteraction("revisoes");
    await carroCommand.execute(int5, { router, carroService: service } as any);
    expect(rep5().embeds[0].toJSON().title).toContain("Status de Manutenções Preventivas");
  });
});
