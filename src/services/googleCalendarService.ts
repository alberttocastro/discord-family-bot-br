import { calendar_v3, google } from "googleapis";
import { Config, config as globalConfig } from "../config/index.js";

export interface CalendarEventInput {
  summary: string;
  description?: string;
  location?: string;
  startDateTime: Date;
  endDateTime?: Date;
  timeZone?: string;
}

export interface CalendarEventResult {
  created: boolean;
  eventId?: string;
  htmlLink?: string;
  isSimulated: boolean;
}

export class GoogleCalendarService {
  private config: Config;
  private calendarClient?: calendar_v3.Calendar;

  constructor(customConfig?: Config, customClient?: calendar_v3.Calendar) {
    this.config = customConfig || globalConfig;
    if (customClient) {
      this.calendarClient = customClient;
    } else {
      this.initializeClient();
    }
  }

  private initializeClient(): void {
    const email = this.config.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const rawKey = this.config.GOOGLE_PRIVATE_KEY;

    if (!email || !rawKey) {
      return;
    }

    try {
      const privateKey = rawKey.replace(/\\n/g, "\n");
      const auth = new google.auth.JWT({
        email,
        key: privateKey,
        scopes: ["https://www.googleapis.com/auth/calendar"],
      });
      this.calendarClient = google.calendar({ version: "v3", auth });
    } catch (error) {
      console.error("[GoogleCalendarService] Falha ao autenticar:", error);
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.calendarClient);
  }

  public async createEvent(input: CalendarEventInput): Promise<CalendarEventResult> {
    if (!this.calendarClient) {
      return {
        created: false,
        isSimulated: true,
      };
    }

    const calendarId = this.config.GOOGLE_CALENDAR_ID || "primary";
    const timeZone = input.timeZone || "America/Bahia";
    const start = input.startDateTime;
    const end = input.endDateTime || new Date(start.getTime() + 60 * 60 * 1000);

    const response = await this.calendarClient.events.insert({
      calendarId,
      requestBody: {
        summary: input.summary,
        description: input.description,
        location: input.location,
        start: {
          dateTime: start.toISOString(),
          timeZone,
        },
        end: {
          dateTime: end.toISOString(),
          timeZone,
        },
      },
    });

    return {
      created: true,
      eventId: response.data.id || undefined,
      htmlLink: response.data.htmlLink || undefined,
      isSimulated: false,
    };
  }
}
