import { describe, it, expect, vi } from "vitest";
import { SaudeService, parseHealthDate } from "./saudeService.js";
import { GoogleSheetsSaudeRepository, InMemorySaudeRepository } from "./saudeRepository.js";
import { SaudeDriveService } from "./saudeDriveService.js";
import { GoogleCalendarService } from "../googleCalendarService.js";
import { Config } from "../../config/index.js";

describe("SaudeService", () => {
  it("deve interpretar datas no formato BR e rejeitar datas inválidas", () => {
    const dt = parseHealthDate("20/12/2026 14:30");
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(11);
    expect(dt.getDate()).toBe(20);
    expect(dt.getHours()).toBe(14);
    expect(dt.getMinutes()).toBe(30);

    expect(() => parseHealthDate("data-invalida")).toThrow("Data inválida");
  });

  it("deve registrar consulta realizada com upload de arquivo no Drive", async () => {
    const repo = new InMemorySaudeRepository();
    const driveService = new SaudeDriveService({ NODE_ENV: "test", PORT: 8080 });
    const uploadSpy = vi.spyOn(driveService, "uploadAttachmentFromUrl").mockResolvedValue({
      uploaded: true,
      fileId: "drv-1",
      webViewLink: "https://drive.google.com/file/d/drv-1/view",
      isSimulated: false,
    });
    const calendarService = new GoogleCalendarService({ NODE_ENV: "test", PORT: 8080 });

    const service = new SaudeService(repo, driveService, calendarService);
    const res = await service.registerDone({
      type: "exame",
      title: "Hemograma Completo",
      dateStr: "01/12/2026",
      patient: "Albertto",
      attachmentUrl: "https://cdn.discordapp.com/attachments/1/2/hemograma.pdf",
      attachmentName: "hemograma.pdf",
      author: "Albertto",
    });

    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(res.record.status).toBe("realizado");
    expect(res.record.driveFileUrl).toBe("https://drive.google.com/file/d/drv-1/view");
  });

  it("deve bloquear URLs de anexo fora do Discord CDN (anti-SSRF)", async () => {
    const driveService = new SaudeDriveService({
      NODE_ENV: "test",
      PORT: 8080,
      GOOGLE_DRIVE_FOLDER_ID: "folder-1",
    });

    await expect(
      driveService.uploadAttachmentFromUrl({
        url: "http://169.254.169.254/latest/meta-data",
        fileName: "hack.txt",
      })
    ).rejects.toThrow("URL do anexo não permitida");
  });

  it("deve agendar exame futuro no Google Calendar e gerar lembretes próximos e anuais", async () => {
    const repo = new InMemorySaudeRepository();
    const driveService = new SaudeDriveService({ NODE_ENV: "test", PORT: 8080 });
    const calendarService = new GoogleCalendarService({ NODE_ENV: "test", PORT: 8080 });
    vi.spyOn(calendarService, "createEvent").mockResolvedValue({
      created: true,
      eventId: "cal-1",
      htmlLink: "https://calendar.google.com/event?eid=cal-1",
      isSimulated: false,
    });

    const service = new SaudeService(repo, driveService, calendarService);

    // 1. Exame agendado para daqui 3 dias (base: 2026-12-04)
    const scheduled = await service.scheduleFuture({
      type: "exame",
      title: "Ultrassom",
      dateStr: "07/12/2026 10:00",
      patient: "Esposa",
      author: "Albertto",
    });
    expect(scheduled.record.calendarEventId).toBe("cal-1");

    // 2. Consulta realizada há quase 1 ano (10/12/2025 -> retorno em 10/12/2026, daqui 6 dias)
    await service.registerDone({
      type: "consulta",
      title: "Cardiologista",
      dateStr: "10/12/2025",
      patient: "Albertto",
      author: "Albertto",
    });

    const reminders = await service.evaluateUpcomingReminders(new Date("2026-12-04T12:00:00Z"), 7);
    expect(reminders).toHaveLength(2);
    expect(reminders.some((r) => r.kind === "agendado" && r.record.title === "Ultrassom")).toBe(true);
    expect(reminders.some((r) => r.kind === "retorno_anual" && r.record.title === "Cardiologista")).toBe(true);
  });

  it("deve persistir e filtrar registros no GoogleSheetsSaudeRepository", async () => {
    const mockSheets = {
      spreadsheets: {
        get: vi.fn().mockResolvedValue({
          data: { sheets: [{ properties: { title: "Saúde" } }] },
        }),
        batchUpdate: vi.fn(),
        values: {
          get: vi
            .fn()
            .mockResolvedValueOnce({ data: { values: [["ID"]] } })
            .mockResolvedValueOnce({
              data: {
                values: [
                  [
                    "s1",
                    "2026-12-04T10:00:00Z",
                    "vacina",
                    "realizado",
                    "Gripe",
                    "2026-12-01T10:00:00Z",
                    "Albertto",
                    "Posto",
                    "",
                    "",
                    "",
                    "",
                    "Albertto",
                  ],
                ],
              },
            }),
          append: vi.fn().mockResolvedValue({}),
        },
      },
    } as any;

    const cfg: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-123",
    };

    const repo = new GoogleSheetsSaudeRepository(cfg, mockSheets);
    const records = await repo.getRecords({ patient: "albertto", type: "vacina" });
    expect(records).toHaveLength(1);
    expect(records[0].title).toBe("Gripe");
  });
});
