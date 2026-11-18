/**
 * Trust and reach (EMPLOYER_ADMIN_PLAN.md → M7). `trust*` is the top-level `trust` key: the company card on a job's
 * page and the public vacancy page `/v/$vacancyId`. `share*` merges into `employer.share` (the posting page's share
 * panel). Uzbek Cyrillic is written by hand.
 */
import type { CatalogOf } from "../types";

export const trustEn = {
  card: {
    title: "About the employer",
    verified: "Verified employer",
    verifiedBody: "{app} checked by hand that the company is registered and that this account really acts for it.",
    unverified: "Not verified yet: {app} has not checked this company.",
    kind: { agency: "Recruiting agency", individual: "Sole proprietor" },
    size: "{size} people",
    since: "On {app} since {date}",
    reply: {
      one: "Usually answers in about {count} day",
      other: "Usually answers in about {count} days",
    },
    replyFast: "Usually answers within a day",
    website: "Website",
    telegram: "Telegram",
  },
  publicPage: {
    eyebrow: "Vacancy on {app}",
    about: "About the job",
    apply: "Apply with {app}",
    applyNote: "Sign up or log in: {app} prepares your CV and message, and the application goes straight to the employer’s inbox.",
    signedInNote: "Open it in your job search to see how it fits you, and apply there.",
    logIn: "I already have an account",
    notFoundTitle: "This vacancy is not available",
    notFoundBody: "The link may be mistyped, or the employer has taken the vacancy down for now.",
    closedTitle: "This vacancy is closed",
    closedBody: "The employer is no longer taking applications. Other vacancies are waiting for you.",
    seeJobs: "See other vacancies",
  },
} as const;

export const shareEn = {
  title: "Share this vacancy",
  body: "Put this link in your channel posts so applications arrive here.",
  preview: "While hiring is in preview, only admin accounts can open this link. Share it once hiring is open to everyone.",
  linkLabel: "Public link",
  copy: "Copy link",
  copied: "Link copied",
  telegram: "Share in Telegram",
  text: "{title} — apply on {app}",
} as const;

type Trust = CatalogOf<typeof trustEn>;
type Share = CatalogOf<typeof shareEn>;

export const trustRu: Trust = {
  card: {
    title: "О работодателе",
    verified: "Проверенный работодатель",
    verifiedBody: "{app} вручную проверил, что компания зарегистрирована и что этот аккаунт действительно её представляет.",
    unverified: "Пока не проверен: {app} ещё не проверял эту компанию.",
    kind: { agency: "Кадровое агентство", individual: "Индивидуальный предприниматель" },
    size: "{size} человек",
    since: "В {app} с {date}",
    reply: {
      one: "Обычно отвечает примерно за {count} день",
      few: "Обычно отвечает примерно за {count} дня",
      many: "Обычно отвечает примерно за {count} дней",
      other: "Обычно отвечает примерно за {count} дня",
    },
    replyFast: "Обычно отвечает в течение дня",
    website: "Сайт",
    telegram: "Telegram",
  },
  publicPage: {
    eyebrow: "Вакансия на {app}",
    about: "О работе",
    apply: "Откликнуться через {app}",
    applyNote: "Зарегистрируйтесь или войдите: {app} подготовит резюме и сообщение, а отклик придёт прямо работодателю.",
    signedInNote: "Откройте её в поиске работы, чтобы увидеть, подходит ли она вам, и откликнуться.",
    logIn: "У меня уже есть аккаунт",
    notFoundTitle: "Эта вакансия недоступна",
    notFoundBody: "Возможно, ссылка набрана с ошибкой или работодатель временно снял вакансию.",
    closedTitle: "Эта вакансия закрыта",
    closedBody: "Работодатель больше не принимает отклики. Вас ждут другие вакансии.",
    seeJobs: "Другие вакансии",
  },
};

export const shareRu: Share = {
  title: "Поделитесь вакансией",
  body: "Добавляйте эту ссылку в посты своих каналов, чтобы отклики приходили сюда.",
  preview:
    "Пока найм в режиме предпросмотра, эту ссылку открывают только аккаунты администраторов. Делитесь ею, когда найм откроется для всех.",
  linkLabel: "Публичная ссылка",
  copy: "Скопировать ссылку",
  copied: "Ссылка скопирована",
  telegram: "Поделиться в Telegram",
  text: "{title} — отклик через {app}",
};

