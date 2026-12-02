import { ChatInputCommandInteraction } from "discord.js";
import net from "node:net";

const SEFAZ_HOST_PATTERN = /(?:sefaz|fazenda|nfce|nfe|danfe|svrs|sefa|sef|\.gov\.br)/i;

function isPrivateOrReservedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map(Number);
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
    return true; // Bloqueia IPs literais diretos para consultas da SEFAZ
  }

  if (ipVersion === 6) {
    return true; // Bloqueia IPs IPv6 literais diretos
  }

  return false;
}

/**
 * Valida se a URL fornecida é HTTP/HTTPS pública e pertence a um domínio da SEFAZ/fazenda,
 * prevenindo requisições SSRF para endereços internos ou de metadata.
 */
export function validateSefazUrl(
  rawUrl: string | null | undefined
): { valid: true; url: string } | { valid: false; error: string } {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: "⚠️ Por favor, forneça uma URL válida de NFC-e começando com `http://` ou `https://`.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: "⚠️ Por favor, forneça uma URL válida de NFC-e começando com `http://` ou `https://`.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      valid: false,
      error: "⚠️ Por favor, forneça uma URL válida de NFC-e começando com `http://` ou `https://`.",
    };
  }

  if (isPrivateOrReservedHost(parsed.hostname) || !SEFAZ_HOST_PATTERN.test(parsed.hostname)) {
    return {
      valid: false,
      error:
        "⚠️ URL não permitida. Informe o link oficial do QR Code da SEFAZ/Fazenda (domínio `.gov.br` ou portal NFC-e).",
    };
  }

  return { valid: true, url: parsed.toString() };
}

/**
 * Cria um responder uniforme para Slash Commands compatível com modo HTTP e discord.js.
 */
export async function createInteractionResponder(
  interaction: ChatInputCommandInteraction
): Promise<(payload: any) => Promise<any>> {
  if (interaction.deferReply) {
    await interaction.deferReply();
  }

  return async (payload: any) => {
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply(payload);
    }
    return interaction.reply(payload);
  };
}
