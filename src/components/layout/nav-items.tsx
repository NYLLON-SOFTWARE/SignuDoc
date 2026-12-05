import { ChevronLeft, ChevronRight } from "lucide-react";

export type ShellNavItem = {
  href: string;
  label: string;
};

export const primaryNavItems: ShellNavItem[] = [
  { href: "/dashboard", label: "Documenti" },
  { href: "/templates", label: "Modelli" },
  { href: "/envelopes/new", label: "Nuova busta" },
  { href: "/settings", label: "Impostazioni" },
];

export const ChevronLeftIcon = ChevronLeft;

export const ChevronRightIcon = ChevronRight;
