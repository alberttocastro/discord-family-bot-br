import { describe, it, expect, vi } from "vitest";
import { MessageRouter } from "../routing/router.js";
import { executeCommandHttp } from "./index.js";
import { vagaCommand } from "./vagaCommand.js";
import {
  GoogleSheetsVagaRepository,
  InMemoryVagaRepository,
} from "../services/vaga/vagaRepository.js";
import { Config } from "../config/index.js";

function createMockVagaInteraction(options: Record<string, any> = {}, username = "Albertto") {
  let replyPayload: any = null;
  const interaction = {
    user: { username },
    options: {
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

describe("Comando /vaga", () => {
  it("deve informar quando não houver vaga registrada ainda", async () => {
    const repo = new InMemoryVagaRepository();
    const { interaction, getReply } = createMockVagaInteraction();

    await vagaCommand.execute(interaction, {
      router: new MessageRouter(),
      vagaRepository: repo,
    } as any);

    expect(getReply().content).toContain("Nenhuma vaga de estacionamento registrada");
  });

  it("deve salvar uma nova vaga com foto opcional e recuperá-la em seguida", async () => {
    const repo = new InMemoryVagaRepository();
    const { interaction: saveInt, getReply: getSaveReply } = createMockVagaInteraction({
      local: "Shopping da Bahia",
      piso: "G2",
      setor: "Azul B4",
      observacao: "Perto do elevador",
      foto: { url: "https://cdn.discordapp.com/attachments/1/2/vaga.jpg" },
    });

    await vagaCommand.execute(saveInt, {
      router: new MessageRouter(),
      vagaRepository: repo,
    } as any);

    const savedEmbed = getSaveReply().embeds[0].toJSON();
    expect(savedEmbed.title).toContain("Vaga de Estacionamento Salva");
    expect(savedEmbed.image?.url).toBe("https://cdn.discordapp.com/attachments/1/2/vaga.jpg");
    expect(savedEmbed.fields.some((f: any) => f.value === "Shopping da Bahia")).toBe(true);

    // Consulta sem parâmetros retorna a última vaga salva
    const { interaction: getInt, getReply: getReadReply } = createMockVagaInteraction();
    await vagaCommand.execute(getInt, {
      router: new MessageRouter(),
      vagaRepository: repo,
    } as any);

    const readEmbed = getReadReply().embeds[0].toJSON();
    expect(readEmbed.title).toContain("Última Vaga Registrada");
    expect(readEmbed.fields.some((f: any) => f.value === "Azul B4")).toBe(true);
  });

  it("deve persistir e ler a última vaga via GoogleSheetsVagaRepository", async () => {
    const mockSheets = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: { sheets: [{ properties: { title: "Vagas" } }] },
        }),
        batchUpdate: vi.fn(),
        values: {
          get: vi
            .fn()
            .mockResolvedValueOnce({ data: { values: [["Data/Hora"]] } })
            .mockResolvedValueOnce({
              data: {
                values: [
                  ["2026-12-04T10:00:00.000Z", "Aeroporto SSA", "E1", "C3", "", "", "Albertto"],
                ],
              },
            }),
          append: vi.fn().mockResolvedValue({}),
        },
      },
    } as any;

    const cfg: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-123",
    };

    const repo = new GoogleSheetsVagaRepository(cfg, mockSheets);
    await repo.saveLatest({
      local: "Aeroporto SSA",
      piso: "E1",
      setor: "C3",
      savedBy: "Albertto",
      savedAt: "2026-12-04T10:00:00.000Z",
    });

    const latest = await repo.getLatest();
    expect(latest?.local).toBe("Aeroporto SSA");
    expect(latest?.piso).toBe("E1");
    expect(latest?.setor).toBe("C3");
    expect(mockSheets.spreadsheets.values.append).toHaveBeenCalledTimes(1);
  });

  it("deve resolver anexo de foto a partir de data.resolved.attachments via executeCommandHttp", async () => {
    const router = new MessageRouter();
    const res = await executeCommandHttp(
      "vaga",
      router,
      [
        { name: "local", value: "Shopping Salvador" },
        { name: "foto", value: "att-999" },
      ],
      undefined,
      undefined,
      undefined,
      {
        attachments: {
          "att-999": { url: "https://cdn.discordapp.com/attachments/1/2/pilar.jpg" },
        },
      }
    );

    expect(res?.embeds?.length).toBe(1);
    expect(res?.embeds?.[0].image?.url).toBe("https://cdn.discordapp.com/attachments/1/2/pilar.jpg");
  });
});
