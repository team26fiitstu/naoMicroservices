import { Bot, Home, Mic, Dumbbell, Workflow, type LucideIcon } from "lucide-react";

type NavItem = { path: string; icon: LucideIcon; label: string };

// Single source for side menu, bottom menu and icons of home page steps
export const NAV_ITEMS: NavItem[] = [
  { path: "/", icon: Home, label: "Domov" },
  { path: "/robot", icon: Bot, label: "Robot" },
  { path: "/exercises", icon: Dumbbell, label: "Cvičenia" },
  { path: "/choreographies", icon: Workflow, label: "Choreografie" },
  { path: "/voice", icon: Mic, label: "Hlasové príkazy" },
];

// item stays active on its object pages, e.g. /exercises/:id
export const isNavActive = (path: string, pathname: string) =>
  pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
