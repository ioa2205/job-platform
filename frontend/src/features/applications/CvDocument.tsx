import type { ReactNode } from "react";
import type { TailoredCv } from "@/api/types";
import { useI18n } from "@/i18n";
import { createTranslator } from "@/i18n/catalog";
import { fromApiLocale } from "@/i18n/locales";
import { webLink } from "@/features/profile/contacts";
import { contactDisplay, periodDisplay } from "./cv";
import { cvLayout } from "@/lib/cv-layout";
import "./cv-document.css";
import type { CvTemplate } from "./CvTemplatePicker";

type Entry = TailoredCv["experience"][number];
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="cv-section">
    <h3>{title}</h3>
    {children}
  </section>
);
const Entries = ({ entries, title, locale }: { entries: Entry[]; title: string; locale: string }) =>
  entries.length > 0 && (
    <Section title={title}>
      {entries.map((entry, index) => (
        <div className="cv-entry" key={`${entry.factId}-${index}`}>
          <div className="cv-entry-heading">
            <h4>
              {entry.url && webLink(entry.url) ? (
                <a href={webLink(entry.url)!} title={webLink(entry.url)!} target="_blank" rel="noopener noreferrer">
                  {entry.title}
                </a>
              ) : (
                entry.title
              )}
              {entry.company && <span className="cv-company"> | {entry.company}</span>}
            </h4>
            <span className="cv-date">{[periodDisplay(entry.period, locale), entry.location].filter(Boolean).join(" | ")}</span>
          </div>
          {entry.bullets.length > 0 && (
            <ul>
              {entry.bullets.map((item, n) => (
                <li key={n}>{item.text}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </Section>
  );
const Contact = ({ contact }: { contact: TailoredCv["contacts"][number] }) => {
  const item = contactDisplay(contact);
  return item.href ? (
    <a href={item.href} title={item.href} target="_blank" rel="noopener noreferrer">
      {item.text}
    </a>
  ) : (
    <span>{item.text}</span>
  );
};

export function CvDocument({
  cv: input,
  language,
  template = "ats",
}: {
  cv: TailoredCv;
  language?: "en" | "ru" | "uz" | "uz_cyrl";
  template?: CvTemplate;
}) {
  const { cv, headerContacts, additionalContacts } = cvLayout(input);
  const i18n = useI18n();
  const locale = language ? (language === "uz_cyrl" ? "uz-Cyrl" : fromApiLocale(language, "uz-Latn")) : i18n.locale;
  const { t } = createTranslator(locale);
  const skillGroups = new Map<string, string[]>();
  for (const skill of cv.skills) skillGroups.set(skill.category ?? "", [...(skillGroups.get(skill.category ?? "") ?? []), skill.text]);
  const direct = headerContacts.filter((contact) => ["email", "phone"].includes(contact.type));
  const links = headerContacts.filter((contact) => !["email", "phone"].includes(contact.type));
  return (
    <article className={`cv-document cv-document-${template}`} lang={locale} aria-label={t("cv.preview")}>
      <header className="cv-header">
        {cv.fullName && <h2>{cv.fullName}</h2>}
        {cv.headline && (template !== "ats" || cv.headline !== cv.experience[0]?.title) && <p className="cv-headline">{cv.headline}</p>}
        {(cv.location || direct.length > 0) && (
          <div className="cv-contacts">
            {cv.location && <span>{cv.location}</span>}
            {direct.map((contact, n) => (
              <Contact key={n} contact={contact} />
            ))}
          </div>
        )}
        {links.length > 0 && (
          <div className="cv-contacts">
            {links.map((contact, n) => (
              <Contact key={n} contact={contact} />
            ))}
          </div>
        )}
      </header>
      {cv.summary && (
        <Section title={t("cv.summary")}>
          <p className="cv-summary">{cv.summary.text}</p>
        </Section>
      )}
      <Entries locale={locale} entries={cv.experience} title={t("cv.experience")} />
      {cv.education.length > 0 && (
        <Section title={t("cv.education")}>
          {cv.education.map((item, n) => (
            <div className="cv-entry" key={n}>
              {item.title ? (
                <>
                  <div className="cv-entry-heading">
                    <h4>{item.title}</h4>
                    <span className="cv-date">{periodDisplay(item.period, locale)}</span>
                  </div>
                  {item.institution && <p>{item.institution}</p>}
                  {item.details && item.details.length > 0 && (
                    <ul>
                      {item.details.map((detail, index) => (
                        <li key={index}>{detail}</li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p>{item.text}</p>
              )}
            </div>
          ))}
        </Section>
      )}
      <Entries locale={locale} entries={cv.projects ?? []} title={t("cv.projects")} />
      {(cv.skills.length > 0 || cv.languages.length > 0) && (
        <Section title={t("cv.skills")}>
          {[...skillGroups].map(([category, skills]) => (
            <p className="cv-skill-group" key={category}>
              {category && <strong>{category}: </strong>}
              {skills.join(", ")}
            </p>
          ))}
          {cv.languages.length > 0 && (
            <p className="cv-languages">
              <strong>{t("cv.languages")}: </strong>
              {cv.languages.map((item) => item.text).join(" · ")}
            </p>
          )}
        </Section>
      )}
      {(
        [
          ["certificates", cv.certificates],
          ["achievements", cv.achievements ?? []],
        ] as const
      ).map(
        ([key, items]) =>
          items.length > 0 && (
            <Section key={key} title={t(`cv.${key}`)}>
              <ul>
                {items.map((item, n) => (
                  <li key={n}>{item.text}</li>
                ))}
              </ul>
            </Section>
          ),
      )}
      <Entries locale={locale} entries={cv.volunteering ?? []} title={t("cv.volunteering")} />
      {additionalContacts.length > 0 && (
        <Section title={t("cv.additionalLinks")}>
          <div className="cv-additional-links">
            {additionalContacts.map((contact, index) => (
              <Contact key={index} contact={contact} />
            ))}
          </div>
        </Section>
      )}
    </article>
  );
}
