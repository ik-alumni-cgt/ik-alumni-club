import { Badge } from "@/components/ui/badge"

const VARIANT = {
  green: "default",
  amber: "secondary",
  slate: "outline",
  red: "destructive",
  blue: "secondary",
} as const

export type Tone = keyof typeof VARIANT

export function StatusBadge({ tone = "slate", children }: { tone?: Tone; children: React.ReactNode }) {
  return <Badge variant={VARIANT[tone]}>{children}</Badge>
}
