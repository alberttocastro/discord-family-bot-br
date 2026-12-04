export type HealthRecordType = "consulta" | "exame" | "vacina";

export type HealthRecordStatus = "realizado" | "agendado";

export interface HealthRecord {
  id: string;
  type: HealthRecordType;
  status: HealthRecordStatus;
  title: string;
  date: string;
  patient?: string;
  location?: string;
  notes?: string;
  driveFileUrl?: string;
  calendarEventId?: string;
  calendarLink?: string;
  author: string;
  createdAt: string;
}

export interface HealthReminder {
  kind: "agendado" | "retorno_anual";
  record: HealthRecord;
  daysUntil: number;
  message: string;
}
