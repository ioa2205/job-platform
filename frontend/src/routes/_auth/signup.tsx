import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { AuthHeading, MethodButtons, PhoneForm } from "@/features/auth/parts";
import { forgetEmployerNext, isSafeNext, rememberNext } from "@/features/auth/session";
import { authConfigQueryOptions } from "@/features/session/queries";
import { rich, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/signup")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => (isSafeNext(search.next) ? { next: search.next } : {}),
  beforeLoad: ({ search }) => (search.next ? rememberNext(search.next) : forgetEmployerNext()),
  staticData: { authPanel: "signup", authFoot: "consent", authAudience: "candidate" },
  component: SignUp,
});

function SignUp() {
  const { t } = useI18n();
  const auth = useQuery(authConfigQueryOptions).data;
  const [phoneOpen, setPhoneOpen] = useState(false);
  useDocumentTitle(t("auth.signup.title"));

  return (
    <>
      <AuthHeading title={t("auth.signup.title")} lead={t("auth.signup.lead")} />
      <div className="mt-10">
        <MethodButtons
          mode="signup"
          phone={
            phoneOpen ? (
              <div className="mt-3 animate-fade-in">
                <PhoneForm label={t("auth.phone.label")} focusOnMount />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setPhoneOpen(true)}
                className={cn(buttonClass({ variant: "secondary", size: "lg" }), "w-full")}
              >
                <Icon name="phone" size={18} />
                {t("auth.signup.phone")}
              </button>
            )
          }
        />
      </div>
      {auth?.telegramEnabled && <p className="mt-5 text-[0.9375rem] leading-relaxed text-ink-3">{t("auth.signup.hint")}</p>}
      <p className="mt-12 text-ink-2">
        {rich(t("auth.signup.haveAccount"), {
          link: (chunk) => (
            <Link to="/login" className="font-semibold text-ink hover:text-link-hover">
              {chunk}
            </Link>
          ),
        })}
      </p>
    </>
  );
}
