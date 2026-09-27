/**
 * Rule-based warning signs for vacancies. Runs on every vacancy, with or without AI.
 * Keywords are written in normalized form (see text.ts → normalize): Latin letters,
 * lowercase, no apostrophes. Russian and Uzbek Cyrillic are transliterated before matching,
 * so "предоплата" is matched by "predoplat" and "to'lov" by "tolov".
 */
import type { VacancyFlag } from "../db/schema.js";
import { normalize } from "./text.js";

type Rule = { code: string; severity: VacancyFlag["severity"]; patterns: RegExp[] };

const RULES: Rule[] = [
  {
    code: "payment_request",
    severity: "danger",
    // Only requests that the candidate pays. Accounting duties ("страховые взносы", "импортные предоплаты") and
    // "бесплатное обучение" are normal and must not match (checked against live hh.uz vacancies, 28 Sep 2026).
    patterns: [
      /predoplat\w* (za|v razmere)/,
      /(nujn|trebuetsya|neobxodim)\w* (vnesti )?predoplat/,
      /(vstupitel|registratsion|garantiyn)\w* vznos/,
      /vznos\w* za (obuchen|oformlen|dokument|registrats|formu|mesto)/,
      /oplat\w* za (obuchen|oformlen|dokument|registrats|formu)/,
      /\bplatn\w* obuchen/,
      /oldindan tolov/,
      /tolov qilish(ingiz)? kerak/,
      /(royxatdan otish|oqish|hujjat\w*) uchun tolov/,
      /registration fee/,
      /pay (for|the) (training|registration|uniform|documents)/,
      /\bzalog\b/,
      /kafolat puli/,
      /deposit (is )?required/,
    ],
  },
  {
    code: "card_details_request",
    severity: "danger",
    patterns: [/nomer karti/, /karta raqam/, /card number/, /\bcvv\b/, /sms ?kod/, /sms code/, /karta malumot/],
  },
  {
    // "Ставка" alone is a pay rate ("полная ставка", "foiz stavkalari"), so only betting phrases count.
    code: "betting",
    severity: "danger",
    patterns: [/kazino/, /casino/, /bukmeker/, /stavk\w* na sport/, /sport\w* stavk/, /\bbetting\b/, /sports? bets?/],
  },
  {
    code: "crypto_scheme",
    severity: "danger",
    patterns: [
      /(kripto|crypto|p2p)\w*[\s-]+(arbitra|savdo daromad)/,
      /arbitra\w* (kripto|crypto|trafika)/,
      /binary option/,
      /binarn\w* opts/,
    ],
  },
  {
    // Legitimate exchanges and brokerages exist; worth a warning, not hiding.
    code: "crypto_or_forex",
    severity: "warning",
    patterns: [/\bkripto/, /\bcrypto/, /bitcoin/, /\bforex\b/, /\bforeks\b/],
  },
  {
    code: "easy_money",
    severity: "warning",
    patterns: [
      /l[eyo]*gk\w* zarabot/,
      /bistr\w* zarabot/,
      /oson pul/,
      /tez pul/,
      /easy money/,
      /earn from home/,
      /passiv\w* (doxod|daromad|income)/,
      /setev\w* marketing/,
      /\bmlm\b/,
      /uydan turib .*\$\d{3,}/,
      /kuniga \d{2,}\s?\$/,
      /bez vlojeni/,
      /sarmoyasiz/,
    ],
  },
  {
    code: "personal_documents_request",
    severity: "warning",
    patterns: [/pasport\w* dann/, /kopi\w* pasport/, /pasport nusxa/, /passport (copy|details|scan)/, /pasport malumot/],
  },
  {
    code: "work_abroad",
    severity: "info",
    patterns: [
      /za granits/,
      /zarubej/,
      /chet ?el/,
      /chet davlat/,
      /\babroad\b/,
      /koreya|korea/,
      /turkiya|turtsiya/,
      /\bdubai|dubay|baa\b/,
      /polsha|poland/,
      /germaniya|germany/,
      /yevropa|evropa|europe/,
      /velikobritan|buyuk britaniya/,
    ],
  },
];

const LICENSE = /(litsenz|license|licence|litsenziya)/;

export type ScamCheckInput = {
  text: string;
  company: string | null;
  monthlyUzsMax: number | null;
  experienceYearsMin: number | null;
  usdUzsRate: number;
  aiRedFlags?: string[];
};

export function checkVacancyFlags(input: ScamCheckInput): { flags: VacancyFlag[]; score: number } {
  const text = normalize(input.text);
  const flags: VacancyFlag[] = [];
  for (const rule of RULES) {
    if (rule.patterns.some((p) => p.test(text))) flags.push({ code: rule.code, severity: rule.severity });
  }
  // Work abroad is normal in itself; without a licensed agency it is a warning sign.
  const abroad = flags.find((f) => f.code === "work_abroad");
  if (abroad && !LICENSE.test(text)) abroad.severity = "warning";

  // Very high pay with no experience asked is a classic lure.
  const usdMonthly = input.monthlyUzsMax !== null ? input.monthlyUzsMax / input.usdUzsRate : null;
  if (usdMonthly !== null && usdMonthly > 3000 && (input.experienceYearsMin ?? 0) === 0) {
    flags.push({ code: "unrealistic_pay", severity: "warning" });
  }
  if (!input.company) flags.push({ code: "no_company_name", severity: "info" });
  if ((input.aiRedFlags ?? []).length > 0 && !flags.some((f) => f.severity !== "info")) {
    flags.push({ code: "ai_suspicious", severity: "warning" });
  }

  const weights = { danger: 50, warning: 20, info: 5 } as const;
  const score = Math.min(
    100,
    flags.reduce((sum, f) => sum + weights[f.severity], 0),
  );
  return { flags, score };
}

/** Vacancies at or above this score are hidden from candidates. */
export const SCAM_HIDE_THRESHOLD = 50;
