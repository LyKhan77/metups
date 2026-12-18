import { groupByDay } from "@/lib/days";
import type { MeetingListItem } from "@/lib/types";
import MeetingCard from "./MeetingCard";
import s from "./DayFeed.module.css";

/** Rapat per hari ("Hari ini", "Kemarin", "Senin, 14 Des"), terbaru dulu; `today` = "YYYY-MM-DD" di Jakarta. */
export default function DayFeed({ meetings, today }: { meetings: MeetingListItem[]; today: string }) {
  const groups = groupByDay(meetings, today);
  if (groups.length === 0) return null;
  return (
    <div className={s.feed}>
      {groups.map((g) => (
        <section key={g.ymd} className={s.day} aria-labelledby={`hari-${g.ymd}`}>
          <h2 id={`hari-${g.ymd}`} className={s.heading}>
            {g.label}
            {g.meta && <span className={s.meta}>{g.meta}</span>}
          </h2>
          <div className={s.cards}>
            {g.items.map((m) => (
              <MeetingCard key={m.id} meeting={m} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
