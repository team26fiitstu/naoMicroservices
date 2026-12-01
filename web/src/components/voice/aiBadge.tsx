import { Badge } from "@/components/ui/badge";

export function AiBadge({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <Badge className="bg-success/15 text-success px-1.5 py-0 text-[10px] font-medium">
      AI
    </Badge>
  ) : (
    <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
      Bez AI
    </Badge>
  );
}
