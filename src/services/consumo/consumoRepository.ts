import { sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
import {
  createGoogleSheetsClient,
  ensureSheetsWithHeaders,
  parseSheetNumber,
} from "../googleSheetsHelper.js";
import { UtilityReading, UtilityType } from "./types.js";

export interface IConsumoRepository {
  getReadings(type?: UtilityType): Promise<UtilityReading[]>;
  addReading(reading: UtilityReading): Promise<void>;
}

export class InMemoryConsumoRepository implements IConsumoRepository {
  private readings: UtilityReading[] = [];

  async getReadings(type?: UtilityType): Promise<UtilityReading[]> {
    if (!type) return [...this.readings];
    return this.readings.filter((r) => r.type === type);
  }

  async addReading(reading: UtilityReading): Promise<void> {
    this.readings.push(reading);
  }
}

export class GoogleSheetsConsumoRepository implements IConsumoRepository {
  private static readonly SHEET_NAME = "Consumo Utilidades";

  private config: Config;
  private sheetsClient?: sheets_v4.Sheets;
  private spreadsheetId?: string;
  private sheetEnsured = false;
  private fallback = new InMemoryConsumoRepository();

  constructor(customConfig?: Config, customClient?: sheets_v4.Sheets) {
    this.config = customConfig || globalConfig;
    this.spreadsheetId = this.config.GOOGLE_SHEETS_SPREADSHEET_ID;
    this.sheetsClient =
      customClient || createGoogleSheetsClient(this.config, this.spreadsheetId);
  }

  public isConfigured(): boolean {
    return Boolean(this.sheetsClient && this.spreadsheetId);
  }

  private async ensureSheetExists(): Promise<void> {
    if (this.sheetEnsured || !this.sheetsClient || !this.spreadsheetId) return;
    this.sheetEnsured = await ensureSheetsWithHeaders(this.sheetsClient, this.spreadsheetId, [
      {
        name: GoogleSheetsConsumoRepository.SHEET_NAME,
        header: [
          "ID",
          "Data",
          "Tipo",
          "Unidade",
          "Consumo",
          "Valor (R$)",
          "Dias",
          "Média Diária",
          "Observação",
          "Autor",
        ],
      },
    ]);
  }

  async getReadings(type?: UtilityType): Promise<UtilityReading[]> {
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return this.fallback.getReadings(type);
    }

    try {
      await this.ensureSheetExists();
      const res = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${GoogleSheetsConsumoRepository.SHEET_NAME}!A2:J`,
        valueRenderOption: "UNFORMATTED_VALUE",
      });

      const readings: UtilityReading[] = (res.data.values || [])
        .filter((row) => row.length >= 8)
        .map((row) => {
          const parsedType: UtilityType = row[2] === "agua" ? "agua" : "luz";
          return {
            id: String(row[0]),
            date: String(row[1]),
            type: parsedType,
            unit: (parsedType === "agua" ? "m³" : "kWh") as "kWh" | "m³",
            consumption: parseSheetNumber(row[4]),
            value: parseSheetNumber(row[5]),
            days: parseSheetNumber(row[6]) || 30,
            dailyAverage: parseSheetNumber(row[7]),
            note: row[8] ? String(row[8]) : undefined,
            author: String(row[9] || "Usuário"),
          };
        });

      return type ? readings.filter((r) => r.type === type) : readings;
    } catch (error) {
      console.error("[GoogleSheetsConsumoRepository] Erro ao ler leituras:", error);
      return this.fallback.getReadings(type);
    }
  }

  async addReading(reading: UtilityReading): Promise<void> {
    await this.fallback.addReading(reading);
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return;
    }

    await this.ensureSheetExists();
    await this.sheetsClient.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${GoogleSheetsConsumoRepository.SHEET_NAME}!A:J`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            reading.id,
            reading.date,
            reading.type,
            reading.unit,
            reading.consumption,
            reading.value,
            reading.days,
            reading.dailyAverage,
            reading.note || "",
            reading.author,
          ],
        ],
      },
    });
  }
}
