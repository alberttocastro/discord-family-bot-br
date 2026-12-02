import { describe, it, expect, vi } from "vitest";
import { GoogleDriveService } from "./googleDriveService.js";
import { InvoiceData } from "./sefazParser.js";
import { Config } from "../config/index.js";

describe("GoogleDriveService", () => {
  const dummyInvoice: InvoiceData = {
    establishmentName: "Mercado Teste",
    cnpj: "00.000.000/0001-00",
    totalAmount: 100.0,
    itemsCount: 1,
    items: [
      {
        name: "Item 1",
        quantity: 1,
        unit: "UN",
        unitPrice: 100.0,
        totalPrice: 100.0,
      },
    ],
  };

  it("deve operar em modo simulado/offline se credenciais do Google não forem informadas", async () => {
    const unconfiguredConfig: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      DISCORD_TOKEN: "dummy",
    };

    const service = new GoogleDriveService(unconfiguredConfig);
    expect(service.isConfigured()).toBe(false);

    const result = await service.syncInvoice(dummyInvoice);
    expect(result.isSimulated).toBe(true);
    expect(result.rowsAdded).toBe(1);
  });

  it("deve criar a aba 'Notas Fiscais' quando ausente, gravar cabeçalho/itens e enviar comprovante ao Drive", async () => {
    const mockSheetsClient = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: { sheets: [{ properties: { title: "Página1" } }] },
        }),
        batchUpdate: vi.fn().mockResolvedValue({}),
        values: {
          get: vi.fn().mockResolvedValue({ data: { values: [] } }),
          append: vi.fn().mockResolvedValue({}),
        },
      },
    } as any;

    const mockDriveClient = {
      files: {
        create: vi.fn().mockResolvedValue({
          data: { id: "file-123", webViewLink: "https://drive.google.com/file/d/file-123/view" },
        }),
      },
    } as any;

    const configured: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      DISCORD_TOKEN: "dummy",
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-abc",
      GOOGLE_DRIVE_FOLDER_ID: "folder-xyz",
    };

    const service = new GoogleDriveService(configured, {
      sheetsClient: mockSheetsClient,
      driveClient: mockDriveClient,
    });

    const result = await service.syncInvoice(dummyInvoice);

    expect(result.isSimulated).toBe(false);
    expect(result.sheetAppended).toBe(true);
    expect(result.fileCreated).toBe(true);
    expect(result.fileId).toBe("file-123");
    expect(result.fileUrl).toBe("https://drive.google.com/file/d/file-123/view");

    // Deve ter criado a aba 'Notas Fiscais'
    expect(mockSheetsClient.spreadsheets.batchUpdate).toHaveBeenCalledWith({
      spreadsheetId: "sheet-abc",
      requestBody: {
        requests: [{ addSheet: { properties: { title: "Notas Fiscais" } } }],
      },
    });

    // Deve ter inserido cabeçalho + linhas dos itens (2 appends)
    expect(mockSheetsClient.spreadsheets.values.append).toHaveBeenCalledTimes(2);
    expect(mockDriveClient.files.create).toHaveBeenCalledTimes(1);
  });

  it("não deve recriar aba nem cabeçalho quando 'Notas Fiscais' já existir populada", async () => {
    const mockSheetsClient = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: { sheets: [{ properties: { title: "Notas Fiscais" } }] },
        }),
        batchUpdate: vi.fn(),
        values: {
          get: vi.fn().mockResolvedValue({ data: { values: [["Data", "Estabelecimento"]] } }),
          append: vi.fn().mockResolvedValue({}),
        },
      },
    } as any;

    const configured: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      DISCORD_TOKEN: "dummy",
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-abc",
    };

    const service = new GoogleDriveService(configured, {
      sheetsClient: mockSheetsClient,
    });

    const result = await service.syncInvoice(dummyInvoice);

    expect(result.sheetAppended).toBe(true);
    expect(result.fileCreated).toBe(false);
    expect(mockSheetsClient.spreadsheets.batchUpdate).not.toHaveBeenCalled();
    expect(mockSheetsClient.spreadsheets.values.append).toHaveBeenCalledTimes(1);
  });
});
