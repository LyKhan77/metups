import type { ReactNode } from "react";
import { useT } from "@/i18n/provider";
import { formatMeetingMeta } from "@/lib/dates";
import { initials } from "@/lib/names";
import { speakerKeyFor } from "@/lib/speakers";
import type { MeetingSummary } from "@/lib/types";
import Avatar from "./Avatar";
import Icon from "./Icon";
import { statusOf } from "./MeetingStatus";
import Tag from "./Tag";
import s from "./MeetingHeader.module.css";

export default function MeetingHeader({ meeting, unknownSpeakers = 0, actions }: { meeting: MeetingSummary; unknownSpeakers?: number; actions?: ReactNode }) {
  const t = useT();
  const status = statusOf(meeting.status);
  return (
    <header className={s.head}>
      <div className={s.top}>
        <h1 className={s.title}>{meeting.title}</h1>
        {actions}
      </div>
      <div className={s.meta}>
        <span className="num">{formatMeetingMeta(meeting.started_at, meeting.duration_s)}</span>
        <span className={s.stack}>
          {meeting.participants.map((p) => (
            <Avatar key={p.id} speaker={speakerKeyFor(p.id)} initials={initials(p.name)} label={p.name} />
          ))}
        </span>
        <Tag tone={status.tone}>{status.label}</Tag>
        {unknownSpeakers > 0 && (
          <Tag tone="warning">
            <Icon name="alert" size={12} />
            {t("meetingHeader.unknown_speakers", { count: unknownSpeakers })}
          </Tag>
        )}
      </div>
    </header>
  );
}
