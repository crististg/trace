export type Score = {
  id: string;
  label: string;
  score: number;
  detail: string;
  marks: {
    id: string;
    label: string;
    detail: string;
    tone: "good" | "bad" | "quiet";
  }[];
};

export function scoreTone(score: number) {
  if (score >= 80) return "good";
  if (score >= 50) return "mid";
  return "low";
}
