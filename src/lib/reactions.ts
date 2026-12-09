export const REACTIONS = [
  { type: "hooked", emoji: "🔥", label: "Hooked", key: "1", color: "#22c55e", ring: "ring-green-500/60", bg: "bg-green-500/10 hover:bg-green-500/20 border-green-500/40" },
  { type: "slow", emoji: "😴", label: "Slow / Drop-off", key: "2", color: "#ef4444", ring: "ring-red-500/60", bg: "bg-red-500/10 hover:bg-red-500/20 border-red-500/40" },
  { type: "confused", emoji: "🤔", label: "Confused", key: "3", color: "#eab308", ring: "ring-yellow-500/60", bg: "bg-yellow-500/10 hover:bg-yellow-500/20 border-yellow-500/40" },
  { type: "note", emoji: "💡", label: "Note", key: "4", color: "#60a5fa", ring: "ring-blue-400/60", bg: "bg-blue-400/10 hover:bg-blue-400/20 border-blue-400/40" },
] as const;

export type ReactionType = (typeof REACTIONS)[number]["type"];
export const REACTION_TYPES: readonly string[] = REACTIONS.map((r) => r.type);
export const reactionMeta = (t: string) => REACTIONS.find((r) => r.type === t) ?? REACTIONS[3];

export interface Reaction {
  id: number;
  type: ReactionType;
  t: number;
  note: string | null;
  /** Anonymous per-project viewer number (not the viewer's real id). */
  viewer: number;
}

export const NOTE_MAX = 200;
