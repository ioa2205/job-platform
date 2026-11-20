import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmployerOfferCard } from "@/features/applications/EmployerOfferCard";
import { openOffersOptions, type CandidateOffer } from "@/features/employer/interviewing";

/**
 * Job offers waiting for the candidate's answer, on Today (HIRING_PLAN.md H7). A card the candidate just answered stays,
 * showing their answer, until they leave the page.
 */
export function TodayOffers() {
  const open = useQuery(openOffersOptions);
  const [answered, setAnswered] = useState<CandidateOffer[]>([]);
  const items = [...(open.data ?? []).filter((item) => !answered.some((a) => a.id === item.id)), ...answered].sort((a, b) =>
    a.answerBy.localeCompare(b.answerBy),
  );
  if (!items.length) return null;
  return (
    <div className="mb-7 space-y-3">
      {items.map((item) => (
        <EmployerOfferCard
          key={item.id}
          offer={answered.find((a) => a.id === item.id) ?? item}
          title={item.title}
          onAnswered={(answer) => setAnswered((list) => [...list.filter((a) => a.id !== item.id), { ...item, ...answer }])}
        />
      ))}
    </div>
  );
}
