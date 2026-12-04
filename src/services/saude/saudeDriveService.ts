import axios from "axios";
import { drive_v3, google } from "googleapis";
import { Readable } from "node:stream";
import { Config, config as globalConfig } from "../../config/index.js";

const TRUSTED_ATTACHMENT_HOSTS = new Set([
  "cdn.discordapp.com",
  "media.discordapp.net",
]);

export interface DriveUploadResult {
  uploaded: boolean;
  fileId?: string;
  webViewLink?: string;
  isSimulated: boolean;
}

export class SaudeDriveService {
  private config: Config;
  private driveClient?: drive_v3.Drive;

  constructor(customConfig?: Config, customClient?: drive_v3.Drive) {
    this.config = customConfig || globalConfig;
    if (customClient) {
      this.driveClient = customClient;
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
        scopes: ["https://www.googleapis.com/auth/drive"],
      });
      this.driveClient = google.drive({ version: "v3", auth });
    } catch (error) {
      console.error("[SaudeDriveService] Falha ao autenticar:", error);
    }
  }

  public isConfigured(): boolean {
    const folderId = this.config.GOOGLE_SAUDE_DRIVE_FOLDER_ID || this.config.GOOGLE_DRIVE_FOLDER_ID;
    return Boolean(this.driveClient && folderId);
  }

  public static isTrustedAttachmentUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === "https:" && TRUSTED_ATTACHMENT_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  public async uploadAttachmentFromUrl(input: {
    url: string;
    fileName: string;
    mimeType?: string;
  }): Promise<DriveUploadResult> {
    if (!SaudeDriveService.isTrustedAttachmentUrl(input.url)) {
      throw new Error("URL do anexo não permitida (apenas anexos HTTPS do Discord CDN são aceitos).");
    }

    const folderId = this.config.GOOGLE_SAUDE_DRIVE_FOLDER_ID || this.config.GOOGLE_DRIVE_FOLDER_ID;
    if (!this.driveClient || !folderId) {
      return {
        uploaded: false,
        isSimulated: true,
      };
    }

    const download = await axios.get<ArrayBuffer>(input.url, {
      responseType: "arraybuffer",
      timeout: 15000,
      maxContentLength: 25 * 1024 * 1024,
      maxBodyLength: 25 * 1024 * 1024,
    });

    const buffer = Buffer.from(download.data);
    const stream = Readable.from(buffer);
    const mimeType = input.mimeType || "application/octet-stream";

    const response = await this.driveClient.files.create({
      requestBody: {
        name: input.fileName,
        parents: [folderId],
        mimeType,
      },
      media: {
        mimeType,
        body: stream,
      },
      fields: "id, name, webViewLink",
    });

    return {
      uploaded: true,
      fileId: response.data.id || undefined,
      webViewLink: response.data.webViewLink || undefined,
      isSimulated: false,
    };
  }
}
