import {
  BookOpenIcon,
  BotIcon,
  BriefcaseIcon,
  HeartPulseIcon,
  InboxIcon,
  MegaphoneIcon,
  NewspaperIcon,
  SettingsIcon,
  SunIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

// `mobile` : affiché dans la barre du bas sur téléphone (5 au maximum).
export const NAV_ITEMS: NavItem[] = [
  { href: "/today", label: "Aujourd'hui", icon: SunIcon, mobile: true },
  { href: "/inbox", label: "Validations", icon: InboxIcon, mobile: true },
  { href: "/health", label: "Santé", icon: HeartPulseIcon, mobile: true },
  { href: "/leads", label: "Leads", icon: UsersIcon },
  { href: "/stage", label: "Stage", icon: BriefcaseIcon },
  { href: "/social", label: "Réseaux", icon: MegaphoneIcon },
  { href: "/library", label: "Bibliothèque", icon: BookOpenIcon, mobile: true },
  { href: "/news", label: "Veille", icon: NewspaperIcon },
  { href: "/agents", label: "Agents", icon: BotIcon },
  { href: "/settings", label: "Réglages", icon: SettingsIcon },
];
