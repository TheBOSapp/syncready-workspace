import { beforeEach, describe, expect, it } from "vitest";
import { isWorkspaceKey, readDocs, writeDoc } from "@/lib/bosData";
import {
  applyPairing,
  createProfile,
  decodeOrganizationInvite,
  encodeOrganizationInvite,
  generatePairingCode,
  newDevice,
  organizationWorkspace,
  sanitizeFolderName,
  type Organization,
} from "@/lib/cloudCore";
import { recordFileName, type DataRecord, type RecordStore } from "@/lib/cloudStore";
import { memoryStore, OWNER_KEY, switchStorage } from "@/lib/localVault";
import { merge3 } from "@/lib/merge";
import { syncWorkspace } from "@/lib/microsoftSync";

const first = newDevice("a", "A");
const second = newDevice("b", "B");

describe("device pairing", () => {
  it("accepts the active code once", () => {
    const code = generatePairingCode(0);
    const profile = { ...createProfile(first), devicePairingCode: code };
    const result = applyPairing(profile, code.code, second, 1000);
    expect(result.error).toBeNull();
    expect(result.profile.trustedDevices.length).toBe(2);
    expect(result.profile.devicePairingCode).toBeNull();
  });
  it("rejects an expired code and burns it after five wrong tries", () => {
    const code = { ...generatePairingCode(0), code: "123456" };
    let profile = { ...createProfile(first), devicePairingCode: code };
    expect(applyPairing(profile, "123456", second, 11 * 60_000).error).toContain("wygasł");
    for (let i = 0; i < 5; i++) profile = applyPairing(profile, "000000", second, 1000).profile as typeof profile;
    expect(profile.devicePairingCode).toBeNull();
    expect(applyPairing(profile, "123456", second, 1000).error).not.toBeNull();
  });
});

describe("invitations", () => {
  const company: Organization = { id: "1", name: "Łąka", mode: "onedrive", role: "owner", driveId: "d", folderId: "f" };
  it("survives the round trip, as code or link, and never grants ownership", () => {
    const token = encodeOrganizationInvite(company);
    expect(decodeOrganizationInvite(token)).toEqual({ ...company, role: "member" });
    expect(decodeOrganizationInvite(`https://x.test/app/#invite=${token}`).name).toBe("Łąka");
  });
  it("refuses a server without https", () => {
    const token = encodeOrganizationInvite({ id: "1", name: "S", mode: "server", role: "owner", serverUrl: "http://x.test" });
    expect(() => decodeOrganizationInvite(token)).toThrow();
  });
  it("cleans folder names", () => expect(sanitizeFolderName('a/b:c*"')).toBe("a b c"));
});

describe("merging", () => {
  it("combines edits of different fields and list items", () => {
    const base = { t: [{ id: 1, n: "x" }], a: 1, b: 1 };
    const here = { t: [{ id: 1, n: "x" }, { id: 2, n: "here" }], a: 2, b: 1 };
    const there = { t: [{ id: 1, n: "there" }, { id: 3, n: "new" }], a: 1, b: 3 };
    const out = merge3(base, here, there) as typeof base;
    expect(out.a).toBe(2);
    expect(out.b).toBe(3);
    expect(out.t.map((x) => x.id).sort()).toEqual([1, 2, 3]);
    expect(out.t.find((x) => x.id === 1)!.n).toBe("there");
  });
  it("keeps a deletion", () => expect(merge3(["a", "b"], ["b"], ["a", "b", "c"])).toEqual(["b", "c"]));
});

function fakeCloud(): RecordStore {
  const files = new Map<string, { record: DataRecord; version: number }>();
  return {
    list: async () => [...files].map(([name, f]) => ({ name, eTag: String(f.version), read: async () => f.record })),
    write: async (name, record, previous) => {
      const old = files.get(name);
      if ((old ? String(old.version) : null) !== (previous?.eTag ?? null)) throw new Error("conflict");
      const version = (old?.version ?? 0) + 1;
      files.set(name, { record, version });
      return { eTag: String(version) };
    },
  };
}

const business = (name: string) => JSON.stringify([{ id: 7, mode: "own", role: "Prezes", biz: { name, tasks: [] } }]);

describe("workspaces and synchronisation", () => {
  beforeEach(() => localStorage.clear());

  it("never reads foreign keys such as sign-in tokens", () => {
    localStorage.setItem("msal.token", "secret");
    localStorage.setItem("other-app", "x");
    localStorage.setItem("awlist", business("A"));
    expect(Object.keys(readDocs(localStorage).docs)).toEqual(["biz/7"]);
    expect(isWorkspaceKey("msal.token")).toBe(false);
  });

  it("keeps each workspace separate on the device", async () => {
    const vault = memoryStore();
    localStorage.setItem("awlist", business("made before sign-in"));
    await switchStorage(localStorage, vault, "personal:me");
    expect(localStorage.getItem("awlist")).toContain("before");
    await switchStorage(localStorage, vault, "org:me:1:x");
    expect(localStorage.getItem("awlist")).toBeNull();
    await switchStorage(localStorage, vault, "local");
    expect(localStorage.getItem("awlist")).toBeNull();
    await switchStorage(localStorage, vault, "personal:me");
    expect(localStorage.getItem("awlist")).toContain("before");
  });

  it("sends data, receives it elsewhere without touching the local view, and propagates deletion", async () => {
    const cloud = fakeCloud();
    const a = memoryStore();
    const b = memoryStore();
    const run = (vault: ReturnType<typeof memoryStore>) =>
      syncWorkspace({ store: cloud, storage: localStorage, vault, workspaceId: "w", mayApply: () => true });
    localStorage.setItem(OWNER_KEY, "w");
    localStorage.setItem("awlist", business("Firma"));
    await run(a);
    const deviceA = localStorage.getItem("awlist")!;
    localStorage.setItem("awlist", "[]");
    await run(b);
    expect(readDocs(localStorage).docs["biz/7"]).toContain("Firma");
    writeDoc(localStorage, "biz/7", null);
    await run(b);
    localStorage.setItem("awlist", deviceA);
    await run(a);
    expect(localStorage.getItem("awlist")).toBe("[]");
  });

  it("names files uniquely regardless of letter case", () => {
    expect(recordFileName("kv/A").toLowerCase()).not.toBe(recordFileName("kv/a").toLowerCase());
  });

  it("keeps a separate device copy when a company moves", () => {
    const company: Organization = { id: "1", name: "F", mode: "onedrive", role: "owner", driveId: "d", folderId: "f" };
    expect(organizationWorkspace("me", company).id).not.toBe(organizationWorkspace("me", { ...company, folderId: "g" }).id);
  });
});
