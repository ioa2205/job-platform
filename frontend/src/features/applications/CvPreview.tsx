import { Dialog } from "radix-ui";
import type { TailoredCv } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";

export function CvPreview({ cv }: { cv: TailoredCv }) {
  const { t } = useI18n();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button variant="secondary" className="bg-canvas">
          {t("applications.seeCv")}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu sm:p-10">
          <div className="flex items-start justify-between gap-5">
            <Dialog.Title className="text-xl font-semibold">{t("applications.cvPreview")}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="quiet">{t("applications.cancel")}</Button>
            </Dialog.Close>
          </div>
          <div className="mt-8 space-y-8 text-[0.9375rem] leading-relaxed">
            {cv.fullName && <h2 className="font-display text-display-sm font-medium">{cv.fullName}</h2>}
            {cv.headline && <p className="text-lg font-semibold">{cv.headline}</p>}
            {cv.contacts.length > 0 && <p className="text-ink-3">{cv.contacts.map((contact) => contact.value).join(" · ")}</p>}
            {cv.summary && (
              <section>
                <h3 className="mb-3 font-semibold">{t("applications.summary")}</h3>
                <p>{cv.summary.text}</p>
              </section>
            )}
            {cv.experience.length > 0 && (
              <section>
                <h3 className="mb-3 font-semibold">{t("applications.experience")}</h3>
                <div className="space-y-5">
                  {cv.experience.map((job) => (
                    <div key={job.factId}>
                      <p className="font-semibold">
                        {job.title}
                        {job.company && ` · ${job.company}`}
                      </p>
                      {job.period && <p className="text-ink-3">{job.period}</p>}
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        {job.bullets.map((bullet, index) => (
                          <li key={index}>{bullet.text}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {(
              [
                ["skills", cv.skills],
                ["languages", cv.languages],
                ["education", cv.education],
                ["certificates", cv.certificates],
              ] as const
            ).map(
              ([key, list]) =>
                list.length > 0 && (
                  <section key={key}>
                    <h3 className="mb-3 font-semibold">{t(`applications.${key}`)}</h3>
                    <ul className="space-y-1">
                      {list.map((item, index) => (
                        <li key={index}>{item.text}</li>
                      ))}
                    </ul>
                  </section>
                ),
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
