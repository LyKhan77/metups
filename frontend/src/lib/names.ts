/** Inisial untuk avatar: huruf pertama dari dua kata pertama ("Rani Wulandari" -> "RW"). */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
