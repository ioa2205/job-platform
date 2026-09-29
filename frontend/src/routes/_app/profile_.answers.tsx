import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { answersOptions, useDeleteAnswer, useSaveAnswer } from "@/features/profile/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/answers")({ component: Page });
function Page() {
  const { t } = useI18n();
  const answers = useQuery(answersOptions);
  useDocumentTitle(t("profile.answers.title"));
  return (
    <div className="mx-auto max-w-4xl pt-4">
      <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("profile.back")}
      </Link>
      <h1 className="mt-4 font-display text-display-md font-medium lg:text-display-lg">{t("profile.answers.title")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("profile.answers.lead")}</p>
      <QueryState query={answers} loading={<Skeleton className="mt-8 h-80" />}>
        {(data) => (
          <div className="mt-8 space-y-10">
            <section>
              {data.answers.length === 0 ? (
                <div className="rounded-card bg-surface p-6 sm:p-8">
                  <h2 className="text-xl font-semibold">{t("profile.answers.none")}</h2>
                  <p className="mt-2 text-ink-2">{t("profile.answers.noneBody")}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.answers.map((item) => (
                    <AnswerRow key={item.key} item={item} />
                  ))}
                </div>
              )}
            </section>
            {data.suggested.length > 0 && (
              <section>
                <h2 className="mb-4 text-sm font-semibold text-ink-3">{t("profile.answers.suggested")}</h2>
                <div className="space-y-3">
                  {data.suggested.map((item) => (
                    <AnswerEditor key={item.key} item={item} />
                  ))}
                </div>
              </section>
            )}
            <section>
              <h2 className="mb-4 text-sm font-semibold text-ink-3">{t("profile.answers.own")}</h2>
              <CustomAnswer />
            </section>
          </div>
        )}
      </QueryState>
    </div>
  );
}
function AnswerRow({ item }: { item: { key: string; question: string; answer: string } }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [editing, setEditing] = useState(false);
  const remove = useDeleteAnswer();
  return (
    <div className="rounded-card bg-surface p-6 sm:p-8">
      <h3 className="font-semibold">{item.question}</h3>
      {editing ? (
        <AnswerEditor item={item} onDone={() => setEditing(false)} />
      ) : (
        <p className="mt-2 line-clamp-3 whitespace-pre-line text-ink-2">{item.answer}</p>
      )}
      <div className="mt-3 flex gap-3">
        <Button variant="quiet" onClick={() => setEditing(!editing)}>
          {editing ? t("onboarding.facts.cancel") : t("onboarding.facts.edit")}
        </Button>
        <ConfirmAction
          trigger={<Button variant="quiet">{t("profile.answers.delete")}</Button>}
          title={t("profile.answers.deleteTitle")}
          body={t("profile.answers.deleteBody")}
          action={t("profile.answers.delete")}
          busy={remove.isPending}
          onConfirm={() => remove.mutate(item.key, { onSuccess: () => announce(t("profile.answers.deleted")) })}
        />
      </div>
      {remove.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, remove.error)}
        </p>
      )}
    </div>
  );
}
function AnswerEditor({ item, onDone }: { item: { key: string; question: string; answer?: string }; onDone?: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [answer, setAnswer] = useState(item.answer ?? "");
  const save = useSaveAnswer();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (answer.trim())
      save.mutate(
        { key: item.key, question: item.question, answer: answer.trim() },
        {
          onSuccess: () => {
            announce(t("profile.answers.saved"));
            onDone?.();
          },
        },
      );
  };
  return (
    <form onSubmit={submit} className={onDone ? "mt-4" : "rounded-card bg-surface p-6 sm:p-8"}>
      {!onDone && <h3 className="font-semibold">{item.question}</h3>}
      <label className="sr-only" htmlFor={`answer-${item.key}`}>
        {item.question}
      </label>
      <textarea
        id={`answer-${item.key}`}
        rows={4}
        required
        maxLength={5000}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        className="mt-3 w-full rounded-panel bg-canvas p-4 outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
      />
      <Button type="submit" className="mt-3" busy={save.isPending}>
        {t("onboarding.facts.save")}
      </Button>
      {save.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </form>
  );
}
function CustomAnswer() {
  const i18n = useI18n();
  const { t } = i18n;
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const save = useSaveAnswer();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    save.mutate(
      { key: `custom_${Date.now().toString(36)}`, question: question.trim(), answer: answer.trim() },
      {
        onSuccess: () => {
          setQuestion("");
          setAnswer("");
          announce(t("profile.answers.saved"));
        },
      },
    );
  };
  return (
    <form onSubmit={submit} className="rounded-card bg-surface p-6 sm:p-8">
      <label className="block font-semibold" htmlFor="own-question">
        {t("profile.answers.question")}
      </label>
      <input
        id="own-question"
        required
        maxLength={300}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        className="mt-2 h-12 w-full rounded-panel bg-canvas px-4"
      />
      <label className="mt-4 block font-semibold" htmlFor="own-answer">
        {t("profile.answers.answer")}
      </label>
      <textarea
        id="own-answer"
        required
        rows={4}
        maxLength={5000}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        className="mt-2 w-full rounded-panel bg-canvas p-4"
      />
      <Button type="submit" className="mt-3" busy={save.isPending}>
        {t("onboarding.facts.save")}
      </Button>
      {save.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </form>
  );
}
