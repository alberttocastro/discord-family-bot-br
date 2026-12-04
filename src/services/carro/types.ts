export type FuelType = "gasolina" | "etanol";

export type MaintenanceType =
  | "rodizio_alinhamento"
  | "filtro_cabine"
  | "troca_oleo"
  | "revisao"
  | "outro";

export interface FuelRecord {
  id: string;
  date: string;
  km: number;
  liters: number;
  totalValue: number;
  pricePerLiter: number;
  fuelType: FuelType;
  kmPerLiter?: number;
  station?: string;
  author: string;
}

export interface MaintenanceRecord {
  id: string;
  date: string;
  km: number;
  type: MaintenanceType;
  totalValue: number;
  description?: string;
  author: string;
}

export interface CarroData {
  fuelRecords: FuelRecord[];
  maintenanceRecords: MaintenanceRecord[];
}

export interface CostPerKmSummary {
  currentKm: number;
  initialKm: number;
  kmDriven: number;
  totalFuelCost: number;
  totalMaintenanceCost: number;
  totalCost: number;
  costPerKm: number;
  fuelCostPerKm: number;
  maintenanceCostPerKm: number;
  avgKmPerLiter: number | null;
  fuelCount: number;
  maintenanceCount: number;
}

export interface MaintenanceAlert {
  type: "rodizio_alinhamento" | "filtro_cabine";
  severity: "warning" | "urgent";
  title: string;
  message: string;
  kmSinceLast: number;
  monthsSinceLast?: number;
}
