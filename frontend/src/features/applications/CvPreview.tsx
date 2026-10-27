import { CvDocument } from "./CvDocument";
import { Dialog } from "radix-ui";
import type { TailoredCv } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import type { CvTemplate } from "./CvTemplatePicker";

export function CvPreview({
  cv,
  language,
  template,
  updated = false,
}: {
  cv: TailoredCv;
  language?: "en" | "ru" | "uz" | "uz_cyrl";
  template?: CvTemplate;
  updated?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button variant="secondary" className="bg-canvas">
          {t(updated ? "cvExports.preview" : "applications.seeCv")}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-3 shadow-menu sm:p-6">
          <div className="flex items-start justify-between gap-5">
            <Dialog.Title className="text-xl font-semibold">{t("applications.cvPreview")}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="quiet">{t("applications.cancel")}</Button>
            </Dialog.Close>
          </div>
          <div className="mt-6">
            <CvDocument cv={cv} language={language} template={template} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
