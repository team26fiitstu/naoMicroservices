import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Battery, CalendarDays, Clock, Dumbbell, Film, Thermometer, Wifi, Workflow } from "lucide-react";
import { StatCard } from "@/components/robot/statCard";
import { EXERCISE_SOURCES } from "@/components/exercise/exerciseSources";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { MetaItem, MetaRow } from "@/components/ui/meta";
import { useRobotOverview } from "@/hooks/useRobotOverview";
import { listChoreographies, type ChoreographySummary } from "@/lib/choreography";
import { formatDateTime, parseDate } from "@/lib/date";
import { exerciseDisplayName } from "@/lib/exerciseName";
import { listExercises, type ExerciseSummary } from "@/lib/exercises";
import { NAV_ITEMS } from "@/lib/navigation";
import { pluralSk } from "@/lib/plural";
import { readRecent } from "@/lib/recent";

// scrolled row, more than fits so it is clear there is more
const RECENT_COUNT = 8;

// usual way of work, icon and page from menu
const STEPS = [
  { path: "/exercises", title: "Vytvorte cvičenie", text: "Nahrajte video alebo obrázok a robot z neho získa pózy." },
  { path: "/choreographies", title: "Zostavte choreografiu", text: "Spojte cvičenia do grafu stavov a prechodov medzi nimi." },
  { path: "/robot", title: "Sledujte robota", text: "Počas behu sledujte pripojenie, batériu a teplotu kĺbov." },
  { path: "/voice", title: "Ovládajte hlasom", text: "Voliteľne povedzte názov pózy a robot ju hneď vykoná." },
];

// opened: time from browser history, without it item fills list by its last change
type RecentItem = { opened?: string } & (
  | { kind: "exercise"; item: ExerciseSummary }
  | { kind: "choreography"; item: ChoreographySummary }
);

const changedAt = (recent: RecentItem) => recent.kind === "exercise" ? recent.item.created_at : recent.item.updated_at;

// opened ones first, rest filled with latest changed, deleted items skipped
function recentItems(exercises: ExerciseSummary[], choreographies: ChoreographySummary[]): RecentItem[] {
  const all = new Map<string, RecentItem>([
    ...exercises.map((item) => [`exercise:${item.id}`, { kind: "exercise", item }] as const),
    ...choreographies.map((item) => [`choreography:${item.id}`, { kind: "choreography", item }] as const),
  ]);
  const opened = readRecent().flatMap(({ kind, id, opened_at }) => {
    const recent = all.get(`${kind}:${id}`);
    if (!recent) return [];
    all.delete(`${kind}:${id}`);
    return [{ ...recent, opened: opened_at }];
  });
  const changed = [...all.values()].sort((a, b) => parseDate(changedAt(b)).getTime() - parseDate(changedAt(a)).getTime());
  return [...opened, ...changed].slice(0, RECENT_COUNT);
}

type Recent = { state: "loading" } | { state: "failed" } | { state: "loaded"; items: RecentItem[] };

const fetchRecent = (): Promise<Recent> =>
  Promise.all([listExercises(), listChoreographies()]).then(
    ([exercises, choreographies]) => ({ state: "loaded", items: recentItems(exercises, choreographies) }),
    () => ({ state: "failed" }),
  );

// continue work, see robot state, learn the way of work
export default function MainPage() {
  const [recent, setRecent] = useState<Recent>({ state: "loading" });
  const robot = useRobotOverview();

  useEffect(() => { fetchRecent().then(setRecent); }, []);

  const retry = () => {
    setRecent({ state: "loading" });
    fetchRecent().then(setRecent);
  };

  return (
    // narrow column like before, sections under intro
    <div className="w-full max-w-2xl mx-auto px-(--layout-gap) pt-(--layout-gap) pb-24 md:p-0 space-y-12">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">NAO Mikroslužby</h1>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          Nástroj na vytváranie, úpravu a spúšťanie sekvencií fyzických cvičení na humanoidnom robotovi NAO.
          Nahrajte videá na extrakciu snímok, zostavte vlastné sekvencie, ovládajte robota hlasom
          alebo posielajte pózy priamo z prehliadača.
        </p>
      </div>

      <Section title="Naposledy otvorené">
        {recent.state === "loading" && <LoadingState text="Načítavam cvičenia a choreografie…" />}
        {recent.state === "failed" && (
          <EmptyState
            icon={Dumbbell}
            text="Cvičenia a choreografie sa nepodarilo načítať."
            action={<Button variant="outline" size="sm" onClick={retry}>Skúsiť znova</Button>}
          />
        )}
        {recent.state === "loaded" && recent.items.length === 0 && (
          <EmptyState
            icon={Dumbbell}
            text="Zatiaľ žiadne cvičenia ani choreografie."
            action={(
              <Button size="sm" asChild>
                <Link to="/exercises" state={{ create: true }}>Vytvoriť prvé cvičenie</Link>
              </Button>
            )}
          />
        )}
        {recent.state === "loaded" && recent.items.length > 0 && (
          <ScrollRow>
            {recent.items.map((item) => <RecentCard key={`${item.kind}:${item.item.id}`} recent={item} />)}
          </ScrollRow>
        )}
      </Section>

      <Section
        title="Robot"
        action={(
          <Button size="sm" variant="outline" asChild>
            <Link to="/robot">
              <ArrowUpRight className="h-3.5 w-3.5" />
              Podrobnosti
            </Link>
          </Button>
        )}
      >
        {/* all four seen at once, two per row */}
        <div className="grid grid-cols-2 gap-(--layout-gap)">
          <StatCard icon={Wifi} label="Pripojenie" {...robot.cards.connection} />
          <StatCard icon={Battery} label="Batéria" {...robot.cards.battery} />
          <StatCard icon={Thermometer} label="Kĺby" {...robot.cards.joints} />
          <StatCard icon={Workflow} label="Práve beží" {...robot.cards.run} />
        </div>
      </Section>

      <Section title="Ako začať">
        <ScrollRow as="ol">
          {STEPS.map((step, index) => <StepCard key={step.path} step={step} number={index + 1} />)}
        </ScrollRow>
      </Section>
    </div>
  );
}

