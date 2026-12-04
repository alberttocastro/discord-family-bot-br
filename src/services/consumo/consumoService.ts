import { randomUUID } from "node:crypto";
import { GoogleSheetsConsumoRepository, IConsumoRepository } from "./consumoRepository.js";
import { RegisterReadingResult, UtilityReading, UtilitySummary, UtilityType } from "./types.js";

export const ANOMALY_THRESHOLD_PERCENT = 20;

const UTILITY_META: Record<UtilityType, { label: string; unit: "kWh" | "m³" }> = {
  luz: { label: "Energia Elétrica (Coelba)", unit: "kWh" },
  agua: { label: "Água e Esgoto (Embasa)", unit: "m³" },
};

export class ConsumoService {
  private repo: IConsumoRepository;

  constructor(repo: IConsumoRepository = new GoogleSheetsConsumoRepository()) {
    this.repo = repo;
  }

  public async registerReading(input: {
    type: UtilityType;
    consumption: number;
    value: number;
    days?: number;
    note?: string;
    author: string;
    now?: Date;
  }): Promise<RegisterReadingResult> {
    if (input.consumption <= 0 || input.value <= 0) {
      throw new Error("Consumo e valor da fatura devem ser maiores que zero.");
    }

    const now = input.now || new Date();
    const previousReadings = await this.repo.getReadings(input.type);
    const sorted = [...previousReadings].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    const latestPrev = sorted[sorted.length - 1];

    let days = input.days && input.days > 0 ? Math.round(input.days) : 30;
    if (!input.days && latestPrev) {
      const diffMs = now.getTime() - new Date(latestPrev.date).getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      days = diffDays >= 1 ? diffDays : 30;
    }

    const dailyAverage = parseFloat((input.consumption / days).toFixed(2));
    const reading: UtilityReading = {
      id: randomUUID(),
      date: now.toISOString(),
      type: input.type,
      unit: UTILITY_META[input.type].unit,
      consumption: input.consumption,
      value: input.value,
      days,
      dailyAverage,
      note: input.note,
      author: input.author,
    };

    await this.repo.addReading(reading);

    let historicalDailyAverage: number | null = null;
    let variationPercent: number | null = null;
    let isAboveThreshold = false;

    if (previousReadings.length > 0) {
      const avg =
        previousReadings.reduce((sum, r) => sum + r.dailyAverage, 0) / previousReadings.length;
      historicalDailyAverage = parseFloat(avg.toFixed(2));
      if (historicalDailyAverage > 0) {
        variationPercent = parseFloat(
          (((dailyAverage - historicalDailyAverage) / historicalDailyAverage) * 100).toFixed(1)
        );
        isAboveThreshold = variationPercent >= ANOMALY_THRESHOLD_PERCENT;
      }
    }

    return {
      reading,
      historicalDailyAverage,
      variationPercent,
      isAboveThreshold,
    };
  }

  public async getSummary(type?: UtilityType): Promise<UtilitySummary[]> {
    const typesToInclude: UtilityType[] = type ? [type] : ["luz", "agua"];
    const allReadings = await this.repo.getReadings(type);

    return typesToInclude.map((t) => {
      const filtered = allReadings
        .filter((r) => r.type === t)
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      const meta = UTILITY_META[t];
      const latest = filtered[filtered.length - 1];
      const averageDailyConsumption =
        filtered.length > 0
          ? parseFloat(
              (filtered.reduce((s, r) => s + r.dailyAverage, 0) / filtered.length).toFixed(2)
            )
          : 0;
      const averageMonthlyValue =
        filtered.length > 0
          ? parseFloat((filtered.reduce((s, r) => s + r.value, 0) / filtered.length).toFixed(2))
          : 0;

      return {
        type: t,
        label: meta.label,
        unit: meta.unit,
        totalRecords: filtered.length,
        latest,
        averageDailyConsumption,
        averageMonthlyValue,
      };
    });
  }
}
