import { BookOpen, Clock3, Layers, FlaskConical, GraduationCap, House, NotebookPen, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Shorter label for the phone bar. */
  short?: string;
  icon: LucideIcon;
  end?: boolean;
}

/** The sidebar destinations in the approved order (design-approved.md §3): Home, Courses (added with its page), Library, Study, Notes, Classroom, Lab. */
export const primaryNav: readonly NavItem[] = [
  { to: "/", label: "Home", icon: House, end: true },
  { to: "/courses", label: "Courses", icon: Layers },
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/study", label: "Study", icon: Clock3 },
  // In the rail; on a phone (four slots) it is in the account menu.
  { to: "/notes", label: "Notes", icon: NotebookPen },
  { to: "/classroom", label: "Classroom", short: "Class", icon: GraduationCap },
  // Hands-on exercises on your units (the device and cloud tools are in Settings). On a phone it is in the account menu, like Notes.
  { to: "/lab", label: "Lab", icon: FlaskConical },
];

