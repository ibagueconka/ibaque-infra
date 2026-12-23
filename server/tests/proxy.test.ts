import { afterEach, describe, expect, it } from "vitest";
import { trustProxySetting } from "../src/lib/proxy.js";

afterEach(() => {
  delete process.env.TRUST_PROXY;
});

describe("trustProxySetting (Fase 4)", () => {
  it("por defecto no se confía en ningún proxy", () => {
    delete process.env.TRUST_PROXY;
    expect(trustProxySetting()).toBe(false);
  });

  it("TRUST_PROXY=true confía solo en loopback (Caddy del mismo host)", () => {
    process.env.TRUST_PROXY = "true";
    expect(trustProxySetting()).toBe("loopback");
    process.env.TRUST_PROXY = "1";
    expect(trustProxySetting()).toBe("loopback");
    process.env.TRUST_PROXY = " True ";
    expect(trustProxySetting()).toBe("loopback");
  });

  it("valores no veros dejan el proxy sin confiar", () => {
    process.env.TRUST_PROXY = "false";
    expect(trustProxySetting()).toBe(false);
    process.env.TRUST_PROXY = "no";
    expect(trustProxySetting()).toBe(false);
    process.env.TRUST_PROXY = "";
    expect(trustProxySetting()).toBe(false);
  });
});
