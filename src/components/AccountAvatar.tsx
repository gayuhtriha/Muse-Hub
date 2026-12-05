import { useState } from "react";
import { User } from "lucide-react";
import { isSafeAvatarUrl } from "../utils/museWorkspaceLogic";

interface AccountAvatarProps {
  name: string;
  avatarUrl?: string;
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
  size = "md",
}: AccountAvatarProps) {
  const [imgError, setImgError] = useState(false);

  const sizeClass =
    size === "sm"
      ? "w-8 h-8 text-xs"
      : size === "lg"
        ? "w-11 h-11 text-sm"
        : "w-9 h-9 text-xs";

  if (avatarUrl && isSafeAvatarUrl(avatarUrl) && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={`Foto profil akun ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100`}
      />
    );
  }

  const initials = getInitials(name);

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold flex items-center justify-center shrink-0 select-none`}
    >
      {initials || <User className="w-4 h-4 text-slate-500" />}
    </div>
  );
}
