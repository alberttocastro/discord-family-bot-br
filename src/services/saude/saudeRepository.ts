import { sheets_v4 } from "googleapis";
import { Config, config as globalConfig } from "../../config/index.js";
import { createGoogleSheetsClient, ensureSheetsWithHeaders } from "../googleSheetsHelper.js";
import { HealthRecord, HealthRecordStatus, HealthRecordType } from "./types.js";

export interface ISaudeRepository {
  getRecords(filters?: { patient?: string; type?: HealthRecordType }): Promise<HealthRecord[]>;
  addRecord(record: HealthRecord): Promise<void>;
}

export class InMemorySaudeRepository implements ISaudeRepository {
  private records: HealthRecord[] = [];

  async getRecords(filters?: {
    patient?: string;
    type?: HealthRecordType;
  }): Promise<HealthRecord[]> {
    return this.records.filter((r) => {
      if (filters?.type && r.type !== filters.type) return false;
      if (
        filters?.patient &&
        (!r.patient || !r.patient.toLowerCase().includes(filters.patient.toLowerCase()))
      ) {
        return false;
      }
      return true;
    });
  }

  async addRecord(record: HealthRecord): Promise<void> {
    this.records.push(record);
  }
}

export class GoogleSheetsSaudeRepository implements ISaudeRepository {
  private static readonly SHEET_NAME = "Saúde";

  private config: Config;
  private sheetsClient?: sheets_v4.Sheets;
  private spreadsheetId?: string;
  private sheetEnsured = false;
  private fallback = new InMemorySaudeRepository();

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
        name: GoogleSheetsSaudeRepository.SHEET_NAME,
        header: [
          "ID",
          "Criado Em",
          "Tipo",
          "Status",
          "Título",
          "Data Evento",
          "Paciente",
          "Local",
          "Observações",
          "Arquivo Drive",
          "Calendar Event ID",
          "Calendar Link",
          "Autor",
        ],
      },
    ]);
  }

  async getRecords(filters?: {
    patient?: string;
    type?: HealthRecordType;
  }): Promise<HealthRecord[]> {
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return this.fallback.getRecords(filters);
    }

    try {
      await this.ensureSheetExists();
      const res = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${GoogleSheetsSaudeRepository.SHEET_NAME}!A2:M`,
      });

      const records: HealthRecord[] = (res.data.values || [])
        .filter((row) => row.length >= 6)
        .map((row) => ({
          id: String(row[0]),
          createdAt: String(row[1]),
          type: (row[2] || "consulta") as HealthRecordType,
          status: (row[3] || "realizado") as HealthRecordStatus,
          title: String(row[4]),
          date: String(row[5]),
          patient: row[6] ? String(row[6]) : undefined,
          location: row[7] ? String(row[7]) : undefined,
          notes: row[8] ? String(row[8]) : undefined,
          driveFileUrl: row[9] ? String(row[9]) : undefined,
          calendarEventId: row[10] ? String(row[10]) : undefined,
          calendarLink: row[11] ? String(row[11]) : undefined,
          author: String(row[12] || "Usuário"),
        }));

      return records.filter((r) => {
        if (filters?.type && r.type !== filters.type) return false;
        if (
          filters?.patient &&
          (!r.patient || !r.patient.toLowerCase().includes(filters.patient.toLowerCase()))
        ) {
          return false;
        }
        return true;
      });
    } catch (error) {
      console.error("[GoogleSheetsSaudeRepository] Erro ao ler registros:", error);
      return this.fallback.getRecords(filters);
    }
  }

  async addRecord(record: HealthRecord): Promise<void> {
    await this.fallback.addRecord(record);
    if (!this.isConfigured() || !this.sheetsClient || !this.spreadsheetId) {
      return;
    }

    await this.ensureSheetExists();
    await this.sheetsClient.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${GoogleSheetsSaudeRepository.SHEET_NAME}!A:M`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            record.id,
            record.createdAt,
            record.type,
            record.status,
            record.title,
            record.date,
            record.patient || "",
            record.location || "",
            record.notes || "",
            record.driveFileUrl || "",
            record.calendarEventId || "",
            record.calendarLink || "",
            record.author,
          ],
        ],
      },
    });
  }
}
