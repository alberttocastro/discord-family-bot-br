export type UtilityType = "luz" | "agua";

export interface UtilityReading {
  id: string;
  date: string;
  type: UtilityType;
  unit: "kWh" | "m³";
  consumption: number;
  value: number;
  days: number;
  dailyAverage: number;
  note?: string;
  author: string;
}

export interface RegisterReadingResult {
  reading: UtilityReading;
  historicalDailyAverage: number | null;
  variationPercent: number | null;
  isAboveThreshold: boolean;
}

export interface UtilitySummary {
  type: UtilityType;
  label: string;
  unit: "kWh" | "m³";
  totalRecords: number;
  latest?: UtilityReading;
  averageDailyConsumption: number;
  averageMonthlyValue: number;
}
