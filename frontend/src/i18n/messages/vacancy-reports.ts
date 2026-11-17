/** "Report this vacancy" on the job detail (EMPLOYER_ADMIN_PLAN.md M4). Uzbek Cyrillic is written by hand. */
export const vacancyReportsEn = {
  action: "Report this vacancy",
  title: "What is wrong with this vacancy?",
  lead: "A person on our team reads every report. The employer is never told who reported.",
  reason_asks_for_money: "They ask for money, a deposit or card details",
  reason_fake_or_misleading: "It looks fake or misleading",
  reason_closed: "The job is already filled or closed",
  reason_duplicate: "The same vacancy appears more than once",
  reason_offensive: "It is offensive or discriminatory",
  reason_other: "Something else",
  details: "What happened? (optional)",
  detailsHint: "For example, what they asked you to pay. Up to 500 characters.",
  send: "Send report",
  cancel: "Cancel",
  doneTitle: "Thank you. We will check it.",
  doneBody:
    "We will look at this vacancy and remove it if the report is right. If several people say it asks for money, I hide it from matches until then. You can send a new report to change this one.",
  close: "Close",
} as const;

type Messages = Record<keyof typeof vacancyReportsEn, string>;

export const vacancyReportsRu: Messages = {
  action: "Пожаловаться на вакансию",
  title: "Что не так с этой вакансией?",
  lead: "Каждую жалобу читает человек из нашей команды. Работодатель никогда не узнает, кто пожаловался.",
  reason_asks_for_money: "Просят деньги, залог или данные карты",
  reason_fake_or_misleading: "Похоже на обман или вводит в заблуждение",
  reason_closed: "Место уже занято или вакансия закрыта",
  reason_duplicate: "Одна и та же вакансия встречается несколько раз",
  reason_offensive: "Оскорбительная или дискриминирующая",
  reason_other: "Другое",
  details: "Что произошло? (необязательно)",
  detailsHint: "Например, за что просили заплатить. До 500 символов.",
  send: "Отправить жалобу",
  cancel: "Отмена",
  doneTitle: "Спасибо. Мы проверим.",
  doneBody:
    "Мы посмотрим вакансию и уберём её, если жалоба подтвердится. Если несколько человек сообщат, что просят деньги, я до проверки скрою её из подборок. Отправьте жалобу ещё раз, чтобы изменить эту.",
  close: "Закрыть",
};

export const vacancyReportsUz: Messages = {
  action: "Vakansiya ustidan shikoyat qilish",
  title: "Bu vakansiyada nima noto‘g‘ri?",
  lead: "Har bir shikoyatni jamoamizdan bir kishi o‘qiydi. Ish beruvchi kim shikoyat qilganini hech qachon bilmaydi.",
  reason_asks_for_money: "Pul, garov yoki karta ma’lumotlarini so‘rashyapti",
  reason_fake_or_misleading: "Soxta yoki chalg‘ituvchi ko‘rinadi",
  reason_closed: "O‘rin allaqachon band yoki vakansiya yopilgan",
  reason_duplicate: "Bir xil vakansiya bir necha marta chiqqan",
  reason_offensive: "Haqoratli yoki kamsituvchi",
  reason_other: "Boshqa sabab",
  details: "Nima bo‘ldi? (ixtiyoriy)",
  detailsHint: "Masalan, nima uchun pul to‘lashni so‘rashdi. 500 belgigacha.",
  send: "Shikoyat yuborish",
  cancel: "Bekor qilish",
  doneTitle: "Rahmat. Biz tekshiramiz.",
  doneBody:
    "Vakansiyani ko‘rib chiqamiz va shikoyat to‘g‘ri bo‘lsa, uni olib tashlaymiz. Agar bir necha kishi pul so‘rashayotganini aytsa, tekshiruvgacha uni tanlovlardan yashiraman. Bu shikoyatni o‘zgartirish uchun yangisini yuboring.",
  close: "Yopish",
};

export const vacancyReportsCyrl: Messages = {
  action: "Вакансия устидан шикоят қилиш",
  title: "Бу вакансияда нима нотўғри?",
  lead: "Ҳар бир шикоятни жамоамиздан бир киши ўқийди. Иш берувчи ким шикоят қилганини ҳеч қачон билмайди.",
  reason_asks_for_money: "Пул, гаров ёки карта маълумотларини сўрашяпти",
  reason_fake_or_misleading: "Сохта ёки чалғитувчи кўринади",
  reason_closed: "Ўрин аллақачон банд ёки вакансия ёпилган",
  reason_duplicate: "Бир хил вакансия бир неча марта чиққан",
  reason_offensive: "Ҳақоратли ёки камситувчи",
  reason_other: "Бошқа сабаб",
  details: "Нима бўлди? (ихтиёрий)",
  detailsHint: "Масалан, нима учун пул тўлашни сўрашди. 500 белгигача.",
  send: "Шикоят юбориш",
  cancel: "Бекор қилиш",
  doneTitle: "Раҳмат. Биз текширамиз.",
  doneBody:
    "Вакансияни кўриб чиқамиз ва шикоят тўғри бўлса, уни олиб ташлаймиз. Агар бир неча киши пул сўрашаётганини айтса, текширувгача уни танловлардан яшираман. Бу шикоятни ўзгартириш учун янгисини юборинг.",
  close: "Ёпиш",
};
