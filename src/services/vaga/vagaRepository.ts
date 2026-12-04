import { google, sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";

export interface ParkingSpot {
  local: string;
  piso?: string;
  setor?: string;
  observacao?: string;
  fotoUrl?: string;
  savedBy: string;
  savedAt: string;
}

export interface IVagaRepository {
  saveLatest(spot: ParkingSpot): Promise<void>;
  getLatest(): Promise<ParkingSpot | null>;
}

export class InMemoryVagaRepository implements IVagaRepository {
  private spots: ParkingSpot[] = [];

  async saveLatest(spot: ParkingSpot): Promise<void> {
    this.spots.push(spot);
  }

  async getLatest(): Promise<ParkingSpot | null> {
    if (this.spots.length === 0) return null;
    return this.spots[this.spots.length - 1];
  }
}

export class GoogleSheetsVagaRepository implements IVagaRepository {
  private static readonly SHEET_NAME = "Vagas";
  private config: Config;
  private sheetsClient?: sheets_v4.Sheets;
  private spreadsheetId?: string;
  private sheetEnsured = false;
  private fallback = new InMemoryVagaRepository();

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
      console.error("[GoogleSheetsVagaRepository] Falha ao autenticar:", error);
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
      const titles = (meta.data.sheets || [])
        .map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t));

      if (!titles.includes(GoogleSheetsVagaRepository.SHEET_NAME)) {
        await this.sheetsClient.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: [
              { addSheet: { properties: { title: GoogleSheetsVagaRepository.SHEET_NAME } } },
            ],
          },
        });
      }

      const headerRes = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${GoogleSheetsVagaRepository.SHEET_NAME}!A1:G1`,
      });
      if (!headerRes.data.values || headerRes.data.values.length === 0) {
        await this.sheetsClient.spreadsheets.values.append({
          spreadsheetId: this.spreadsheetId,
          range: `${GoogleSheetsVagaRepository.SHEET_NAME}!A1`,
          valueInputOption: "USER_ENTERED",
          requestBody: {
            values: [["Data/Hora", "Local", "Piso", "Setor", "Observação", "Foto URL", "Autor"]],
          },
        });
      }

      this.sheetEnsured = true;
    } catch (error) {
      console.warn("[GoogleSheetsVagaRepository] Erro ao verificar aba Vagas:", error);
    }
  }

  async saveLatest(spot: ParkingSpot): Promise<void> {
    await this.fallback.saveLatest(spot);
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return;
    }

    await this.ensureSheetExists();
    await this.sheetsClient.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${GoogleSheetsVagaRepository.SHEET_NAME}!A:G`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            spot.savedAt,
            spot.local,
            spot.piso || "",
            spot.setor || "",
            spot.observacao || "",
            spot.fotoUrl || "",
            spot.savedBy,
          ],
        ],
      },
    });
  }

  async getLatest(): Promise<ParkingSpot | null> {
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return this.fallback.getLatest();
    }

    try {
      await this.ensureSheetExists();
      const res = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${GoogleSheetsVagaRepository.SHEET_NAME}!A2:G`,
      });
      const rows = res.data.values || [];
      if (rows.length === 0) {
        return this.fallback.getLatest();
      }
      const last = rows[rows.length - 1];
      return {
        savedAt: last[0] || "",
        local: last[1] || "Estacionamento",
        piso: last[2] || undefined,
        setor: last[3] || undefined,
        observacao: last[4] || undefined,
        fotoUrl: last[5] || undefined,
        savedBy: last[6] || "Usuário",
      };
    } catch (error) {
      console.error("[GoogleSheetsVagaRepository] Erro ao ler última vaga:", error);
      return this.fallback.getLatest();
    }
  }
}
