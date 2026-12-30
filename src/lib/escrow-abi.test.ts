import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { keccak256, toBytes } from "viem";
import { JAM_ESCROW_ABI, orderIdForTransaction, usdToUsdcUnits } from "./escrow-abi";

const ARTIFACT = "artifacts/contracts/JamEscrow.sol/JamEscrow.json";

type AbiItem = { type: string; name?: string; inputs?: unknown[]; outputs?: unknown[] };
const strip = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(strip)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>)
            .filter(([k]) => ["type", "components", "indexed"].includes(k))
            .map(([k, v]) => [k, strip(v)]),
        )
      : x;

describe("JamEscrow app ABI", () => {
  it.skipIf(!existsSync(ARTIFACT))("matches the compiled, tested contract exactly", () => {
    const compiled = JSON.parse(readFileSync(ARTIFACT, "utf8")).abi as AbiItem[];
    for (const item of JAM_ESCROW_ABI as unknown as readonly AbiItem[]) {
      const match = compiled.find((c) => c.type === item.type && c.name === item.name);
      expect(match, `${item.type} ${item.name}`).toBeDefined();
      expect(strip(item.inputs)).toEqual(strip(match!.inputs));
      if (item.type === "function") expect(strip(item.outputs)).toEqual(strip(match!.outputs));
    }
  });

  it("derives orderId as keccak256 of the transaction uuid", () => {
    const id = "6f1c2c1e-1f7a-4d43-9b39-1f6b0b6a2a10";
    expect(orderIdForTransaction(id)).toBe(keccak256(toBytes(id)));
  });

  it("converts USD to 6-decimal USDC units without float drift", () => {
    expect(usdToUsdcUnits(103.0)).toBe(103_000_000n);
    expect(usdToUsdcUnits(0.1 + 0.2)).toBe(300_000n);
  });
});