// section heading between page title and card labels in size, optional action on the right
function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// cards side by side scrolled horizontally, snap to card start, bottom padding keeps scrollbar off cards
function ScrollRow({ as: Tag = "div", children }: { as?: "div" | "ol"; children: ReactNode }) {
  return (
    <Tag className="flex snap-x snap-mandatory gap-(--layout-gap) overflow-x-auto pb-2 [scrollbar-width:thin] *:w-60 *:shrink-0 *:snap-start">
      {children}
    </Tag>
  );
}

// whole card is link, hover like menu items, focus ring like inputs but inside, scroll row would cut it
const CARD_LINK = "group block h-full rounded-base outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50";
const CARD = "h-full gap-1.5 p-(--layout-gap) transition-colors group-hover:bg-muted/50";

function RecentCard({ recent }: { recent: RecentItem }) {
  const exercise = recent.kind === "exercise" ? recent.item : null;
  const choreography = recent.kind === "choreography" ? recent.item : null;
  const source = exercise && EXERCISE_SOURCES[exercise.source];
  const Kind = exercise ? Dumbbell : Workflow;

  return (
    <Link to={exercise ? `/exercises/${recent.item.id}` : `/choreographies/${recent.item.id}`} className={CARD_LINK}>
      <Card className={CARD}>
        <MetaRow>
          <MetaItem icon={Kind}>{exercise ? "Cvičenie" : "Choreografia"}</MetaItem>
        </MetaRow>
        <p className="truncate text-base font-semibold text-foreground">
          {exercise ? exerciseDisplayName(exercise.name) : choreography?.name}
        </p>
        {/* facts and date on own rows, so every card has the same layout */}
        <MetaRow>
          {exercise && source && <MetaItem icon={source.icon}>{source.label}</MetaItem>}
          {exercise && <MetaItem icon={Film}>{exercise.frame_count} {pluralSk(exercise.frame_count, "snímka", "snímky", "snímok")}</MetaItem>}
          {choreography && <MetaItem icon={Workflow}>{choreography.state_count} {pluralSk(choreography.state_count, "stav", "stavy", "stavov")}</MetaItem>}
        </MetaRow>
        <MetaRow>
          {recent.opened
            ? <span title="Naposledy otvorené"><MetaItem icon={Clock}>{formatDateTime(recent.opened)}</MetaItem></span>
            : <span title={exercise ? "Vytvorené" : "Zmenené"}><MetaItem icon={CalendarDays}>{formatDateTime(changedAt(recent))}</MetaItem></span>}
        </MetaRow>
      </Card>
    </Link>
  );
}

// same layout as recent card: label row, title, one text, arrow shows whole card leads somewhere
function StepCard({ step, number }: { step: (typeof STEPS)[number]; number: number }) {
  const Icon = NAV_ITEMS.find((item) => item.path === step.path)?.icon ?? Dumbbell;

  return (
    <li>
      <Link to={step.path} className={CARD_LINK}>
        <Card className={CARD}>
          <MetaRow className="justify-between">
            <MetaItem icon={Icon}>Krok {number}</MetaItem>
            <ArrowUpRight className="h-3.5 w-3.5 transition-colors group-hover:text-foreground" />
          </MetaRow>
          <p className="truncate text-base font-semibold text-foreground">{step.title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{step.text}</p>
        </Card>
      </Link>
    </li>
  );
}
