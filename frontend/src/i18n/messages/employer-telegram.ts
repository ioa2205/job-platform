/**
 * Hiring from Telegram (HIRING_PLAN.md H5): each member's Telegram settings on the hiring inbox page and the morning
 * brief's line in the inbox. Merged into `employer.telegram` of each catalog. Uzbek Cyrillic is written by hand. Keys
 * named `one`, `few`, `many` and `other` are plural forms.
 */
import type { CatalogOf } from "../types";

export const hiringTelegramEn = {
  title: "In Telegram",
  lead: "What you hear in Telegram about {company}. Everything also stays here in the inbox.",
  notify: {
    label: "Send me",
    instant: "Every new applicant",
    instantHelp: "A card for each applicant with Shortlist and Not a fit buttons, and the morning brief.",
    brief: "Only the morning brief",
    briefHelp: "Once a day: who is new, who is waiting, today’s interviews and offers.",
    off: "Nothing in Telegram",
    offHelp: "Only this inbox, with a reminder here when people wait more than 3 days.",
  },
  time: "Brief time",
  timeHint: "Uzbekistan time",
  days: { label: "Days", weekdays: "Monday to Friday", daily: "Every day" },
  save: "Save",
  saved: "Saved.",
  notLinked: "Your Telegram isn’t connected yet. <link>Connect it</link> to get these messages.",
  inboxBrief: {
    one: "Morning brief for {company}: {count} thing needs you today.",
    other: "Morning brief for {company}: {count} things need you today.",
  },
} as const;

export const hiringTelegramRu: CatalogOf<typeof hiringTelegramEn> = {
  title: "В Telegram",
  lead: "Что вы получаете в Telegram о компании {company}. Всё это остаётся и здесь, во входящих.",
  notify: {
    label: "Присылать",
    instant: "Каждого нового кандидата",
    instantHelp: "Карточка на каждого кандидата с кнопками «В избранное» и «Не подходит», и утренняя сводка.",
    brief: "Только утреннюю сводку",
    briefHelp: "Раз в день: кто новый, кто ждёт, собеседования и предложения на сегодня.",
    off: "Ничего в Telegram",
    offHelp: "Только эти входящие и напоминание здесь, если кандидаты ждут больше 3 дней.",
  },
  time: "Время сводки",
  timeHint: "по времени Узбекистана",
  days: { label: "Дни", weekdays: "С понедельника по пятницу", daily: "Каждый день" },
  save: "Сохранить",
  saved: "Сохранено.",
  notLinked: "Ваш Telegram ещё не подключён. <link>Подключите его</link>, чтобы получать эти сообщения.",
  inboxBrief: {
    one: "Утренняя сводка по {company}: сегодня вас ждёт {count} дело.",
    few: "Утренняя сводка по {company}: сегодня вас ждут {count} дела.",
    many: "Утренняя сводка по {company}: сегодня вас ждут {count} дел.",
    other: "Утренняя сводка по {company}: сегодня вас ждут {count} дела.",
  },
};

export const hiringTelegramUz: CatalogOf<typeof hiringTelegramEn> = {
  title: "Telegramda",
  lead: "{company} haqida Telegramda nimalar kelishi. Hammasi shu yerda, kiruvchilarda ham qoladi.",
  notify: {
    label: "Yuborish",
    instant: "Har bir yangi nomzod",
    instantHelp: "Har bir nomzod uchun «Saralash» va «Mos emas» tugmalari bor kartochka hamda ertalabki xulosa.",
    brief: "Faqat ertalabki xulosa",
    briefHelp: "Kuniga bir marta: kim yangi, kim kutmoqda, bugungi suhbatlar va takliflar.",
    off: "Telegramda hech narsa",
    offHelp: "Faqat shu kiruvchilar, nomzodlar 3 kundan ortiq kutsa, shu yerda eslatma.",
  },
  time: "Xulosa vaqti",
  timeHint: "O‘zbekiston vaqti bilan",
  days: { label: "Kunlar", weekdays: "Dushanbadan jumagacha", daily: "Har kuni" },
  save: "Saqlash",
  saved: "Saqlandi.",
  notLinked: "Telegramingiz hali ulanmagan. Bu xabarlarni olish uchun <link>uni ulang</link>.",
  inboxBrief: {
    one: "{company} bo‘yicha ertalabki xulosa: bugun sizni {count} ta ish kutmoqda.",
    other: "{company} bo‘yicha ertalabki xulosa: bugun sizni {count} ta ish kutmoqda.",
  },
};

export const hiringTelegramCyrl: CatalogOf<typeof hiringTelegramEn> = {
  title: "Телеграмда",
  lead: "{company} ҳақида Телеграмда нималар келиши. Ҳаммаси шу ерда, кирувчиларда ҳам қолади.",
  notify: {
    label: "Юбориш",
    instant: "Ҳар бир янги номзод",
    instantHelp: "Ҳар бир номзод учун «Саралаш» ва «Мос эмас» тугмалари бор карточка ҳамда эрталабки хулоса.",
    brief: "Фақат эрталабки хулоса",
    briefHelp: "Кунига бир марта: ким янги, ким кутмоқда, бугунги суҳбатлар ва таклифлар.",
    off: "Телеграмда ҳеч нарса",
    offHelp: "Фақат шу кирувчилар, номзодлар 3 кундан ортиқ кутса, шу ерда эслатма.",
  },
  time: "Хулоса вақти",
  timeHint: "Ўзбекистон вақти билан",
  days: { label: "Кунлар", weekdays: "Душанбадан жумагача", daily: "Ҳар куни" },
  save: "Сақлаш",
  saved: "Сақланди.",
  notLinked: "Телеграмингиз ҳали уланмаган. Бу хабарларни олиш учун <link>уни уланг</link>.",
  inboxBrief: {
    one: "{company} бўйича эрталабки хулоса: бугун сизни {count} та иш кутмоқда.",
    other: "{company} бўйича эрталабки хулоса: бугун сизни {count} та иш кутмоқда.",
  },
};
