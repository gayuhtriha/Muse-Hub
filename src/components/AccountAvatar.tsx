import { useState } from "react";
import { User } from "lucide-react";
import { isSafeAvatarUrl } from "../utils/museWorkspaceLogic";
import { getAccentThemeClasses } from "../utils/sharedCortexLogic";

interface AccountAvatarProps {
  name: string;
  avatarUrl?: string;
  accentColor?: string;
  size?: "sm" | "md" | "lg";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "MA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AccountAvatar({
  name,
  avatarUrl,
  accentColor,
  size = "md",
}: AccountAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const accent = getAccentThemeClasses(accentColor);

  const sizeClass =
    size === "sm"
      ? "w-8 h-8 text-xs rounded-xl"
      : size === "lg"
        ? "w-11 h-11 text-sm rounded-2xl"
        : "w-9 h-9 text-xs rounded-xl";

  const ringClass = accentColor ? accent.ring : "border border-white/15";

  if (avatarUrl && isSafeAvatarUrl(avatarUrl) && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={`Foto profil akun ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} object-cover ${ringClass} shrink-0 bg-zinc-800`}
      />
    );
  }

  const initials = getInitials(name);

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} bg-zinc-800/85 ${ringClass} text-zinc-100 font-semibold tracking-tight flex items-center justify-center shrink-0 select-none`}
    >
      {initials || <User className="w-4 h-4 text-zinc-400" />}
    </div>
  );
}
