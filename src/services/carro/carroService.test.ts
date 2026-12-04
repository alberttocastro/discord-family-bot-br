import { describe, it, expect, vi } from "vitest";
import { CarroService } from "./carroService.js";
import { GoogleSheetsCarroRepository, InMemoryCarroRepository } from "./carroRepository.js";
import { Config } from "../../config/index.js";

describe("CarroService", () => {
  it("deve registrar abastecimentos, calcular km/L e calcular R$/km corretamente", async () => {
    const repo = new InMemoryCarroRepository();
    const service = new CarroService(repo);

    const first = await service.registerFueling({
      km: 10000,
      liters: 40,
      totalValue: 240,
      fuelType: "gasolina",
      author: "Albertto",
      now: new Date("2026-10-01T10:00:00Z"),
    });
    expect(first.record.kmPerLiter).toBeUndefined();
    expect(first.alerts).toHaveLength(0);

    const second = await service.registerFueling({
      km: 10500,
      liters: 40,
      totalValue: 240,
      fuelType: "gasolina",
      author: "Albertto",
      now: new Date("2026-10-15T10:00:00Z"),
    });
    expect(second.record.kmPerLiter).toBe(12.5);

    await service.registerMaintenance({
      type: "troca_oleo",
      km: 10500,
      totalValue: 220,
      author: "Albertto",
      now: new Date("2026-10-16T10:00:00Z"),
    });

    const summary = await service.getCostPerKmSummary();
    expect(summary.kmDriven).toBe(500);
    expect(summary.totalFuelCost).toBe(480);
    expect(summary.totalMaintenanceCost).toBe(220);
    expect(summary.totalCost).toBe(700);
    expect(summary.costPerKm).toBe(1.4);
    expect(summary.avgKmPerLiter).toBe(12.5);
  });

  it("deve disparar alertas ao atingir 5.000 km / 10.000 km e resetar ao registrar manutenção", async () => {
    const repo = new InMemoryCarroRepository();
    const service = new CarroService(repo);

    await service.registerFueling({
      km: 20000,
      liters: 30,
      totalValue: 180,
      fuelType: "gasolina",
      author: "Albertto",
      now: new Date("2026-10-01T10:00:00Z"),
    });

    // +5.200 km -> deve alertar rodízio preventivo
    const at5k = await service.registerFueling({
      km: 25200,
      liters: 30,
      totalValue: 180,
      fuelType: "gasolina",
      author: "Albertto",
      now: new Date("2026-11-01T10:00:00Z"),
    });
    expect(at5k.alerts.some((a) => a.type === "rodizio_alinhamento" && a.severity === "warning")).toBe(true);

    // +10.200 km -> deve alertar rodízio urgente e filtro de cabine
    const at10k = await service.registerFueling({
      km: 30200,
      liters: 30,
      totalValue: 180,
      fuelType: "gasolina",
      author: "Albertto",
      now: new Date("2026-11-15T10:00:00Z"),
    });
    expect(at10k.alerts.some((a) => a.type === "rodizio_alinhamento" && a.severity === "urgent")).toBe(true);
    expect(at10k.alerts.some((a) => a.type === "filtro_cabine")).toBe(true);

    // Registra manutenções -> deve resetar ambos os alertas
    await service.registerMaintenance({
      type: "rodizio_alinhamento",
      km: 30200,
      totalValue: 150,
      author: "Albertto",
      now: new Date("2026-11-16T10:00:00Z"),
    });
    await service.registerMaintenance({
      type: "filtro_cabine",
      km: 30200,
      totalValue: 80,
      author: "Albertto",
      now: new Date("2026-11-16T10:00:00Z"),
    });

    const afterReset = await service.evaluateMaintenanceAlerts(new Date("2026-11-20T10:00:00Z"));
    expect(afterReset.alerts).toHaveLength(0);
  });

  it("deve alertar troca de filtro de cabine após 6 meses mesmo com baixa quilometragem", async () => {
    const repo = new InMemoryCarroRepository();
    const service = new CarroService(repo);

    await service.registerMaintenance({
      type: "filtro_cabine",
      km: 15000,
      totalValue: 90,
      author: "Albertto",
      now: new Date("2026-01-01T10:00:00Z"),
    });

    const after6Months = await service.evaluateMaintenanceAlerts(new Date("2026-07-10T10:00:00Z"));
    expect(after6Months.alerts).toHaveLength(1);
    expect(after6Months.alerts[0].type).toBe("filtro_cabine");
  });

  it("deve persistir e ler dados via GoogleSheetsCarroRepository", async () => {
    const mockSheets = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: {
            sheets: [
              { properties: { title: "Carro Abastecimentos" } },
              { properties: { title: "Carro Manutenções" } },
            ],
          },
        }),
        batchUpdate: vi.fn(),
        values: {
          get: vi
            .fn()
            .mockResolvedValueOnce({ data: { values: [["ID"]] } })
            .mockResolvedValueOnce({ data: { values: [["ID"]] } })
            .mockResolvedValueOnce({
              data: {
                values: [
                  ["f1", "2026-12-01T10:00:00Z", 40000, "40,5", "243,00", "6,00", "gasolina", "12,5", "Shell", "Albertto"],
                ],
              },
            })
            .mockResolvedValueOnce({ data: { values: [] } }),
          append: vi.fn().mockResolvedValue({}),
        },
      },
    } as any;

    const cfg: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-123",
    };

    const repo = new GoogleSheetsCarroRepository(cfg, mockSheets);
    await repo.addFuelRecord({
      id: "f1",
      date: "2026-12-01T10:00:00Z",
      km: 40000,
      liters: 40,
      totalValue: 240,
      pricePerLiter: 6,
      fuelType: "gasolina",
      station: "Shell",
      author: "Albertto",
    });

    const data = await repo.getData();
    expect(data.fuelRecords).toHaveLength(1);
    expect(data.fuelRecords[0].km).toBe(40000);
    expect(data.fuelRecords[0].liters).toBe(40.5);
    expect(data.fuelRecords[0].totalValue).toBe(243);
    expect(data.fuelRecords[0].kmPerLiter).toBe(12.5);
    expect(mockSheets.spreadsheets.values.append).toHaveBeenCalledTimes(1);
  });
});
