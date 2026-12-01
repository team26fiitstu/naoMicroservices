import { Activity, Home, Mic, Dumbbell, Workflow, type LucideIcon } from "lucide-react";

type NavItem = { path: string; icon: LucideIcon; label: string; description?: string };

// Single source for side menu, bottom menu and home page cards
export const NAV_ITEMS: NavItem[] = [
  { path: "/", icon: Home, label: "Domov" },
  {
    path: "/robot",
    icon: Activity,
    label: "Robot",
    description: "Sledujte stav robota a teplotu jeho kĺbov počas cvičenia a zapisujte ju do záznamu.",
  },
  {
    path: "/exercises",
    icon: Dumbbell,
    label: "Cvičenia",
    description: "Vytvorte cvičenie z videa alebo obrázka, upravte jeho snímky a spustite ho na robotovi.",
  },
  {
    path: "/choreographies",
    icon: Workflow,
    label: "Choreografie",
    description: "Spojte cvičenia do grafu stavov s prechodmi medzi nimi.",
  },
  {
    path: "/voice",
    icon: Mic,
    label: "Hlasové príkazy",
    description: "Ovládajte robota hlasom. Povedzte názov pózy a robot ju okamžite vykoná.",
  },
];

// item stays active on its object pages, e.g. /exercises/:id
export const isNavActive = (path: string, pathname: string) =>
  pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
