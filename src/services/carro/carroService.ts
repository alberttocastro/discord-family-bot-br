import { randomUUID } from "node:crypto";
import { GoogleSheetsCarroRepository, ICarroRepository } from "./carroRepository.js";
import {
  CostPerKmSummary,
  FuelRecord,
  FuelType,
  MaintenanceAlert,
  MaintenanceRecord,
  MaintenanceType,
} from "./types.js";

export const RODIZIO_WARNING_KM = 5000;
export const RODIZIO_URGENT_KM = 10000;
export const FILTRO_CABINE_KM = 10000;
export const FILTRO_CABINE_MONTHS = 6;

export class CarroService {
  private repo: ICarroRepository;

  constructor(repo: ICarroRepository = new GoogleSheetsCarroRepository()) {
    this.repo = repo;
  }

  public async registerFueling(input: {
    km: number;
    liters: number;
    totalValue: number;
    fuelType: FuelType;
    station?: string;
    author: string;
    now?: Date;
  }): Promise<{ record: FuelRecord; alerts: MaintenanceAlert[] }> {
    if (input.km <= 0 || input.liters <= 0 || input.totalValue <= 0) {
      throw new Error("Quilometragem, litros e valor devem ser maiores que zero.");
    }

    const data = await this.repo.getData();
    const sortedFuel = [...data.fuelRecords].sort((a, b) => a.km - b.km);
    const lastFuel = sortedFuel[sortedFuel.length - 1];

    let kmPerLiter: number | undefined;
    if (lastFuel && input.km > lastFuel.km) {
      kmPerLiter = parseFloat(((input.km - lastFuel.km) / input.liters).toFixed(2));
    }

    const record: FuelRecord = {
      id: randomUUID(),
      date: (input.now || new Date()).toISOString(),
      km: input.km,
      liters: input.liters,
      totalValue: input.totalValue,
      pricePerLiter: parseFloat((input.totalValue / input.liters).toFixed(3)),
      fuelType: input.fuelType,
      kmPerLiter,
      station: input.station,
      author: input.author,
    };

    await this.repo.addFuelRecord(record);

    const updatedData = await this.repo.getData();
    const alerts = this.computeAlertsFromData(updatedData, input.now || new Date());

    return { record, alerts };
  }

  public async registerMaintenance(input: {
    type: MaintenanceType;
    km: number;
    totalValue: number;
    description?: string;
    author: string;
    now?: Date;
  }): Promise<MaintenanceRecord> {
    if (input.km <= 0 || input.totalValue < 0) {
      throw new Error("Quilometragem deve ser positiva e valor não pode ser negativo.");
    }

    const record: MaintenanceRecord = {
      id: randomUUID(),
      date: (input.now || new Date()).toISOString(),
      km: input.km,
      type: input.type,
      totalValue: input.totalValue,
      description: input.description,
      author: input.author,
    };

    await this.repo.addMaintenanceRecord(record);
    return record;
  }

  public async getCostPerKmSummary(): Promise<CostPerKmSummary> {
    const data = await this.repo.getData();
    const allKms = [
      ...data.fuelRecords.map((f) => f.km),
      ...data.maintenanceRecords.map((m) => m.km),
    ];

    const initialKm = allKms.length > 0 ? Math.min(...allKms) : 0;
    const currentKm = allKms.length > 0 ? Math.max(...allKms) : 0;
    const kmDriven = Math.max(0, currentKm - initialKm);

    const totalFuelCost = parseFloat(
      data.fuelRecords.reduce((sum, f) => sum + f.totalValue, 0).toFixed(2)
    );
    const totalMaintenanceCost = parseFloat(
      data.maintenanceRecords.reduce((sum, m) => sum + m.totalValue, 0).toFixed(2)
    );
    const totalCost = parseFloat((totalFuelCost + totalMaintenanceCost).toFixed(2));

    const costPerKm = kmDriven > 0 ? parseFloat((totalCost / kmDriven).toFixed(2)) : 0;
    const fuelCostPerKm = kmDriven > 0 ? parseFloat((totalFuelCost / kmDriven).toFixed(2)) : 0;
    const maintenanceCostPerKm =
      kmDriven > 0 ? parseFloat((totalMaintenanceCost / kmDriven).toFixed(2)) : 0;

    const validConsumptions = data.fuelRecords
      .map((f) => f.kmPerLiter)
      .filter((v): v is number => typeof v === "number" && v > 0);
    const avgKmPerLiter =
      validConsumptions.length > 0
        ? parseFloat(
            (validConsumptions.reduce((a, b) => a + b, 0) / validConsumptions.length).toFixed(2)
          )
        : null;

    return {
      currentKm,
      initialKm,
      kmDriven,
      totalFuelCost,
      totalMaintenanceCost,
      totalCost,
      costPerKm,
      fuelCostPerKm,
      maintenanceCostPerKm,
      avgKmPerLiter,
      fuelCount: data.fuelRecords.length,
      maintenanceCount: data.maintenanceRecords.length,
    };
  }

