import { google, sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
import { SefazParser } from "../sefazParser.js";
import { UtilityReading, UtilityType } from "./types.js";

function parseSheetNumber(val: unknown): number {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  if (val === null || val === undefined) return 0;
  return SefazParser.parsePtBrNumber(String(val));
}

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

    if (customClient) {
      this.sheetsClient = customClient;
    } else {
      this.initializeClient();
    }
  }

  private initializeClient(): void {
    const email = this.config.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const rawKey = this.config.GOOGLE_PRIVATE_KEY;

    if (!email || !rawKey || !this.spreadsheetId) {
      return;
    }

    try {
      const privateKey = rawKey.replace(/\\n/g, "\n");
      const auth = new google.auth.JWT({
        email,
        key: privateKey,
        scopes: ["https://www.googleapis.com/auth/spreadsheets"],
      });
      this.sheetsClient = google.sheets({ version: "v4", auth });
    } catch (error) {
      console.error("[GoogleSheetsConsumoRepository] Falha ao autenticar:", error);
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.sheetsClient && this.spreadsheetId);
  }

  private async ensureSheetExists(): Promise<void> {
    if (this.sheetEnsured || !this.sheetsClient || !this.spreadsheetId) return;

    try {
      const meta = await this.sheetsClient.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
      });
      const existing = (meta.data.sheets || [])
        .map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t));

      if (!existing.includes(GoogleSheetsConsumoRepository.SHEET_NAME)) {
        await this.sheetsClient.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: [
              { addSheet: { properties: { title: GoogleSheetsConsumoRepository.SHEET_NAME } } },
            ],
          },
        });
      }

      const headerRes = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${GoogleSheetsConsumoRepository.SHEET_NAME}!A1:J1`,
      });
      if (!headerRes.data.values || headerRes.data.values.length === 0) {
        await this.sheetsClient.spreadsheets.values.append({
          spreadsheetId: this.spreadsheetId,
          range: `${GoogleSheetsConsumoRepository.SHEET_NAME}!A1`,
          valueInputOption: "USER_ENTERED",
          requestBody: {
            values: [
              [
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
            ],
          },
        });
      }

      this.sheetEnsured = true;
    } catch (error) {
      console.warn("[GoogleSheetsConsumoRepository] Erro ao verificar aba:", error);
    }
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
