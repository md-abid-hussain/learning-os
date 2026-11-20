import { Link } from "react-router";
import { Contrast, LogOut, Moon, Monitor, Settings, Sun, UserPlus } from "lucide-react";
import type { User } from "firebase/auth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme, type Theme } from "@/lib/theme";

function initials(user: User): string {
  const source = user.displayName || user.email || "";
  if (!source) return "G";
  return source
    .split(/[\s@.]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

interface Props {
  user: User;
  onCreateAccount(): void;
  onSignOut(): void;
}

/**
 * The account button and its menu: the person's name and email (guests see "Create account" instead of an
 * email), Settings, Theme, and Sign out. Theme sits here until Settings › Reader is built.
 */
export function AccountMenu({ user, onCreateAccount, onSignOut }: Props) {
  const { theme, setTheme } = useTheme();
  const guest = user.isAnonymous;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" data-focus-fallback aria-label="Account and settings" className="size-11 rounded-full">
          <Avatar className="size-8">
            <AvatarFallback className="bg-primary-soft text-caption font-semibold text-primary-soft-foreground">{initials(user)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-body font-medium">{guest ? "Guest" : user.displayName || user.email}</span>
          {!guest && user.displayName && <span className="block truncate text-caption text-muted-foreground">{user.email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {guest && (
          <DropdownMenuItem onSelect={onCreateAccount} className="pointer-coarse:min-h-11">
            <UserPlus aria-hidden /> Create account
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className="pointer-coarse:min-h-11">
          <Link to="/settings/device">
            <Settings aria-hidden /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="pointer-coarse:min-h-11">
            <Sun aria-hidden /> Theme
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
              <DropdownMenuRadioItem value="system" className="pointer-coarse:min-h-11">
                <Monitor aria-hidden /> System
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light" className="pointer-coarse:min-h-11">
                <Sun aria-hidden /> Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark" className="pointer-coarse:min-h-11">
                <Moon aria-hidden /> Dark
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="contrast" className="pointer-coarse:min-h-11">
                <Contrast aria-hidden /> High contrast
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut} className="pointer-coarse:min-h-11">
          <LogOut aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
