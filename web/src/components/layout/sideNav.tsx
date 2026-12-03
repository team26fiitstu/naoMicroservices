import { Link, useLocation } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import { isNavActive, NAV_ITEMS } from "@/lib/navigation";
import { useDarkTheme } from "@/hooks/useDarkTheme";
import logoDark from "@/assets/logo-dark.png";
import logoLight from "@/assets/logo-light.png";

// island: floating panel with gap from window edges, like JetBrains Islands theme
export function SideNav() {
  const location = useLocation();
  const { dark, toggle } = useDarkTheme();

  return (
    <aside className="hidden md:block sticky top-(--layout-gap) h-[calc(100vh-2*var(--layout-gap))] shrink-0">
      <nav className="flex flex-col w-56 h-full rounded-base border bg-card p-(--layout-gap) gap-1 shadow-sm">
        {/* logo per theme, both rendered so theme switch shows it without loading */}
        <Link to="/" className="mb-4 px-3">
          <img src={logoLight} alt="NAOMI" className="h-auto w-full dark:hidden" />
          <img src={logoDark} alt="NAOMI" className="hidden h-auto w-full dark:block" />
        </Link>
        {NAV_ITEMS.map(({ path, icon: Icon, label }) => {
          const active = isNavActive(path, location.pathname);
          return (
            <Link
              key={path}
              to={path}
              className={[
                "flex items-center gap-3 px-3 py-2 rounded-base text-sm transition-colors",
                active
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          );
        })}
        <button
          onClick={toggle}
          className="mt-auto flex items-center gap-3 px-3 py-2 rounded-base text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {dark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
          {dark ? "Svetlý režim" : "Tmavý režim"}
        </button>
      </nav>
    </aside>
  );
}
