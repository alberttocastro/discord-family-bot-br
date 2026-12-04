import { google, sheets_v4 } from "googleapis";
import { Config } from "../config/index.js";
import { SefazParser } from "./sefazParser.js";

/**
 * Converte valores numéricos vindos do Google Sheets (números nativos ou strings PT-BR).
 */
export function parseSheetNumber(val: unknown): number {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  if (val === null || val === undefined) return 0;
  return SefazParser.parsePtBrNumber(String(val));
}

/**
 * Cria um cliente autenticado do Google Sheets via Service Account JWT.
 */
export function createGoogleSheetsClient(
  cfg: Config,
  spreadsheetId?: string
): sheets_v4.Sheets | undefined {
  const email = cfg.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = cfg.GOOGLE_PRIVATE_KEY;

  if (!email || !rawKey || !spreadsheetId) {
    return undefined;
  }

  try {
    const privateKey = rawKey.replace(/\\n/g, "\n");
    const auth = new google.auth.JWT({
      email,
      key: privateKey,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    return google.sheets({ version: "v4", auth });
  } catch (error) {
    console.error("[GoogleSheetsHelper] Falha ao autenticar no Google Sheets:", error);
    return undefined;
  }
}

export interface SheetDefinition {
  name: string;
  header?: string[];
}

/**
 * Garante que as abas informadas e seus respectivos cabeçalhos existam na planilha.
 */
export async function ensureSheetsWithHeaders(
  sheetsClient: sheets_v4.Sheets,
  spreadsheetId: string,
  definitions: SheetDefinition[]
): Promise<boolean> {
  try {
    const meta = await sheetsClient.spreadsheets.get({ spreadsheetId });
    const existing = (meta.data.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t));

    const missing = definitions.filter((d) => !existing.includes(d.name));
    if (missing.length > 0) {
      await sheetsClient.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: missing.map((d) => ({ addSheet: { properties: { title: d.name } } })),
        },
      });
    }

    for (const def of definitions) {
      if (!def.header || def.header.length === 0) continue;
      const res = await sheetsClient.spreadsheets.values.get({
        spreadsheetId,
        range: `${def.name}!A1:Z1`,
      });
      if (!res.data.values || res.data.values.length === 0) {
        await sheetsClient.spreadsheets.values.append({
          spreadsheetId,
          range: `${def.name}!A1`,
          valueInputOption: "USER_ENTERED",
          requestBody: { values: [def.header] },
        });
      }
    }

    return true;
  } catch (error) {
    console.warn("[GoogleSheetsHelper] Erro ao verificar/criar abas:", error);
    return false;
  }
}
