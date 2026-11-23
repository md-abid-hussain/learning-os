import { BookOpen, Clock3, GraduationCap, House, type LucideIcon } from "lucide-react";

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
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/study", label: "Study", icon: Clock3 },
  { to: "/classroom", label: "Classroom", short: "Class", icon: GraduationCap },
];

/**
 * Courses shown under the rail. Placeholder until the seeded courses (P13a) and the Library (P4) provide real ones;
 * the rail renders whatever this returns, so replacing the body of `useRailCourses` is the only change needed.
 */
export interface RailCourse {
  id: string;
  title: string;
  tone: "device" | "cloud" | "warn";
}

const placeholderCourses: readonly RailCourse[] = [
  { id: "operating-systems", title: "Operating Systems", tone: "device" },
  { id: "database-systems", title: "Database Systems", tone: "cloud" },
  { id: "computer-networks", title: "Computer Networks", tone: "warn" },
];

export function useRailCourses(): readonly RailCourse[] {
  return placeholderCourses;
}
