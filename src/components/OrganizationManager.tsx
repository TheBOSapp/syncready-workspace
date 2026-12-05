import { useEffect, useState } from "react";
import { listBusinesses, readDocs } from "@/lib/bosData";
import {
  decodeOrganizationInvite,
  encodeOrganizationInvite,
  normalizeServerUrl,
  organizationInviteLink,
  organizationWorkspace,
  personalWorkspace,
  type Organization,
  type OrganizationMode,
} from "@/lib/cloudCore";
import {
  createCompanyFolder,
  getDriveRoot,
  getOneDriveRoot,
  listOneDriveFolders,
  listSiteDrives,
  recordFileName,
  recordStore,
  resolveShare,
  searchSharePointSites,
  verifyCompanyAccess,
  type DriveItem,
} from "@/lib/cloudStore";
import { SignInRequiredError } from "@/lib/microsoft";
import type { CloudSession } from "@/lib/useCloudSession";

const input = "w-full rounded-md border bg-background px-3 py-2 text-sm";
const primary = "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondary = "rounded-md border px-3 py-2 text-sm disabled:opacity-50";

const MODE: Record<OrganizationMode, string> = { onedrive: "OneDrive", sharepoint: "SharePoint", server: "Serwer firmowy" };

export function OrganizationManager({ session }: { session: CloudSession }) {
  const account = session.account!;
  const profile = session.profile!;
  const [section, setSection] = useState<"list" | "create" | "join">("list");
  const [joinCode, setJoinCode] = useState("");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<OrganizationMode>("onedrive");
  const [folders, setFolders] = useState<DriveItem[]>([]);
  const [folderId, setFolderId] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [siteQuery, setSiteQuery] = useState("");
  const [sites, setSites] = useState<{ id: string; displayName?: string; name?: string }[]>([]);
  const [siteId, setSiteId] = useState("");
  const [drives, setDrives] = useState<{ id: string; name: string }[]>([]);
  const [driveId, setDriveId] = useState("");
  const [serverUrl, setServerUrl] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [consent, setConsent] = useState<string[] | null>(null);

  useEffect(() => {
    if (!session.invite) return;
    setJoinCode(session.invite);
    setSection("join");
  }, [session.invite]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setMessage(null);
    setConsent(null);
    try {
      await action();
    } catch (error) {
      if (error instanceof SignInRequiredError) setConsent(error.scopes);
      setMessage(
        error instanceof SignInRequiredError
          ? "Potrzebna jest Twoja zgoda w Microsoft. Naciśnij „Nadaj dostęp”, a po powrocie powtórz czynność."
          : error instanceof Error
            ? error.message
            : "Operacja nie powiodła się.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function location(id: string): Promise<Partial<Organization>> {
    if (mode === "server") return { serverUrl: normalizeServerUrl(serverUrl) };
    let drive: string;
    let parent: string;
    if (mode === "sharepoint") {
      if (!siteId || !driveId) throw new Error("Wybierz witrynę SharePoint i bibliotekę dokumentów.");
      drive = driveId;
      parent = (await getDriveRoot(account, driveId)).id;
    } else {
      const item = shareUrl.trim()
        ? await resolveShare(account, shareUrl)
        : folderId
          ? folders.find((f) => f.id === folderId)
          : await getOneDriveRoot(account);
      if (!item?.parentReference?.driveId) throw new Error("Wybierz poprawny folder OneDrive.");
      if (shareUrl.trim() && !item.folder) throw new Error("Ten link nie wskazuje folderu.");
      drive = item.parentReference.driveId;
      parent = item.id;
    }
    const folder = await createCompanyFolder(account, drive, parent, name, id);
    return { driveId: drive, folderId: folder.id, ...(mode === "sharepoint" ? { siteId } : {}) };
  }

  async function create() {
    if (!name.trim()) return setMessage("Wpisz nazwę firmy.");
    await run(async () => {
      const id = crypto.randomUUID();
      const organization = { id, name: name.trim(), mode, role: "owner", ...(await location(id)) } as Organization;
      const store = recordStore(account, organizationWorkspace(account.homeAccountId, organization));
      const existing = await store.list(); // also checks access and prepares the data folder
      if (copyFrom && !existing.length) {
        const { docs } = readDocs(localStorage);
        const businessId = (JSON.parse(docs[copyFrom]!) as { id: number }).id;
        const accounts = Object.entries(docs).filter(
          ([key, value]) => key.startsWith("acc/") && (JSON.parse(value) as { memb?: { bid: number }[] }).memb?.some((m) => m.bid === businessId),
        );
        for (const [key, value] of [[copyFrom, docs[copyFrom]!] as const, ...accounts]) {
          await store.write(recordFileName(key), { key, value, changedAt: new Date().toISOString() }, null);
        }
      }
      await session.saveProfile((p) => ({ ...p, organizations: [...p.organizations, organization] }));
      setName("");
      setShareUrl("");
      setCopyFrom("");
      setSection("list");
      setInvite(organization.id);
      setMessage(
        mode === "server"
          ? "Firma została utworzona. Dodaj konta pracowników na serwerze i przekaż im zaproszenie."
          : "Firma została utworzona. Teraz udostępnij jej folder pracownikom w Microsoft 365 (z prawem edycji) i przekaż im zaproszenie.",
      );
    });
  }

  async function join() {
    await run(async () => {
      const organization = decodeOrganizationInvite(joinCode);
      if (profile.organizations.some((o) => o.id === organization.id)) {
        session.dismissInvite();
        setJoinCode("");
        setSection("list");
        return setMessage("Ta firma jest już na Twojej liście.");
      }
      const question =
        organization.mode === "server"
          ? `Dołączyć do „${organization.name}”?\n\nDane będą na serwerze ${new URL(organization.serverUrl!).host}, który otrzyma potwierdzenie Twojej tożsamości Microsoft. Zgódź się tylko, jeśli znasz nadawcę.`
          : `Dołączyć do firmy „${organization.name}”? Zgódź się tylko, jeśli znasz nadawcę zaproszenia.`;
      if (!window.confirm(question)) return;
      await verifyCompanyAccess(account, organization);
      await session.saveProfile((p) => ({ ...p, organizations: [...p.organizations.filter((o) => o.id !== organization.id), organization] }));
      session.dismissInvite();
      setJoinCode("");
      setSection("list");
      setMessage(`Dołączono do firmy „${organization.name}”. Wybierz ją w polu „Aktywna przestrzeń”.`);
    });
  }

  async function leave(organization: Organization) {
    if (!window.confirm(`Usunąć firmę „${organization.name}” ze swojej listy? Pliki firmy pozostaną na miejscu.`)) return;
    await run(async () => {
      if (session.workspace.organization?.id === organization.id) await session.switchWorkspace(personalWorkspace(account.homeAccountId));
      await session.saveProfile((p) => ({ ...p, organizations: p.organizations.filter((o) => o.id !== organization.id) }));
    });
  }

  function switchTo(id: string) {
    const organization = profile.organizations.find((o) => o.id === id);
    void run(() => session.switchWorkspace(organization ? organizationWorkspace(account.homeAccountId, organization) : personalWorkspace(account.homeAccountId)));
  }

  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">Firmy</h3>
      <label className="block text-xs text-muted-foreground">
        Aktywna przestrzeń
        <select className={`${input} mt-1 text-foreground`} value={session.workspace.organization?.id ?? ""} onChange={(e) => switchTo(e.target.value)} disabled={busy}>
          <option value="">Konto osobiste</option>
          {profile.organizations.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </label>

      {section === "list" && (
        <div className="space-y-2">
          {profile.organizations.map((o) => (
            <div key={o.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <b>{o.name}</b>
                  <p className="text-xs text-muted-foreground">{o.role === "owner" ? "Właściciel" : "Pracownik"} · {MODE[o.mode]}</p>
                </div>
                <button className="text-xs text-muted-foreground underline" onClick={() => void leave(o)} disabled={busy}>
                  {o.role === "owner" ? "Usuń z listy" : "Opuść firmę"}
                </button>
              </div>
              {o.role === "owner" && (
                <button className={`${secondary} mt-2 w-full`} onClick={() => setInvite(invite === o.id ? "" : o.id)}>Kod i link zaproszenia</button>
              )}
              {invite === o.id && <InviteBox organization={o} />}
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <button className={primary} onClick={() => setSection("create")}>Utwórz firmę</button>
            <button className={secondary} onClick={() => setSection("join")}>Dołącz do firmy</button>
          </div>
        </div>
      )}

      {section === "create" && (
        <div className="space-y-3 rounded-lg border p-3">
          <h4 className="font-medium">Utwórz firmę</h4>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nazwa firmy" aria-label="Nazwa firmy" maxLength={80} />
          <select className={input} value={mode} onChange={(e) => setMode(e.target.value as OrganizationMode)} aria-label="Lokalizacja wspólnych danych">
            <option value="onedrive">Folder OneDrive</option>
            <option value="sharepoint">Witryna SharePoint</option>
            <option value="server">Serwer firmowy (opcjonalnie)</option>
          </select>
          {mode === "onedrive" && (
            <div className="space-y-2">
              <button className={`${secondary} w-full`} onClick={() => void run(async () => setFolders(await listOneDriveFolders(account)))} disabled={busy}>Wczytaj moje foldery</button>
              <select className={input} value={folderId} onChange={(e) => setFolderId(e.target.value)} aria-label="Folder nadrzędny">
                <option value="">Główny folder mojego OneDrive</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <input className={input} value={shareUrl} onChange={(e) => setShareUrl(e.target.value)} placeholder="albo wklej link udostępniania folderu" aria-label="Link udostępniania folderu" />
            </div>
          )}
          {mode === "sharepoint" && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input className={input} value={siteQuery} onChange={(e) => setSiteQuery(e.target.value)} placeholder="Nazwa witryny (puste = wszystkie)" aria-label="Szukaj witryny SharePoint" />
                <button
                  className={secondary}
                  disabled={busy}
                  onClick={() => void run(async () => {
                    const found = await searchSharePointSites(account, siteQuery);
                    setSites(found);
                    if (!found.length) setMessage("Nie znaleziono witryn. SharePoint wymaga konta firmowego Microsoft 365.");
                  })}
                >
                  Szukaj
                </button>
              </div>
              <select
                className={input}
                value={siteId}
                aria-label="Witryna SharePoint"
                onChange={(e) => {
                  const next = e.target.value;
                  setSiteId(next);
                  setDrives([]);
                  setDriveId("");
                  if (next) void run(async () => {
                    const found = await listSiteDrives(account, next);
                    setDrives(found);
                    setDriveId(found[0]?.id ?? "");
                  });
                }}
              >
                <option value="">Wybierz witrynę</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.displayName || s.name}</option>)}
              </select>
              <select className={input} value={driveId} onChange={(e) => setDriveId(e.target.value)} aria-label="Biblioteka dokumentów">
                <option value="">Wybierz bibliotekę dokumentów</option>
                {drives.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          {mode === "server" && (
            <input className={input} value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="https://bos.twojafirma.pl/api" aria-label="Adres API serwera" inputMode="url" />
          )}
          <label className="block text-xs text-muted-foreground">
            Dane na start
            <select className={`${input} mt-1 text-foreground`} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Pusta firma</option>
              {listBusinesses(localStorage).map((b) => <option key={b.docId} value={b.docId}>Skopiuj: {b.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button className={primary} onClick={() => void create()} disabled={busy}>Utwórz</button>
            <button className={secondary} onClick={() => setSection("list")}>Anuluj</button>
          </div>
        </div>
      )}

      {section === "join" && (
        <div className="space-y-2 rounded-lg border p-3">
          <h4 className="font-medium">Dołącz do firmy</h4>
          <textarea className={`${input} min-h-24`} value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Wklej kod firmy albo link zaproszenia" aria-label="Kod firmy" />
          <p className="text-xs text-muted-foreground">Właściciel musi też nadać Twojemu kontu Microsoft dostęp do folderu, witryny lub serwera.</p>
          <div className="flex gap-2">
            <button className={primary} onClick={() => void join()} disabled={busy || !joinCode.trim()}>Dołącz</button>
            <button
              className={secondary}
              onClick={() => {
                session.dismissInvite();
                setJoinCode("");
                setSection("list");
              }}
            >
              Anuluj
            </button>
          </div>
        </div>
      )}
      {message && <p role="status" className="rounded-md bg-muted p-2 text-xs">{message}</p>}
      {consent && <button className={`${primary} w-full`} onClick={() => void session.signInAgain(consent)}>Nadaj dostęp</button>}
      {busy && <p className="text-xs text-muted-foreground">Pracuję…</p>}
    </section>
  );
}

function InviteBox({ organization }: { organization: Organization }) {
  const [copied, setCopied] = useState("");
  const token = encodeOrganizationInvite(organization);
  const link = organizationInviteLink(token);
  const copy = (what: string, value: string) =>
    navigator.clipboard.writeText(value).then(
      () => setCopied(`Skopiowano ${what}.`),
      () => setCopied("Nie udało się skopiować — zaznacz tekst ręcznie."),
    );
  return (
    <div className="mt-3 space-y-2 rounded-md bg-muted p-2">
      <p className="text-xs">Przekaż pracownikowi kod albo link. Sam kod nie daje dostępu do plików — nadajesz go osobno w Microsoft 365.</p>
      <textarea readOnly className="min-h-20 w-full rounded-md border bg-background p-2 text-xs" value={token} aria-label="Kod zaproszenia" onFocus={(e) => e.target.select()} />
      <input readOnly className="w-full rounded-md border bg-background p-2 text-xs" value={link} aria-label="Link zaproszenia" onFocus={(e) => e.target.select()} />
      <div className="flex gap-2">
        <button className={secondary} onClick={() => void copy("kod", token)}>Kopiuj kod</button>
        <button className={secondary} onClick={() => void copy("link", link)}>Kopiuj link</button>
      </div>
      {copied && <p className="text-xs">{copied}</p>}
    </div>
  );
}
