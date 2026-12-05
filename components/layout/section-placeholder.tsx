import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";

export function SectionPlaceholder({ title, description, phase }: {
  title: string; description: string; phase: string;
}) {
  return (
    <section className="section-placeholder">
      <div className="placeholder-mark"><Sparkles size={20} /></div>
      <p className="section-kicker">NEXAFILM / {phase}</p>
      <h1>{title}</h1>
      <p className="placeholder-description">{description}</p>
      <div className="placeholder-note">
        <span className="status-dot" />
        This area is planned, not active. No uploads, playback, or creator actions are simulated.
      </div>
      <Link href="/" className="placeholder-link">Back to discovery <ArrowUpRight size={16} /></Link>
    </section>
  );
}
