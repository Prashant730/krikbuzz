import { getMatchDefinition } from "@krikbuzz/shared";
import { useOptionalLiveMatchContext } from "@/lib/live-match-context";

export function MatchSwitcher() {
  const ctx = useOptionalLiveMatchContext();
  if (!ctx || ctx.matches.length <= 1) return null;

  return (
    <div
      className="kb-switcher"
      role="group"
      aria-label="Live matches"
    >
      {ctx.matches.map((m) => {
        const def = getMatchDefinition(m.id);
        const label = def?.shortLabel ?? m.name;
        const active = m.id === ctx.selectedMatchId;
        return (
          <button
            key={m.id}
            type="button"
            className="kb-switch-pill"
            aria-pressed={active}
            onClick={() => ctx.setSelectedMatchId(m.id)}
          >
            <strong>{label}</strong>
            <span>
              {m.score.runs}/{m.score.wickets} ({m.score.overs})
            </span>
          </button>
        );
      })}
    </div>
  );
}