export const trustUz: Trust = {
  card: {
    title: "Ish beruvchi haqida",
    verified: "Tasdiqlangan ish beruvchi",
    verifiedBody: "{app} kompaniya ro‘yxatdan o‘tganini va bu hisob haqiqatan uning nomidan ishlashini qo‘lda tekshirgan.",
    unverified: "Hali tasdiqlanmagan: {app} bu kompaniyani tekshirmagan.",
    kind: { agency: "Rekruting agentligi", individual: "Yakka tartibdagi tadbirkor" },
    size: "{size} kishi",
    since: "{date} dan beri {app} da",
    reply: {
      one: "Odatda taxminan {count} kunda javob beradi",
      other: "Odatda taxminan {count} kunda javob beradi",
    },
    replyFast: "Odatda bir kun ichida javob beradi",
    website: "Veb-sayt",
    telegram: "Telegram",
  },
  publicPage: {
    eyebrow: "{app} dagi vakansiya",
    about: "Ish haqida",
    apply: "{app} orqali ariza berish",
    applyNote:
      "Ro‘yxatdan o‘ting yoki kiring: {app} rezyume va xabaringizni tayyorlaydi, ariza esa to‘g‘ridan-to‘g‘ri ish beruvchiga boradi.",
    signedInNote: "Sizga mos kelishini ko‘rish va ariza berish uchun uni ish qidiruvingizda oching.",
    logIn: "Menda hisob bor",
    notFoundTitle: "Bu vakansiya mavjud emas",
    notFoundBody: "Havola noto‘g‘ri yozilgan yoki ish beruvchi vakansiyani vaqtincha olib tashlagan bo‘lishi mumkin.",
    closedTitle: "Bu vakansiya yopilgan",
    closedBody: "Ish beruvchi endi ariza qabul qilmayapti. Sizni boshqa vakansiyalar kutmoqda.",
    seeJobs: "Boshqa vakansiyalar",
  },
};

export const shareUz: Share = {
  title: "Vakansiyani ulashing",
  body: "Kanallaringizdagi postlarga shu havolani qo‘shing, shunda arizalar shu yerga keladi.",
  preview: "Sinov rejimida bu havolani faqat admin akkauntlari ochadi. Ishga olish hamma uchun ochilgandan keyin ulashing.",
  linkLabel: "Ochiq havola",
  copy: "Havolani nusxalash",
  copied: "Havola nusxalandi",
  telegram: "Telegram’da ulashish",
  text: "{title} — {app} orqali ariza bering",
};

export const trustCyrl: Trust = {
  card: {
    title: "Иш берувчи ҳақида",
    verified: "Тасдиқланган иш берувчи",
    verifiedBody: "{app} компания рўйхатдан ўтганини ва бу ҳисоб ҳақиқатан унинг номидан ишлашини қўлда текширган.",
    unverified: "Ҳали тасдиқланмаган: {app} бу компанияни текширмаган.",
    kind: { agency: "Рекрутинг агентлиги", individual: "Якка тартибдаги тадбиркор" },
    size: "{size} киши",
    since: "{date} дан бери {app} да",
    reply: {
      one: "Одатда тахминан {count} кунда жавоб беради",
      other: "Одатда тахминан {count} кунда жавоб беради",
    },
    replyFast: "Одатда бир кун ичида жавоб беради",
    website: "Веб-сайт",
    telegram: "Telegram",
  },
  publicPage: {
    eyebrow: "{app} даги вакансия",
    about: "Иш ҳақида",
    apply: "{app} орқали ариза бериш",
    applyNote: "Рўйхатдан ўтинг ёки киринг: {app} резюме ва хабарингизни тайёрлайди, ариза эса тўғридан-тўғри иш берувчига боради.",
    signedInNote: "Сизга мос келишини кўриш ва ариза бериш учун уни иш қидирувингизда очинг.",
    logIn: "Менда ҳисоб бор",
    notFoundTitle: "Бу вакансия мавжуд эмас",
    notFoundBody: "Ҳавола нотўғри ёзилган ёки иш берувчи вакансияни вақтинча олиб ташлаган бўлиши мумкин.",
    closedTitle: "Бу вакансия ёпилган",
    closedBody: "Иш берувчи энди ариза қабул қилмаяпти. Сизни бошқа вакансиялар кутмоқда.",
    seeJobs: "Бошқа вакансиялар",
  },
};

export const shareCyrl: Share = {
  title: "Вакансияни улашинг",
  body: "Каналларингиздаги постларга шу ҳаволани қўшинг, шунда аризалар шу ерга келади.",
  preview: "Синов режимида бу ҳаволани фақат админ аккаунтлари очади. Ишга олиш ҳамма учун очилгандан кейин улашинг.",
  linkLabel: "Очиқ ҳавола",
  copy: "Ҳаволани нусхалаш",
  copied: "Ҳавола нусхаланди",
  telegram: "Telegram’да улашиш",
  text: "{title} — {app} орқали ариза беринг",
};
