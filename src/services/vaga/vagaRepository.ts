import { sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
import { createGoogleSheetsClient, ensureSheetsWithHeaders } from "../googleSheetsHelper.js";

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
        name: GoogleSheetsVagaRepository.SHEET_NAME,
        header: ["Data/Hora", "Local", "Piso", "Setor", "Observação", "Foto URL", "Autor"],
      },
    ]);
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
