import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  ChartNoAxesColumnIcon,
  ChevronsUpDownIcon,
  SettingsIcon,
  UserRoundIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../components/ui/menu";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "../components/ui/sidebar";
import { getLocalStorageItem, useLocalStorage } from "../hooks/useLocalStorage";

const key = "paperkite:sidebar-profile:v1";
const Profile = Schema.Struct({
  name: Schema.String,
  email: Schema.String,
  photo: Schema.String.check(Schema.isPattern(/^(?:data:image\/jpeg;base64,[A-Za-z0-9+/]+=*)?$/)),
});
type Profile = typeof Profile.Type;
const empty = { name: "", email: "", photo: "" };

async function thumbnail(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return null;
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const side = Math.min(image.width, image.height);
    context.fillStyle = "white";
    context.fillRect(0, 0, 160, 160);
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      160,
      160,
    );
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    image.close();
  }
}

function Avatar({ profile }: { profile: Profile }) {
  const initials = profile.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
  return (
    <span className="flex size-full items-center justify-center overflow-hidden rounded-lg bg-muted font-medium text-foreground">
      {profile.photo ? (
        <img alt="" className="size-full object-cover" src={profile.photo} />
      ) : (
        initials || <UserRoundIcon className="size-1/2" />
      )}
    </span>
  );
}

function Summary({ profile }: { profile: Profile }) {
  const gt = useGT();
  return (
    <>
      <span className="size-8 shrink-0">
        <Avatar profile={profile} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-left leading-4">
        <span className="truncate text-sm font-medium text-foreground">
          {profile.name || gt("My profile")}
        </span>
        <span className="truncate text-xs font-normal text-muted-foreground">
          {profile.email || gt("Settings")}
        </span>
      </span>
    </>
  );
}

function ProfileEditor({
  profile,
  onSave,
  onClose,
}: {
  profile: Profile;
  onSave: (value: Profile) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(profile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function selectPhoto(file: File) {
    setBusy(true);
    setError("");
    const photo = await thumbnail(file).catch(() => null);
    if (photo) setDraft((current) => ({ ...current, photo }));
    else setError(gt("Choose a valid JPEG, PNG or WebP image."));
    setBusy(false);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            const next = { ...draft, name: draft.name.trim(), email: draft.email.trim() };
            onSave(next);
            try {
              const saved = getLocalStorageItem(key, Profile);
              if (
                saved?.name === next.name &&
                saved.email === next.email &&
                saved.photo === next.photo
              ) {
                onClose();
                return;
              }
            } catch {
              // Browser storage may be disabled.
            }
            setError(gt("Could not save your profile in this browser."));
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt("Edit profile")}</DialogTitle>
            <DialogDescription>
              {gt("Your details and a small copy of your photo are saved only in this browser.")}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="size-14">
                  <Avatar profile={draft} />
                </span>
                <input
                  ref={input}
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void selectPhoto(file);
                  }}
                />
                <Button
                  type="button"
                  disabled={busy}
                  variant="outline"
                  onClick={() => input.current?.click()}
                >
                  {gt("Choose application photo")}
                </Button>
                {draft.photo && (
                  <Button
                    type="button"
                    disabled={busy}
                    variant="ghost"
                    onClick={() => {
                      setDraft({ ...draft, photo: "" });
                      setError("");
                    }}
                  >
                    {gt("Remove photo")}
                  </Button>
                )}
              </div>
              <label className="grid gap-1 text-sm">
                {gt("Name")}
                <Input
                  maxLength={120}
                  autoComplete="name"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <label className="grid gap-1 text-sm">
                {gt("Email")}
                <Input
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={draft.email}
                  onChange={(event) => setDraft({ ...draft, email: event.target.value })}
                />
              </label>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {gt("Cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {gt("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function SidebarProfileMenu({
  onSettings,
  onUsage,
}: {
  onSettings: () => void;
  onUsage: () => void;
}) {
  const gt = useGT();
  const { isMobile } = useSidebar();
  const [profile, save] = useLocalStorage(key, empty, Profile);
  const [editing, setEditing] = useState(false);
  return (
    <SidebarMenuItem className="min-w-0 flex-1">
      <Menu>
        <MenuTrigger render={<SidebarMenuButton size="lg" />}>
          <Summary profile={profile} />
          <ChevronsUpDownIcon />
        </MenuTrigger>
        <MenuPopup side={isMobile ? "top" : "right"} align="end" className="w-60">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Summary profile={profile} />
          </div>
          <MenuSeparator />
          <MenuItem onClick={() => setEditing(true)}>
            <UserRoundIcon />
            {gt("Edit profile")}
          </MenuItem>
          <MenuItem onClick={onSettings}>
            <SettingsIcon />
            {gt("Settings")}
          </MenuItem>
          <MenuItem onClick={onUsage}>
            <ChartNoAxesColumnIcon />
            {gt("Usage")}
          </MenuItem>
        </MenuPopup>
      </Menu>
      {editing && (
        <ProfileEditor profile={profile} onSave={save} onClose={() => setEditing(false)} />
      )}
    </SidebarMenuItem>
  );
}
