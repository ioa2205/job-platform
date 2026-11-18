import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { InviteCard } from "@/features/applications/InviteCard";
import { openInvitesOptions, type CandidateInvites } from "@/features/employer/invites";

type Item = CandidateInvites[number];

/**
 * Interview invitations waiting for the candidate's answer, on Today (EMPLOYER_ADMIN_PLAN.md M6). A card the candidate
 * just answered stays, showing the answer and the link to the interview, until they leave the page.
 */
export function TodayInvites() {
  const open = useQuery(openInvitesOptions);
  const [answered, setAnswered] = useState<Item[]>([]);
  const items = [...(open.data ?? []).filter((item) => !answered.some((a) => a.id === item.id)), ...answered].sort((a, b) =>
    a.startsAt.localeCompare(b.startsAt),
  );
  if (!items.length) return null;
  return (
    <div className="mb-7 space-y-3">
      {items.map((item) => (
        <InviteCard
          key={item.id}
          invite={answered.find((a) => a.id === item.id) ?? item}
          title={item.title}
          onAnswered={(answer) => setAnswered((list) => [...list.filter((a) => a.id !== item.id), { ...item, ...answer }])}
        />
      ))}
    </div>
  );
}