  public async evaluateMaintenanceAlerts(now: Date = new Date()): Promise<{
    currentKm: number;
    alerts: MaintenanceAlert[];
  }> {
    const data = await this.repo.getData();
    const allKms = [
      ...data.fuelRecords.map((f) => f.km),
      ...data.maintenanceRecords.map((m) => m.km),
    ];
    const currentKm = allKms.length > 0 ? Math.max(...allKms) : 0;
    return {
      currentKm,
      alerts: this.computeAlertsFromData(data, now),
    };
  }

  private computeAlertsFromData(
    data: { fuelRecords: FuelRecord[]; maintenanceRecords: MaintenanceRecord[] },
    now: Date
  ): MaintenanceAlert[] {
    const allRecords = [
      ...data.fuelRecords.map((f) => ({ km: f.km, date: f.date })),
      ...data.maintenanceRecords.map((m) => ({ km: m.km, date: m.date })),
    ];
    if (allRecords.length === 0) return [];

    const currentKm = Math.max(...allRecords.map((r) => r.km));
    const earliestRecord = allRecords.reduce((min, r) => (r.km < min.km ? r : min), allRecords[0]);
    const alerts: MaintenanceAlert[] = [];

    // 1. Rodízio e Alinhamento (5.000 km preventivo / 10.000 km urgente)
    const lastRodizio = [...data.maintenanceRecords]
      .filter((m) => m.type === "rodizio_alinhamento")
      .sort((a, b) => b.km - a.km)[0];
    const baseRodizioKm = lastRodizio ? lastRodizio.km : earliestRecord.km;
    const kmSinceRodizio = Math.max(0, currentKm - baseRodizioKm);

    if (kmSinceRodizio >= RODIZIO_URGENT_KM) {
      alerts.push({
        type: "rodizio_alinhamento",
        severity: "urgent",
        title: "Rodízio, Alinhamento e Balanceamento (10.000 km)",
        message: `Já se passaram **${kmSinceRodizio.toLocaleString("pt-BR")} km** desde o último registro. Agende alinhamento, balanceamento e rodízio!`,
        kmSinceLast: kmSinceRodizio,
      });
    } else if (kmSinceRodizio >= RODIZIO_WARNING_KM) {
      alerts.push({
        type: "rodizio_alinhamento",
        severity: "warning",
        title: "Rodízio de Pneus (5.000 km)",
        message: `Você rodou **${kmSinceRodizio.toLocaleString("pt-BR")} km** desde o último registro. Hora de fazer o rodízio preventivo dos pneus.`,
        kmSinceLast: kmSinceRodizio,
      });
    }

    // 2. Filtro de Cabine e Higienização do Ar (6 meses ou 10.000 km)
    const lastFiltro = [...data.maintenanceRecords]
      .filter((m) => m.type === "filtro_cabine")
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
    const baseFiltroKm = lastFiltro ? lastFiltro.km : earliestRecord.km;
    const baseFiltroDate = lastFiltro ? new Date(lastFiltro.date) : new Date(earliestRecord.date);

    const kmSinceFiltro = Math.max(0, currentKm - baseFiltroKm);
    const monthsSinceFiltro = parseFloat(
      ((now.getTime() - baseFiltroDate.getTime()) / (1000 * 60 * 60 * 24 * 30)).toFixed(1)
    );

    if (kmSinceFiltro >= FILTRO_CABINE_KM || monthsSinceFiltro >= FILTRO_CABINE_MONTHS) {
      alerts.push({
        type: "filtro_cabine",
        severity: "urgent",
        title: "Filtro de Cabine e Higienização do Ar",
        message: `Intervalo atingido (**${kmSinceFiltro.toLocaleString("pt-BR")} km** / **${monthsSinceFiltro} meses**). Recomendada troca do filtro e higienização do ar-condicionado.`,
        kmSinceLast: kmSinceFiltro,
        monthsSinceLast: monthsSinceFiltro,
      });
    }

    return alerts;
  }
}
