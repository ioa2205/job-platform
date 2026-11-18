/**
 * Claiming vacancies we collected (EMPLOYER_ADMIN_PLAN.md → M8): the lime note on Vacancies and its list. Merges into
 * `employer.claims`; the errors into `employer.errors`. Uzbek Cyrillic is written by hand.
 */
import type { CatalogOf } from "../types";

export const claimsEn = {
  found: {
    one: "I found {count} of your vacancies in Telegram channels",
    other: "I found {count} of your vacancies in Telegram channels",
  },
  foundAnywhere: {
    one: "I found {count} of your vacancies among the ones we collected",
    other: "I found {count} of your vacancies among the ones we collected",
  },
  body: "Their posts give your Telegram or your phone. Claim one and new applications arrive here, prepared, instead of in private messages. Candidates who already saw it keep it.",
  show: "Show them",
  hide: "Hide",
  listTitle: "Vacancies to claim",
  proof: {
    telegram: "Your Telegram username is in the post",
    phone: "Your phone number is in the post",
  },
  source: { telegram_channel: "Telegram channel", hh: "HH.uz" },
  collected: "Collected {date}",
  claim: "Claim",
  cancel: "Cancel",
  claimTitle: "Claim “{title}”?",
  claimBody:
    "It becomes your company’s vacancy: candidates see your company and apply on {app}, and you can edit, pause or close it like any other. Its other contacts stay on it.",
  claimed: "“{title}” is now yours. Applications will arrive in Applicants.",
  origin: "Claimed from a post we collected",
} as const;

export const claimErrorsEn = {
  company_not_verified: "Only a verified company can claim vacancies. Ask for verification on the Company page.",
  not_claimed: "No company has claimed this vacancy any more. Reload to see where it stands.",
} as const;

type Claims = CatalogOf<typeof claimsEn>;
type ClaimErrors = CatalogOf<typeof claimErrorsEn>;

export const claimsRu: Claims = {
  found: {
    one: "Я нашёл {count} вашу вакансию в Telegram-каналах",
    few: "Я нашёл {count} ваши вакансии в Telegram-каналах",
    many: "Я нашёл {count} ваших вакансий в Telegram-каналах",
    other: "Я нашёл {count} ваших вакансии в Telegram-каналах",
  },
  foundAnywhere: {
    one: "Я нашёл {count} вашу вакансию среди собранных",
    few: "Я нашёл {count} ваши вакансии среди собранных",
    many: "Я нашёл {count} ваших вакансий среди собранных",
    other: "Я нашёл {count} ваших вакансии среди собранных",
  },
  body: "В их постах указан ваш Telegram или телефон. Закрепите вакансию за собой, и новые отклики будут приходить сюда, уже подготовленными, а не в личные сообщения. Кандидаты, которые её уже видели, её не потеряют.",
  show: "Показать",
  hide: "Скрыть",
  listTitle: "Вакансии, которые можно закрепить",
  proof: {
    telegram: "В посте указан ваш Telegram",
    phone: "В посте указан ваш номер телефона",
  },
  source: { telegram_channel: "Telegram-канал", hh: "HH.uz" },
  collected: "Собрана {date}",
  claim: "Закрепить",
  cancel: "Отмена",
  claimTitle: "Закрепить «{title}»?",
  claimBody:
    "Она станет вакансией вашей компании: кандидаты увидят вашу компанию и откликнутся через {app}, а вы сможете изменить, приостановить или закрыть её, как любую другую. Другие контакты в ней останутся.",
  claimed: "«{title}» теперь ваша. Отклики будут приходить в раздел «Кандидаты».",
  origin: "Закреплена из собранного поста",
};

export const claimErrorsRu: ClaimErrors = {
  company_not_verified: "Закреплять вакансии может только проверенная компания. Запросите проверку на странице «Компания».",
  not_claimed: "Эта вакансия уже не закреплена ни за одной компанией. Обновите страницу.",
};

