import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createActionExercise, listRobotCommands, type ExerciseRef, type RobotCommandCatalog } from "@/lib/exercises";
import { DEFAULT_SPEECH_LANGUAGE, SPEECH_LANGUAGES } from "@/lib/voiceLines";
import { failureText } from "@/lib/errors";

type Props = {
  onCreated: (exercise: ExerciseRef) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

export function NewActionStateForm({ onCreated, onError, busy, onBusyChange }: Props) {
  const [name, setName] = useState("");
  const [commandName, setCommandName] = useState("");
  const [voiceText, setVoiceText] = useState("");
  const [language, setLanguage] = useState(DEFAULT_SPEECH_LANGUAGE);
  const [catalog, setCatalog] = useState<RobotCommandCatalog | null>(null);
  const [commandError, setCommandError] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    listRobotCommands()
      .then(setCatalog)
      .catch((err: unknown) => setCommandError(failureText("Načítanie príkazov zlyhalo", err)));
  }, []);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedVoiceText = voiceText.trim();
    if (!trimmedName || (!commandName && !trimmedVoiceText)) return;

    setCreating(true);
    onBusyChange(true);
    try {
      const exercise = await createActionExercise(trimmedName, commandName, trimmedVoiceText, language);
      if (await onCreated(exercise)) {
        setName("");
        setCommandName("");
        setVoiceText("");
        setLanguage(DEFAULT_SPEECH_LANGUAGE);
      }
    } catch (err) {
      onError("Vytvorenie stavu zlyhalo", err);
    } finally {
      setCreating(false);
      onBusyChange(false);
    }
  };

  const commandOptions = [
    { value: "none", label: "Bez príkazu" },
    ...(catalog?.commands ?? []).map((command) => ({
      value: command,
      label: catalog?.descriptions?.[command]
        ? `${catalog.descriptions[command]} (${command})`
        : command,
    })),
  ];

  return (
    <form className="space-y-3" onSubmit={create}>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Názov stavu</p>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Napr. Pozdrav"
          required
          disabled={busy || creating}
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Príkaz robota (nepovinné)</p>
        <Select
          value={commandName || "none"}
          onValueChange={(value) => setCommandName(value === "none" ? "" : value)}
          options={commandOptions}
          placeholder="Vyberte príkaz…"
          label="Príkaz robota"
          disabled={busy || creating || !catalog}
        />
        {!catalog && !commandError && <p className="text-xs text-muted-foreground">Načítavam príkazy…</p>}
        {commandError && <p className="text-xs text-destructive">{commandError}</p>}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Hlasová replika (nepovinná)</p>
        <Textarea
          value={voiceText}
          onChange={(event) => setVoiceText(event.target.value)}
          placeholder="Čo má robot povedať?"
          disabled={busy || creating}
        />
        <Select
          value={language}
          onValueChange={setLanguage}
          options={SPEECH_LANGUAGES.map(([value, label]) => ({ value, label }))}
          placeholder="Jazyk"
          label="Jazyk hlasovej repliky"
          disabled={busy || creating}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Zadajte repliku, vyberte príkaz, alebo oboje.
        </p>
        <Button
          size="sm"
          type="submit"
          disabled={busy || creating || !name.trim() || (!commandName && !voiceText.trim())}
        >
          {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Vytvoriť stav
        </Button>
      </div>
    </form>
  );
}
