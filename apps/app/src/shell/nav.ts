import { BookOpen, Clock3, Layers, FlaskConical, GraduationCap, House, NotebookPen, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Shorter label for the phone bar. */
  short?: string;
  icon: LucideIcon;
  end?: boolean;
}

/** The four destinations of docs/redesign/product-spec.md §2.1 that live in the rail. Tutor is a tab on every course, not a destination. */
export const primaryNav: readonly NavItem[] = [
  { to: "/", label: "Home", icon: House, end: true },
  { to: "/courses", label: "Courses", icon: Layers },
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/study", label: "Study", icon: Clock3 },
  { to: "/classroom", label: "Classroom", short: "Class", icon: GraduationCap },
  // In the rail; on a phone (four slots) it is in the account menu.
  { to: "/notes", label: "Notes", icon: NotebookPen },
  // Hands-on exercises on your units (the device and cloud tools are in Settings). On a phone it is in the account menu, like Notes.
  { to: "/lab", label: "Lab", icon: FlaskConical },
];