export const claimsUz: Claims = {
  found: {
    one: "Telegram kanallarida sizning {count} ta vakansiyangizni topdim",
    other: "Telegram kanallarida sizning {count} ta vakansiyangizni topdim",
  },
  foundAnywhere: {
    one: "Yig‘ilgan vakansiyalar orasida sizning {count} ta vakansiyangizni topdim",
    other: "Yig‘ilgan vakansiyalar orasida sizning {count} ta vakansiyangizni topdim",
  },
  body: "Ularning postlarida Telegram’ingiz yoki telefoningiz ko‘rsatilgan. Vakansiyani o‘zingizga biriktiring: yangi arizalar shaxsiy xabarlarga emas, shu yerga tayyor holda keladi. Uni ko‘rgan nomzodlar uni yo‘qotmaydi.",
  show: "Ko‘rsatish",
  hide: "Yashirish",
  listTitle: "Biriktirish mumkin bo‘lgan vakansiyalar",
  proof: {
    telegram: "Postda Telegram’ingiz ko‘rsatilgan",
    phone: "Postda telefon raqamingiz ko‘rsatilgan",
  },
  source: { telegram_channel: "Telegram kanali", hh: "HH.uz" },
  collected: "{date} da yig‘ilgan",
  claim: "Biriktirish",
  cancel: "Bekor qilish",
  claimTitle: "«{title}» biriktirilsinmi?",
  claimBody:
    "U kompaniyangiz vakansiyasiga aylanadi: nomzodlar kompaniyangizni ko‘radi va {app} orqali ariza beradi, siz esa uni boshqalari kabi tahrirlashingiz, to‘xtatishingiz yoki yopishingiz mumkin. Undagi boshqa kontaktlar saqlanadi.",
  claimed: "«{title}» endi sizniki. Arizalar «Nomzodlar» bo‘limiga keladi.",
  origin: "Yig‘ilgan postdan biriktirilgan",
};

export const claimErrorsUz: ClaimErrors = {
  company_not_verified: "Vakansiyalarni faqat tasdiqlangan kompaniya biriktira oladi. «Kompaniya» sahifasida tekshiruv so‘rang.",
  not_claimed: "Bu vakansiya endi hech qaysi kompaniyaga biriktirilmagan. Sahifani yangilang.",
};

export const claimsCyrl: Claims = {
  found: {
    one: "Telegram каналларида сизнинг {count} та вакансиянгизни топдим",
    other: "Telegram каналларида сизнинг {count} та вакансиянгизни топдим",
  },
  foundAnywhere: {
    one: "Йиғилган вакансиялар орасида сизнинг {count} та вакансиянгизни топдим",
    other: "Йиғилган вакансиялар орасида сизнинг {count} та вакансиянгизни топдим",
  },
  body: "Уларнинг постларида Telegram’ингиз ёки телефонингиз кўрсатилган. Вакансияни ўзингизга бириктиринг: янги аризалар шахсий хабарларга эмас, шу ерга тайёр ҳолда келади. Уни кўрган номзодлар уни йўқотмайди.",
  show: "Кўрсатиш",
  hide: "Яшириш",
  listTitle: "Бириктириш мумкин бўлган вакансиялар",
  proof: {
    telegram: "Постда Telegram’ингиз кўрсатилган",
    phone: "Постда телефон рақамингиз кўрсатилган",
  },
  source: { telegram_channel: "Telegram канали", hh: "HH.uz" },
  collected: "{date} да йиғилган",
  claim: "Бириктириш",
  cancel: "Бекор қилиш",
  claimTitle: "«{title}» бириктирилсинми?",
  claimBody:
    "У компаниянгиз вакансиясига айланади: номзодлар компаниянгизни кўради ва {app} орқали ариза беради, сиз эса уни бошқалари каби таҳрирлашингиз, тўхтатишингиз ёки ёпишингиз мумкин. Ундаги бошқа контактлар сақланади.",
  claimed: "«{title}» энди сизники. Аризалар «Номзодлар» бўлимига келади.",
  origin: "Йиғилган постдан бириктирилган",
};

export const claimErrorsCyrl: ClaimErrors = {
  company_not_verified: "Вакансияларни фақат тасдиқланган компания бириктира олади. «Компания» саҳифасида текширув сўранг.",
  not_claimed: "Бу вакансия энди ҳеч қайси компанияга бириктирилмаган. Саҳифани янгиланг.",
};
