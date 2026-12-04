import { useEffect, useState } from "react";
import type { AccountInfo } from "@azure/msal-browser";
import {
  decodeOrganizationInvite,
  encodeOrganizationInvite,
  organizationInviteLink,
  organizationWorkspace,
  personalWorkspace,
  type Organization,
  type UserProfile,
  type Workspace,
} from "@/lib/cloudCore";
import {
  createOrganizationFolder,
  ensureWorkspaceStorage,
  getDriveRoot,
  getOneDriveRoot,
  listOneDriveFolders,
  listSiteDrives,
  resolveOneDriveShare,
  searchSharePointSites,
  verifyOrganizationAccess,
  type DriveItem,
} from "@/lib/cloudStore";

const inputClass = "w-full rounded-md border bg-background px-3 py-2 text-sm";
const buttonClass = "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondaryButton = "rounded-md border px-3 py-2 text-sm disabled:opacity-50";

type Site = { id: string; name: string; webUrl?: string };

export function OrganizationManager(props: {
  account: AccountInfo;
  profile: UserProfile;
  activeWorkspace: Workspace;
  pendingInvite: string;
  onSaveProfile: (profile: UserProfile) => Promise<void>;
  onSwitch: (workspace: Workspace) => Promise<void>;
  onInviteHandled: () => void;
}) {
  const { account, profile } = props;
  const [section, setSection] = useState<"list" | "create" | "join">(props.pendingInvite ? "join" : "list");
  const [joinCode, setJoinCode] = useState(props.pendingInvite);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"onedrive" | "sharepoint">("onedrive");
  const [folders, setFolders] = useState<DriveItem[]>([]);
  const [folderId, setFolderId] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [siteQuery, setSiteQuery] = useState("");
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState("");
  const [drives, setDrives] = useState<{ id: string; name: string }[]>([]);
  const [driveId, setDriveId] = useState("");
  const [invite, setInvite] = useState<{ organizationId: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!props.pendingInvite) return;
    setJoinCode(props.pendingInvite);
    setSection("join");
  }, [props.pendingInvite]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Operacja nie powiodła się.");
    } finally {
      setBusy(false);
    }
  }

  async function loadFolders() {
    await run(async () => setFolders(await listOneDriveFolders(account)));
  }

  async function findSites() {
    await run(async () => {
      const found = await searchSharePointSites(account, siteQuery);
      setSites(found);
      if (!found.length) setMessage("Nie znaleziono witryn. Sprawdź nazwę i uprawnienia.");
    });
  }

  async function chooseSite(nextSiteId: string) {
    setSiteId(nextSiteId);
    setDriveId("");
    setDrives([]);
    if (!nextSiteId) return;
    await run(async () => {
      const result = await listSiteDrives(account, nextSiteId);
      setDrives(result);
      if (result.length === 1 && result[0]) setDriveId(result[0].id);
    });
  }

  async function createOrganization() {
    if (!name.trim()) return setMessage("Wpisz nazwę firmy.");
    await run(async () => {
      const id = crypto.randomUUID();
      let targetDriveId = "";
      let parentId = "";
      let selectedSiteId: string | undefined;
      if (mode === "onedrive") {
        if (shareUrl.trim()) {
          const shared = await resolveOneDriveShare(account, shareUrl.trim());
          if (!shared.folder || !shared.parentReference?.driveId) throw new Error("Ten link nie wskazuje folderu OneDrive.");
          targetDriveId = shared.parentReference.driveId;
          parentId = shared.id;
        } else if (folderId) {
          const selected = folders.find((folder) => folder.id === folderId);
          if (!selected?.parentReference?.driveId) throw new Error("Wybierz poprawny folder OneDrive.");
          targetDriveId = selected.parentReference.driveId;
          parentId = selected.id;
        } else {
          const root = await getOneDriveRoot(account);
          if (!root.parentReference?.driveId) throw new Error("Nie udało się odczytać głównego folderu OneDrive.");
          targetDriveId = root.parentReference.driveId;
          parentId = root.id;
        }
      } else {
        if (!siteId || !driveId) throw new Error("Wybierz witrynę SharePoint i bibliotekę dokumentów.");
        const root = await getDriveRoot(account, driveId);
        targetDriveId = driveId;
        parentId = root.id;
        selectedSiteId = siteId;
      }
      const folder = await createOrganizationFolder(account, targetDriveId, parentId, name.trim(), id, mode === "sharepoint");
      const organization: Organization = {
        id,
        name: name.trim(),
        mode,
        role: "owner",
        driveId: targetDriveId,
        folderId: folder.id,
        ...(selectedSiteId ? { siteId: selectedSiteId } : {}),
      };
      await ensureWorkspaceStorage(account, organizationWorkspace(organization));
      await props.onSaveProfile({ ...profile, organizations: [...profile.organizations, organization] });
      setName("");
      setShareUrl("");
      setSection("list");
      setMessage("Firma została utworzona. Udostępnij jej folder pracownikom w Microsoft 365, a potem przekaż kod firmy.");
    });
  }

  async function joinOrganization() {
    await run(async () => {
      const organization = decodeOrganizationInvite(joinCode);
      if (profile.organizations.some((item) => item.id === organization.id)) {
        setMessage("Ta firma jest już na Twojej liście.");
        return;
      }
      await verifyOrganizationAccess(account, organization);
      await props.onSaveProfile({ ...profile, organizations: [...profile.organizations, organization] });
      setJoinCode("");
      props.onInviteHandled();
      setSection("list");
      setMessage(`Dołączono do firmy „${organization.name}”.`);
    });
  }

  async function leaveOrganization(organization: Organization) {
    if (!window.confirm(`Usunąć firmę „${organization.name}” z Twojej listy? Pliki firmy pozostaną na OneDrive/SharePoint.`)) return;
    await run(async () => {
      if (props.activeWorkspace.organization?.id === organization.id) {
        await props.onSwitch(personalWorkspace(account.homeAccountId));
      }
      await props.onSaveProfile({ ...profile, organizations: profile.organizations.filter((item) => item.id !== organization.id) });
    });
  }

  async function switchWorkspace(id: string) {
    const organization = profile.organizations.find((item) => `organization:${item.id}` === id);
    const workspace = organization ? organizationWorkspace(organization) : personalWorkspace(account.homeAccountId);
    await run(async () => {
      await props.onSwitch(workspace);
      setMessage(`Aktywna przestrzeń: ${workspace.name}.`);
    });
  }

  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">Firmy i wspólne dane</h3>
      <label className="block text-xs text-muted-foreground">
        Aktywna przestrzeń
        <select className={`${inputClass} mt-1`} value={props.activeWorkspace.id} onChange={(event) => void switchWorkspace(event.target.value)} disabled={busy}>
          <option value={`personal:${account.homeAccountId}`}>Konto osobiste</option>
          {profile.organizations.map((organization) => (
            <option key={organization.id} value={`organization:${organization.id}`}>
              {organization.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted-foreground">Przełączanie wymaga internetu, aby najpierw wysłać zmiany i nie pomieszać danych firm.</p>

      {section === "list" && (
        <div className="space-y-2">
          {profile.organizations.map((organization) => (
            <div key={organization.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <b>{organization.name}</b>
                  <p className="text-xs text-muted-foreground">
                    {organization.role === "owner" ? "Właściciel" : "Pracownik"} · {organization.mode === "sharepoint" ? "SharePoint" : "OneDrive"}
                  </p>
                </div>
                <button className="text-xs text-muted-foreground underline" onClick={() => void leaveOrganization(organization)} disabled={busy}>
                  Usuń z listy
                </button>
              </div>
              {organization.role === "owner" && (
                <button
                  className={`${secondaryButton} mt-2 w-full`}
                  onClick={() => setInvite({ organizationId: organization.id, token: encodeOrganizationInvite(organization) })}
                >
                  Kod i link zaproszenia
                </button>
              )}
              {invite?.organizationId === organization.id && <InviteBox token={invite.token} />}
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <button className={buttonClass} onClick={() => setSection("create")}>Utwórz firmę</button>
            <button className={secondaryButton} onClick={() => setSection("join")}>Dołącz do firmy</button>
          </div>
        </div>
      )}

      {section === "create" && (
        <div className="space-y-3 rounded-lg border p-3">
          <h4 className="font-medium">Utwórz firmę</h4>
          <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} placeholder="Nazwa firmy" aria-label="Nazwa firmy" />
          <select className={inputClass} value={mode} onChange={(event) => setMode(event.target.value as "onedrive" | "sharepoint")} aria-label="Miejsce zapisu">
            <option value="onedrive">Folder OneDrive</option>
            <option value="sharepoint">Witryna SharePoint</option>
          </select>
          {mode === "onedrive" ? (
            <div className="space-y-2">
              <button type="button" className={`${secondaryButton} w-full`} onClick={() => void loadFolders()} disabled={busy}>Wczytaj moje foldery</button>
              <select className={inputClass} value={folderId} onChange={(event) => setFolderId(event.target.value)} aria-label="Folder nadrzędny">
                <option value="">Główny folder OneDrive</option>
                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
              </select>
              <input className={inputClass} value={shareUrl} onChange={(event) => setShareUrl(event.target.value)} placeholder="Albo wklej link udostępnionego folderu" aria-label="Link folderu OneDrive" />
              <p className="text-xs text-muted-foreground">Link ma pierwszeństwo przed folderem wybranym powyżej.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input className={inputClass} value={siteQuery} onChange={(event) => setSiteQuery(event.target.value)} placeholder="Szukaj witryny" aria-label="Szukaj witryny SharePoint" />
                <button type="button" className={secondaryButton} onClick={() => void findSites()} disabled={busy}>Szukaj</button>
              </div>
              <select className={inputClass} value={siteId} onChange={(event) => void chooseSite(event.target.value)} aria-label="Witryna SharePoint">
                <option value="">Wybierz witrynę</option>
                {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
              </select>
              <select className={inputClass} value={driveId} onChange={(event) => setDriveId(event.target.value)} aria-label="Biblioteka dokumentów">
                <option value="">Wybierz bibliotekę dokumentów</option>
                {drives.map((drive) => <option key={drive.id} value={drive.id}>{drive.name}</option>)}
              </select>
            </div>
          )}
          <div className="flex gap-2">
            <button className={buttonClass} onClick={() => void createOrganization()} disabled={busy}>Utwórz</button>
            <button className={secondaryButton} onClick={() => setSection("list")}>Anuluj</button>
          </div>
        </div>
      )}

      {section === "join" && (
        <div className="space-y-2 rounded-lg border p-3">
          <h4 className="font-medium">Dołącz do firmy</h4>
          <textarea className={`${inputClass} min-h-24`} value={joinCode} onChange={(event) => setJoinCode(event.target.value)} placeholder="Wklej kod firmy" aria-label="Kod firmy" />
          <p className="text-xs text-muted-foreground">Właściciel musi też nadać Twojemu kontu Microsoft dostęp do folderu lub witryny.</p>
          <div className="flex gap-2">
            <button className={buttonClass} onClick={() => void joinOrganization()} disabled={busy || !joinCode.trim()}>Dołącz</button>
            <button className={secondaryButton} onClick={() => setSection("list")}>Anuluj</button>
          </div>
        </div>
      )}
      {message && <p className="rounded-md bg-muted p-2 text-xs" role="status">{message}</p>}
      {busy && <p className="text-xs text-muted-foreground">Pracuję…</p>}
    </section>
  );
}

function InviteBox({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = organizationInviteLink(token);
  async function copy(value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  }
  return (
    <div className="mt-3 space-y-2 rounded-md bg-muted p-2">
      <p className="text-xs">Przekaż kod pracownikowi. Dostęp do plików nadajesz osobno w OneDrive lub SharePoint.</p>
      <textarea readOnly className="min-h-20 w-full rounded-md border bg-background p-2 text-xs" value={token} aria-label="Kod zaproszenia" />
      <input readOnly className="w-full rounded-md border bg-background p-2 text-xs" value={link} aria-label="Link zaproszenia" />
      <div className="flex gap-2">
        <button className={secondaryButton} onClick={() => void copy(token)}>Kopiuj kod</button>
        <button className={secondaryButton} onClick={() => void copy(link)}>Kopiuj link</button>
      </div>
      {copied && <p className="text-xs">Skopiowano.</p>}
    </div>
  );
}
