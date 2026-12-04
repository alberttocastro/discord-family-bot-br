import { google, sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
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
      console.error("[GoogleSheetsCarroRepository] Falha ao autenticar:", error);
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.sheetsClient && this.spreadsheetId);
  }

  private async ensureSheetsExist(): Promise<void> {
    if (this.sheetsEnsured || !this.sheetsClient || !this.spreadsheetId) return;

    try {
      const meta = await this.sheetsClient.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
      });
      const existing = (meta.data.sheets || [])
        .map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t));

      const required = [
        GoogleSheetsCarroRepository.FUEL_SHEET,
        GoogleSheetsCarroRepository.MAINT_SHEET,
      ];
      const missing = required.filter((title) => !existing.includes(title));

      if (missing.length > 0) {
        await this.sheetsClient.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
          },
        });
      }

      await this.ensureHeader(GoogleSheetsCarroRepository.FUEL_SHEET, [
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
      ]);

      await this.ensureHeader(GoogleSheetsCarroRepository.MAINT_SHEET, [
        "ID",
        "Data",
        "KM",
        "Tipo",
        "Valor Total",
        "Descrição",
        "Autor",
      ]);

      this.sheetsEnsured = true;
    } catch (error) {
      console.warn("[GoogleSheetsCarroRepository] Erro ao verificar abas do carro:", error);
    }
  }

  private async ensureHeader(sheetName: string, header: string[]): Promise<void> {
    if (!this.sheetsClient || !this.spreadsheetId) return;
    const res = await this.sheetsClient.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${sheetName}!A1:J1`,
    });
    if (!res.data.values || res.data.values.length === 0) {
      await this.sheetsClient.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [header] },
      });
    }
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
        }),
        this.sheetsClient.spreadsheets.values.get({
          spreadsheetId: this.spreadsheetId,
          range: `${GoogleSheetsCarroRepository.MAINT_SHEET}!A2:G`,
        }),
      ]);

      const fuelRecords: FuelRecord[] = (fuelRes.data.values || [])
        .filter((row) => row.length >= 7)
        .map((row) => ({
          id: String(row[0]),
          date: String(row[1]),
          km: Number(row[2]) || 0,
          liters: Number(row[3]) || 0,
          totalValue: Number(row[4]) || 0,
          pricePerLiter: Number(row[5]) || 0,
          fuelType: (row[6] === "etanol" ? "etanol" : "gasolina") as FuelType,
          kmPerLiter: row[7] ? Number(row[7]) : undefined,
          station: row[8] ? String(row[8]) : undefined,
          author: String(row[9] || "Usuário"),
        }));

      const maintenanceRecords: MaintenanceRecord[] = (maintRes.data.values || [])
        .filter((row) => row.length >= 5)
        .map((row) => ({
          id: String(row[0]),
          date: String(row[1]),
          km: Number(row[2]) || 0,
          type: (row[3] || "outro") as MaintenanceType,
          totalValue: Number(row[4]) || 0,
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
