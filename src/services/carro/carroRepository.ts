import { sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
import {
  createGoogleSheetsClient,
  ensureSheetsWithHeaders,
  parseSheetNumber,
} from "../googleSheetsHelper.js";
import { CarroData, FuelRecord, FuelType, MaintenanceRecord, MaintenanceType } from "./types.js";

export interface ICarroRepository {
  getData(): Promise<CarroData>;
  addFuelRecord(record: FuelRecord): Promise<void>;
  addMaintenanceRecord(record: MaintenanceRecord): Promise<void>;
}

export class InMemoryCarroRepository implements ICarroRepository {
  private data: CarroData = {
    fuelRecords: [],
    maintenanceRecords: [],
  };

  async getData(): Promise<CarroData> {
    return {
      fuelRecords: [...this.data.fuelRecords],
      maintenanceRecords: [...this.data.maintenanceRecords],
    };
  }

  async addFuelRecord(record: FuelRecord): Promise<void> {
    this.data.fuelRecords.push(record);
  }

  async addMaintenanceRecord(record: MaintenanceRecord): Promise<void> {
    this.data.maintenanceRecords.push(record);
  }
}

export class GoogleSheetsCarroRepository implements ICarroRepository {
  private static readonly FUEL_SHEET = "Carro Abastecimentos";
  private static readonly MAINT_SHEET = "Carro Manutenções";

  private config: Config;
  private sheetsClient?: sheets_v4.Sheets;
  private spreadsheetId?: string;
  private sheetsEnsured = false;
  private fallback = new InMemoryCarroRepository();

  constructor(customConfig?: Config, customClient?: sheets_v4.Sheets) {
    this.config = customConfig || globalConfig;
    this.spreadsheetId = this.config.GOOGLE_SHEETS_SPREADSHEET_ID;
    this.sheetsClient =
      customClient || createGoogleSheetsClient(this.config, this.spreadsheetId);
  }

  public isConfigured(): boolean {
    return Boolean(this.sheetsClient && this.spreadsheetId);
  }

  private async ensureSheetsExist(): Promise<void> {
    if (this.sheetsEnsured || !this.sheetsClient || !this.spreadsheetId) return;
    this.sheetsEnsured = await ensureSheetsWithHeaders(this.sheetsClient, this.spreadsheetId, [
      {
        name: GoogleSheetsCarroRepository.FUEL_SHEET,
        header: [
          "ID",
          "Data",
          "KM",
          "Litros",
          "Valor Total",
          "Preço/L",
          "Combustível",
          "km/L",
          "Posto",
          "Autor",
        ],
      },
      {
        name: GoogleSheetsCarroRepository.MAINT_SHEET,
        header: ["ID", "Data", "KM", "Tipo", "Valor Total", "Descrição", "Autor"],
      },
    ]);
  }

  async getData(): Promise<CarroData> {
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return this.fallback.getData();
    }

    try {
      await this.ensureSheetsExist();
      const [fuelRes, maintRes] = await Promise.all([
        this.sheetsClient.spreadsheets.values.get({
          spreadsheetId: this.spreadsheetId,
          range: `${GoogleSheetsCarroRepository.FUEL_SHEET}!A2:J`,
          valueRenderOption: "UNFORMATTED_VALUE",
        }),
        this.sheetsClient.spreadsheets.values.get({
          spreadsheetId: this.spreadsheetId,
          range: `${GoogleSheetsCarroRepository.MAINT_SHEET}!A2:G`,
          valueRenderOption: "UNFORMATTED_VALUE",
        }),
      ]);

      const fuelRecords: FuelRecord[] = (fuelRes.data.values || [])
        .filter((row) => row.length >= 7)
        .map((row) => ({
          id: String(row[0]),
          date: String(row[1]),
          km: parseSheetNumber(row[2]),
          liters: parseSheetNumber(row[3]),
          totalValue: parseSheetNumber(row[4]),
          pricePerLiter: parseSheetNumber(row[5]),
          fuelType: (row[6] === "etanol" ? "etanol" : "gasolina") as FuelType,
          kmPerLiter: row[7] !== undefined && row[7] !== "" ? parseSheetNumber(row[7]) : undefined,
          station: row[8] ? String(row[8]) : undefined,
          author: String(row[9] || "Usuário"),
        }));

      const maintenanceRecords: MaintenanceRecord[] = (maintRes.data.values || [])
        .filter((row) => row.length >= 5)
        .map((row) => ({
          id: String(row[0]),
          date: String(row[1]),
          km: parseSheetNumber(row[2]),
          type: (row[3] || "outro") as MaintenanceType,
          totalValue: parseSheetNumber(row[4]),
          description: row[5] ? String(row[5]) : undefined,
          author: String(row[6] || "Usuário"),
        }));

      return { fuelRecords, maintenanceRecords };
    } catch (error) {
      console.error("[GoogleSheetsCarroRepository] Erro ao ler dados:", error);
      return this.fallback.getData();
    }
  }

  async addFuelRecord(record: FuelRecord): Promise<void> {
    await this.fallback.addFuelRecord(record);
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return;
    }

    await this.ensureSheetsExist();
    await this.sheetsClient.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${GoogleSheetsCarroRepository.FUEL_SHEET}!A:J`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            record.id,
            record.date,
            record.km,
            record.liters,
            record.totalValue,
            record.pricePerLiter,
            record.fuelType,
            record.kmPerLiter ?? "",
            record.station || "",
            record.author,
          ],
        ],
      },
    });
  }

  async addMaintenanceRecord(record: MaintenanceRecord): Promise<void> {
    await this.fallback.addMaintenanceRecord(record);
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return;
    }

    await this.ensureSheetsExist();
    await this.sheetsClient.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${GoogleSheetsCarroRepository.MAINT_SHEET}!A:G`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            record.id,
            record.date,
            record.km,
            record.type,
            record.totalValue,
            record.description || "",
            record.author,
          ],
        ],
      },
    });
  }
}
