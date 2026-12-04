import { describe, it, expect } from "vitest";
import { MessageRouter } from "../routing/router.js";
import { executeCommandHttp } from "./index.js";
import { getTirePressureTable } from "./calibragemCommand.js";
import { Config } from "../config/index.js";

describe("Comando /calibragem", () => {
  it("deve usar valores padrão quando variáveis de calibragem não estiverem configuradas", () => {
    const cfg: Config = {
      NODE_ENV: "test",
      PORT: 8080,
    };

    const table = getTirePressureTable(cfg);
    expect(table).toEqual({
      modelo: "Veículo da Família",
      normalDianteiro: "32",
      normalTraseiro: "30",
      carregadoDianteiro: "35",
      carregadoTraseiro: "35",
    });
  });

  it("deve retornar tabela completa (carga normal e viagem) via HTTP", async () => {
    const router = new MessageRouter();
    const res = await executeCommandHttp("calibragem", router, {});

    expect(res?.embeds?.length).toBe(1);
    const embed = res?.embeds?.[0];
    expect(embed.title).toContain("Calibragem de Pneus");
    expect(embed.fields).toHaveLength(2);
    expect(embed.fields[0].name).toContain("Carga Normal");
    expect(embed.fields[1].name).toContain("Carga Cheia");
  });

  it("deve filtrar apenas carga viagem quando opção carga=viagem for informada", async () => {
    const router = new MessageRouter();
    const res = await executeCommandHttp("calibragem", router, { carga: "viagem" });

    expect(res?.embeds?.length).toBe(1);
    const embed = res?.embeds?.[0];
    expect(embed.fields).toHaveLength(1);
    expect(embed.fields[0].name).toContain("Carga Cheia");
  });
});
