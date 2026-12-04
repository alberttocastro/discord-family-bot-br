import { describe, it, expect, vi } from "vitest";
import { GoogleCalendarService } from "./googleCalendarService.js";
import { Config } from "../config/index.js";

describe("GoogleCalendarService", () => {
  it("deve operar em modo simulado quando credenciais não estiverem configuradas", async () => {
    const cfg: Config = { NODE_ENV: "test", PORT: 8080 };
    const service = new GoogleCalendarService(cfg);

    expect(service.isConfigured()).toBe(false);
    const res = await service.createEvent({
      summary: "Exame de Sangue",
      startDateTime: new Date("2026-12-20T11:00:00Z"),
    });

    expect(res.isSimulated).toBe(true);
    expect(res.created).toBe(false);
  });

  it("deve criar evento no Google Calendar quando cliente estiver configurado", async () => {
    const mockCalendar = {
      events: {
        insert: vi.fn().mockResolvedValue({
          data: {
            id: "evt-123",
            htmlLink: "https://calendar.google.com/event?eid=evt-123",
          },
        }),
      },
    } as any;

    const cfg: Config = {
      NODE_ENV: "test",
      PORT: 8080,
      GOOGLE_CALENDAR_ID: "familia@group.calendar.google.com",
    };

    const service = new GoogleCalendarService(cfg, mockCalendar);
    expect(service.isConfigured()).toBe(true);

    const res = await service.createEvent({
      summary: "Consulta Pediatra",
      location: "Clínica Itaigara",
      startDateTime: new Date("2026-12-20T14:00:00Z"),
    });

    expect(res.isSimulated).toBe(false);
    expect(res.created).toBe(true);
    expect(res.eventId).toBe("evt-123");
    expect(res.htmlLink).toContain("evt-123");
    expect(mockCalendar.events.insert).toHaveBeenCalledWith(
      expect.objectContaining({ calendarId: "familia@group.calendar.google.com" })
    );
  });
});
