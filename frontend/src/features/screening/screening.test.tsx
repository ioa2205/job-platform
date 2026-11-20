import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import type { Application, NotificationItem } from "@/api/types";
import { EmployerQuestions } from "@/features/applications/EmployerQuestions";
import { formOf, contentOf, questionProblem, questionsOf, sameChecklist, type QuestionRow } from "@/features/employer/posting-form";
import { CompactAnswers, QuestionsEditor } from "@/features/employer/ScreeningQuestions";
import { listSearch } from "@/features/employer/submissions";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { answerLabel, answeredNo, questionLabel, unanswered } from "./questions";

vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

const en = createTranslator("en");

function wrap(children: ReactNode, locale: "en" | "ru" = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <I18nContext value={{ ...createTranslator(locale), setLocale: () => {} }}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </I18nContext>,
  );
}

/** HIRING_PLAN.md H9: the rules both sides share. */
describe("screening questions", () => {
  it("shows a standard question in the reader's language by its key, and a custom one as written", () => {
    expect(questionLabel({ type: "standard", key: "relocation", text: "Boshqa shaharga ko‘chishga tayyormisiz?" }, en)).toBe(
      "Are you open to relocation?",
    );
    expect(questionLabel({ type: "standard", key: "relocation" }, createTranslator("ru"))).toBe("Готовы ли вы к переезду?");
    expect(questionLabel({ type: "yes_no", key: null, text: "Do you have a driving licence?" }, en)).toBe("Do you have a driving licence?");
    // An unknown key never becomes visible text on its own.
    expect(questionLabel({ type: "standard", key: "nope", text: "Fallback" }, en)).toBe("Fallback");
    expect(answerLabel({ type: "yes_no", answer: "no" }, en)).toBe("No");
    expect(answerLabel({ type: "text", answer: "From March" }, en)).toBe("From March");
    expect(unanswered([{ answer: null }, { answer: " " }, { answer: "yes" }])).toHaveLength(2);
    expect(answeredNo({ type: "yes_no", mustBeYes: true, answer: "no" })).toBe(true);
    expect(answeredNo({ type: "yes_no", mustBeYes: false, answer: "no" })).toBe(false);
  });

  it("sends complete questions only, keeps ids, and round-trips through the form", () => {
    const rows: QuestionRow[] = [
      { id: "qa1b2c3d4e5", type: "standard", key: "start_date" },
      { type: "yes_no", text: "  Do you have a driving licence? ", mustBeYes: true },
      { type: "text", text: "do you have a DRIVING licence?", mustBeYes: false },
      { type: "text", text: "Hi", mustBeYes: false },
      { type: "text", text: "Which shift suits you?", mustBeYes: true },
    ];
    expect(questionsOf(rows)).toEqual([
      { id: "qa1b2c3d4e5", type: "standard", key: "start_date" },
      { type: "yes_no", text: "Do you have a driving licence?", mustBeYes: true },
      // The duplicate and the too-short one stay in the form only; mustBeYes is for yes/no questions.
      { type: "text", text: "Which shift suits you?" },
    ]);
    expect(questionProblem(rows, 2)).toBe("duplicate");
    expect(questionProblem(rows, 3)).toBe("tooShort");
    expect(questionProblem(rows, 4)).toBeNull();
    const content = contentOf({ ...formOf({}), questions: rows });
    expect(contentOf(formOf(content))).toEqual(content);
    expect(contentOf(formOf({})).questions).toEqual([]);
  });

  it("re-reads applicants when a question where only a yes fits changes, not for other questions", () => {
    const base = { ...formOf({}), questions: [{ type: "yes_no", text: "Can you work weekends?", mustBeYes: false }] as QuestionRow[] };
    const must = { ...base, questions: [{ type: "yes_no", text: "Can you work weekends?", mustBeYes: true }] as QuestionRow[] };
    expect(sameChecklist(base, { ...base, questions: [...base.questions, { type: "standard", key: "portfolio" }] })).toBe(true);
    expect(sameChecklist(base, must)).toBe(false);
    expect(sameChecklist(must, { ...must, questions: [{ type: "yes_no", text: "can you work  WEEKENDS?", mustBeYes: true }] })).toBe(true);
  });

  it("keeps the answer filter from the URL only when the API would accept it", () => {
    expect(listSearch({ answer: "no" }).answer).toBe("no");
    expect(listSearch({ answer: "qa1b2c3d4e5:yes" }).answer).toBe("qa1b2c3d4e5:yes");
    expect(listSearch({ answer: "qa1b2c3d4e5:maybe" }).answer).toBeUndefined();
    expect(listSearch({ answer: "<script>" }).answer).toBeUndefined();
  });

  it("tells the candidate how many questions wait, in their language, and links to the application", () => {
    const item: NotificationItem = {
      id: "n",
      kind: "application_answers_needed",
      data: { applicationId: "app-1", vacancyId: "v", title: "Cashier", company: "Oila", count: 1 },
      deliveredVia: [],
      readAt: null,
      createdAt: "2026-11-20T08:00:00.000Z",
    };
    expect(notificationText(item, en)).toBe("Answer 1 question to apply to Cashier.");
    expect(notificationText({ ...item, data: { ...item.data, count: 2 } }, createTranslator("ru"))).toBe(
      "Ответьте на 2 вопроса, чтобы откликнуться на Cashier.",
    );
    expect(notificationText(item, createTranslator("uz-Cyrl"))).toBe("Cashier вакансиясига ариза бериш учун 1 та саволга жавоб беринг.");
    expect(notificationTarget(item)).toBe("/applications/app-1");
  });
});

