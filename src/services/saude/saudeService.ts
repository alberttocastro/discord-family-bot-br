import { randomUUID } from "node:crypto";
import { GoogleCalendarService } from "../googleCalendarService.js";
import { DriveUploadResult, SaudeDriveService } from "./saudeDriveService.js";
import { GoogleSheetsSaudeRepository, ISaudeRepository } from "./saudeRepository.js";
import { HealthRecord, HealthRecordType, HealthReminder } from "./types.js";

/**
 * Interpreta datas nos formatos BR ("DD/MM/YYYY HH:mm", "DD/MM/YYYY") ou ISO.
 */
export function parseHealthDate(input: string): Date {
  const trimmed = input.trim();

  const brDateTimeMatch = trimmed.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?$/
  );
  if (brDateTimeMatch) {
    const [, dd, mm, yyyy, hh, min] = brDateTimeMatch;
    const hour = hh || "09";
    const minute = min || "00";
    // Usa offset explícito de America/Bahia (-03:00) para manter horário consistente em containers UTC (Cloud Run)
    const parsed = new Date(`${yyyy}-${mm}-${dd}T${hour}:${minute}:00-03:00`);
    if (!isNaN(parsed.getTime())) {
      // Verifica se não houve rollover de data (ex: 31/02 virando março)
      const checkUtc = new Date(parsed.getTime() - 3 * 60 * 60 * 1000);
      if (
        checkUtc.getUTCFullYear() === Number(yyyy) &&
        checkUtc.getUTCMonth() === Number(mm) - 1 &&
        checkUtc.getUTCDate() === Number(dd)
      ) {
        return parsed;
      }
    }
    throw new Error(
      "Data inválida. Use o formato `DD/MM/AAAA` ou `DD/MM/AAAA HH:mm` (ex: `15/12/2026 14:30`)."
    );
  }

  const isoParsed = new Date(trimmed);
  if (!isNaN(isoParsed.getTime())) {
    return isoParsed;
  }

  throw new Error(
    "Data inválida. Use o formato `DD/MM/AAAA` ou `DD/MM/AAAA HH:mm` (ex: `15/12/2026 14:30`)."
  );
}

export class SaudeService {
  private repo: ISaudeRepository;
  private driveService: SaudeDriveService;
  private calendarService: GoogleCalendarService;

  constructor(
    repo: ISaudeRepository = new GoogleSheetsSaudeRepository(),
    driveService: SaudeDriveService = new SaudeDriveService(),
    calendarService: GoogleCalendarService = new GoogleCalendarService()
  ) {
    this.repo = repo;
    this.driveService = driveService;
    this.calendarService = calendarService;
  }

  public async registerDone(input: {
    type: HealthRecordType;
    title: string;
    dateStr?: string;
    patient?: string;
    location?: string;
    notes?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentMimeType?: string;
    author: string;
    now?: Date;
  }): Promise<{ record: HealthRecord; driveResult?: DriveUploadResult }> {
    const now = input.now || new Date();
    const eventDate = input.dateStr ? parseHealthDate(input.dateStr) : now;

    let driveResult: DriveUploadResult | undefined;
    if (input.attachmentUrl) {
      const safeTitle = input.title.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
      const ext = input.attachmentName?.includes(".")
        ? input.attachmentName.slice(input.attachmentName.lastIndexOf("."))
        : "";
      const fileName = `Saude_${eventDate.toISOString().slice(0, 10)}_${safeTitle}${ext}`;

      driveResult = await this.driveService.uploadAttachmentFromUrl({
        url: input.attachmentUrl,
        fileName,
        mimeType: input.attachmentMimeType,
      });
    }

    const record: HealthRecord = {
      id: randomUUID(),
      type: input.type,
      status: "realizado",
      title: input.title,
      date: eventDate.toISOString(),
      patient: input.patient,
      location: input.location,
      notes: input.notes,
      driveFileUrl: driveResult?.webViewLink,
      author: input.author,
      createdAt: now.toISOString(),
    };

    await this.repo.addRecord(record);
    return { record, driveResult };
  }

  public async scheduleFuture(input: {
    type: HealthRecordType;
    title: string;
    dateStr: string;
    patient?: string;
    location?: string;
    notes?: string;
    author: string;
    now?: Date;
  }): Promise<{ record: HealthRecord; calendarSimulated: boolean }> {
    const now = input.now || new Date();
    const startDateTime = parseHealthDate(input.dateStr);

    const summaryPrefix =
      input.type === "exame" ? "🧪 Exame" : input.type === "vacina" ? "💉 Vacina" : "🩺 Consulta";
    const summary = input.patient
      ? `${summaryPrefix}: ${input.title} (${input.patient})`
      : `${summaryPrefix}: ${input.title}`;

    const calendarResult = await this.calendarService.createEvent({
      summary,
      description: input.notes,
      location: input.location,
      startDateTime,
    });

    const record: HealthRecord = {
      id: randomUUID(),
      type: input.type,
      status: "agendado",
      title: input.title,
      date: startDateTime.toISOString(),
      patient: input.patient,
      location: input.location,
      notes: input.notes,
      calendarEventId: calendarResult.eventId,
      calendarLink: calendarResult.htmlLink,
      author: input.author,
      createdAt: now.toISOString(),
    };

    await this.repo.addRecord(record);
    return { record, calendarSimulated: calendarResult.isSimulated };
  }

  public async getHistory(filters?: {
    patient?: string;
    type?: HealthRecordType;
  }): Promise<HealthRecord[]> {
    const records = await this.repo.getRecords(filters);
    return [...records].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }

  public async evaluateUpcomingReminders(
    now: Date = new Date(),
    windowDays = 7
  ): Promise<HealthReminder[]> {
    const records = await this.repo.getRecords();
    const reminders: HealthReminder[] = [];
    const msPerDay = 1000 * 60 * 60 * 24;

    for (const r of records) {
      const eventDate = new Date(r.date);
      if (isNaN(eventDate.getTime())) continue;

      if (r.status === "agendado") {
        const diffDays = Math.ceil((eventDate.getTime() - now.getTime()) / msPerDay);
        if (diffDays >= 0 && diffDays <= windowDays) {
          const when =
            diffDays === 0 ? "hoje" : diffDays === 1 ? "amanhã" : `em ${diffDays} dia(s)`;
          reminders.push({
            kind: "agendado",
            record: r,
            daysUntil: diffDays,
            message: `📅 **${r.title}**${r.patient ? ` (${r.patient})` : ""} está marcado para **${when}** (${eventDate.toLocaleDateString("pt-BR")}).`,
          });
        }
      } else if (r.status === "realizado" && (r.type === "consulta" || r.type === "vacina")) {
        const annualReturn = new Date(eventDate);
        annualReturn.setFullYear(annualReturn.getFullYear() + 1);
        const diffDays = Math.ceil((annualReturn.getTime() - now.getTime()) / msPerDay);
        if (diffDays >= 0 && diffDays <= 15) {
          reminders.push({
            kind: "retorno_anual",
            record: r,
            daysUntil: diffDays,
            message: `🔄 Retorno anual sugerido para **${r.title}**${r.patient ? ` (${r.patient})` : ""} — último registro em ${eventDate.toLocaleDateString("pt-BR")}.`,
          });
        }
      }
    }

    return reminders.sort((a, b) => a.daysUntil - b.daysUntil);
  }
}
