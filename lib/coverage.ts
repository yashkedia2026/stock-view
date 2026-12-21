export type Coverage = Record<string, { included: number; skipped: number }>;

export function countListing(
  report: Coverage,
  segment: string,
  type: string,
  series: string,
  included: boolean,
  amount = 1,
) {
  const label = [segment, type || "unknown", series || "unknown"].join("/");
  const group = (report[label] ??= { included: 0, skipped: 0 });
  group[included ? "included" : "skipped"] += amount;
}

export function coverageChanges(current: Coverage, previous?: Coverage) {
  const warnings: string[] = [];
  for (const [key, group] of Object.entries(current)) {
    const old = previous?.[key];
    if (!old && previous && group.skipped)
      warnings.push("New skipped series " + key);
    else if (
      group.included &&
      group.skipped &&
      (!old || group.skipped > old.skipped)
    )
      warnings.push("Partially skipped " + key);
  }
  for (const [key, old] of Object.entries(previous ?? {})) {
    if (old.included && !current[key]?.included)
      warnings.push("No longer included " + key);
    else if (
      (key.endsWith("/INDEX/directory") || key.endsWith("/16/INDEX")) &&
      current[key]?.included < old.included
    )
      warnings.push(
        "Index count fell for " +
          key +
          " from " +
          old.included +
          " to " +
          current[key].included,
      );
  }
  return warnings;
}