function Editor({ initial = [] as QuestionRow[] }) {
  const [rows, setRows] = useState<QuestionRow[]>(initial);
  return (
    <>
      <QuestionsEditor rows={rows} onChange={setRows} readOnly={false} />
      <output data-testid="sent">{JSON.stringify(questionsOf(rows))}</output>
    </>
  );
}

describe("the editor's Questions (optional)", () => {
  it("adds common questions as chips and custom ones, stops at three, and previews what candidates see", async () => {
    const user = userEvent.setup();
    wrap(<Editor />);
    expect(screen.getByText("No questions: candidates apply with their CV and message.")).toBeInTheDocument();
    const chip = screen.getByRole("button", { name: "When can you start?" });
    await user.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Add a yes or no question" }));
    const input = screen.getByLabelText("Question 2");
    expect(input).toHaveFocus();
    await user.paste("Do you have a driving licence?");
    await user.click(screen.getByLabelText("Only a yes fits"));
    await user.click(screen.getByRole("button", { name: "Add a question with a written answer" }));
    await user.click(screen.getByLabelText("Question 3"));
    await user.paste("Which shift suits you?");
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(screen.getByText("That’s 3. Remove one to add another.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Are you open to relocation?" })).toBeDisabled();
    expect(JSON.parse(screen.getByTestId("sent").textContent!)).toEqual([
      { type: "standard", key: "start_date" },
      { type: "yes_no", text: "Do you have a driving licence?", mustBeYes: true },
      { type: "text", text: "Which shift suits you?" },
    ]);
    const preview = screen.getByTestId("screening-questions");
    expect(preview).toHaveTextContent("What candidates see");
    expect(preview).toHaveTextContent("1.When can you start?Written answer");
    expect(preview).toHaveTextContent("2.Do you have a driving licence?Yes or no");
    await user.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("says why a custom question would not be sent", async () => {
    const user = userEvent.setup();
    wrap(<Editor initial={[{ type: "text", text: "Hi", mustBeYes: false }]} />);
    expect(screen.getByText("Write the question: at least 3 characters.")).toBeInTheDocument();
    expect(screen.getByLabelText("Question 1")).toHaveAttribute("aria-invalid", "true");
    await user.type(screen.getByLabelText("Question 1"), "ring?");
    expect(screen.queryByText(/at least 3 characters/)).not.toBeInTheDocument();
  });

  it("shows answers on a row in short form, a no where only a yes fits in apricot", () => {
    wrap(
      <CompactAnswers
        answers={[
          { id: "q1", type: "yes_no", key: null, text: "Driving licence?", mustBeYes: true, answer: "no" },
          { id: "q2", type: "standard", key: "start_date", text: "Qachondan?", mustBeYes: false, answer: "In two weeks" },
        ]}
      />,
    );
    const [no, written] = screen.getAllByRole("listitem");
    expect(no).toHaveTextContent("Driving licence?: No");
    expect(no).toHaveClass("bg-apricot-soft");
    expect(written).toHaveTextContent("When can you start?: In two weeks");
    expect(written).not.toHaveClass("bg-apricot-soft");
  });
});

const stamp = "2026-11-20T08:00:00Z";
const question = (over: Partial<NonNullable<NonNullable<Application["materials"]>["questions"]>[number]>) => ({
  id: "q1",
  type: "yes_no" as const,
  key: null,
  text: "Do you have a driving licence?",
  mustBeYes: true,
  answer: null,
  fromSaved: false,
  ...over,
});
const application = (questions: ReturnType<typeof question>[]): Application => ({
  id: "app-1",
  vacancyId: "v",
  matchId: null,
  channel: "platform",
  target: "Oila Market",
  status: "prepared",
  language: "en",
  materials: { questions } as unknown as Application["materials"],
  check: null,
  generatedBy: null,
  evidence: null,
  error: null,
  origin: "candidate",
  sendAt: null,
  submittedAt: null,
  statusChangedAt: stamp,
  createdAt: stamp,
  instructions: { channel: "platform", target: "Oila Market", link: null },
  allowedStatuses: ["withdrawn"],
});

describe("answering in Review and send", () => {
  it("shows saved answers, takes a yes or no, and saves an answer for next time when asked", async () => {
    const bodies: unknown[] = [];
    const answered = application([question({ answer: "yes" }), question({ id: "q2", type: "standard", key: "start_date", text: "x" })]);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
        const request = input as Request;
        if (request.method === "PUT") bodies.push(await request.json());
        return Response.json({ application: answered });
      }),
    );
    const user = userEvent.setup();
    wrap(
      <EmployerQuestions
        application={application([
          question({ answer: null }),
          question({ id: "q2", type: "standard", key: "start_date", text: "x", answer: "In March", fromSaved: true }),
        ])}
        company="Oila"
      />,
    );
    expect(screen.getByText("Oila asks 2 questions. Your answers go with your application.")).toBeInTheDocument();
    expect(screen.getByText("In March")).toBeInTheDocument();
    expect(screen.getByText("From your saved answers")).toBeInTheDocument();
    expect(screen.getByText("Answer 1 question to send.")).toBeInTheDocument();
    await user.click(screen.getAllByLabelText("Save for next time")[0]!);
    await user.click(screen.getByLabelText("Yes"));
    await waitFor(() => expect(bodies).toEqual([{ answers: [{ id: "q1", answer: "yes", save: true }] }]));
  });

  it("writes a new answer for a text question and shows the server's refusal in the reader's language", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(Response.json({ error: { code: "invalid_answer", message: "Never show this" } }, { status: 400 })),
    );
    const user = userEvent.setup();
    wrap(<EmployerQuestions application={application([question({ type: "text", text: "Which shift suits you?" })])} company={null} />);
    const save = screen.getByRole("button", { name: "Save answer" });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText("Which shift suits you?"), "Mornings");
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Answer yes or no.");
    expect(screen.queryByText("Never show this")).not.toBeInTheDocument();
  });

  it("shows nothing for a vacancy without questions", () => {
    const { container } = wrap(<EmployerQuestions application={application([])} company="Oila" />);
    expect(container).toBeEmptyDOMElement();
  });
});
