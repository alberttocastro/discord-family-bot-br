import { describe, it, expect, vi } from "vitest";
import { ConsumoService } from "./consumoService.js";
import { GoogleSheetsConsumoRepository, InMemoryConsumoRepository } from "./consumoRepository.js";
import { Config } from "../../config/index.js";

describe("ConsumoService", () => {
  it("deve registrar leituras de luz, calcular média diária e detectar consumo atípico (+20%)", async () => {
    const repo = new InMemoryConsumoRepository();
    const service = new ConsumoService(repo);

    // 1. Primeira leitura: 300 kWh em 30 dias -> 10.00 kWh/dia
    const r1 = await service.registerReading({
      type: "luz",
      consumption: 300,
      value: 270,
      days: 30,
      author: "Albertto",
      now: new Date("2026-10-01T10:00:00Z"),
    });
    expect(r1.reading.dailyAverage).toBe(10);
    expect(r1.isAboveThreshold).toBe(false);
    expect(r1.historicalDailyAverage).toBeNull();

    // 2. Segunda leitura: 30 dias depois, 420 kWh -> 14.00 kWh/dia (+40% acima de 10.00)
    const r2 = await service.registerReading({
      type: "luz",
      consumption: 420,
      value: 380,
      author: "Albertto",
      now: new Date("2026-10-31T10:00:00Z"),
    });
    expect(r2.reading.days).toBe(30);
    expect(r2.reading.dailyAverage).toBe(14);
    expect(r2.historicalDailyAverage).toBe(10);
    expect(r2.variationPercent).toBe(40);
    expect(r2.isAboveThreshold).toBe(true);
  });

  it("deve gerar resumo separado para luz e água", async () => {
    const repo = new InMemoryConsumoRepository();
    const service = new ConsumoService(repo);

    await service.registerReading({
      type: "agua",
      consumption: 15,
      value: 110,
      days: 30,
      author: "Albertto",
    });

    const summaries = await service.getSummary();
    expect(summaries).toHaveLength(2);
    const luz = summaries.find((s) => s.type === "luz");
    const agua = summaries.find((s) => s.type === "agua");
    expect(luz?.totalRecords).toBe(0);
    expect(agua?.totalRecords).toBe(1);
    expect(agua?.averageDailyConsumption).toBe(0.5);
    expect(agua?.averageMonthlyValue).toBe(110);
  });

  it("deve persistir e ler valores PT-BR via GoogleSheetsConsumoRepository", async () => {
    const mockSheets = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: { sheets: [{ properties: { title: "Consumo Utilidades" } }] },
        }),
        batchUpdate: vi.fn(),
        values: {
          get: vi
            .fn()
            .mockResolvedValueOnce({ data: { values: [["ID"]] } })
            .mockResolvedValueOnce({
              data: {
                values: [
                  ["c1", "2026-12-01T10:00:00Z", "agua", "m³", "15,5", "112,40", 30, "0,52", "Normal", "Albertto"],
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

    const repo = new GoogleSheetsConsumoRepository(cfg, mockSheets);
    await repo.addReading({
      id: "c1",
      date: "2026-12-01T10:00:00Z",
      type: "agua",
      unit: "m³",
      consumption: 15.5,
      value: 112.4,
      days: 30,
      dailyAverage: 0.52,
      note: "Normal",
      author: "Albertto",
    });

    const readings = await repo.getReadings("agua");
    expect(readings).toHaveLength(1);
    expect(readings[0].consumption).toBe(15.5);
    expect(readings[0].value).toBe(112.4);
    expect(readings[0].dailyAverage).toBe(0.52);
  });
});
