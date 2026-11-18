/**
 * Interview invitations (EMPLOYER_ADMIN_PLAN.md → M6). `invites*` merges into `employer.invites` (the hiring side),
 * `candidateInvite*` into `applications.invite` (the candidate's card on Today and the application). Uzbek Cyrillic is
 * written by hand.
 */
import type { CatalogOf } from "../types";

export const invitesEn = {
  title: "Interview",
  listTag: "Invited to an interview",
  none: "No interview planned with them yet.",
  invite: "Invite to interview",
  formTitle: "Invite to an interview",
  note: "A note for them (optional)",
  noteHint: "For example, who to ask for, or what to bring.",
  send: "Send the invitation",
  close: "Not now",
  told: "They are told in the app and in Telegram, and can accept in one tap.",
  status: {
    proposed: "Waiting for their answer",
    accepted: "Accepted. It is in their calendar.",
    declined: "Can’t come: {reason}",
    cancelled: "Cancelled",
    expired: "No answer before the time",
  },
  declineReason: { time: "the time does not suit them", not_interested: "no longer interested" },
  when: "{day}, {time} · {format}",
  cancelInvite: "Withdraw the invitation",
  cancelInterview: "Cancel the interview",
  another: "Suggest another time",
  confirmTitle: "Cancel this interview?",
  confirmBody: "They will be told the interview is cancelled. You can invite them again.",
  confirmAction: "Cancel the interview",
  earlier: "Earlier invitations",
  sent: "Invitation sent",
  cancelled: "Invitation cancelled",
  errors: {
    soon: "Choose a time at least one hour from now.",
    far: "Choose a time within the next 60 days.",
    url: "Use a link that starts with https://",
  },
  inbox: {
    accepted: "An applicant for “{title}” accepted the interview on {day} at {time}.",
    declined: "An applicant for “{title}” can’t come on {day} at {time}: {reason}.",
  },
  next: "{day}, {time}",
  nextWith: "with {name}",
  nextSomeone: "with an applicant",
} as const;

export const candidateInviteEn = {
  title: "{company} invites you to an interview",
  when: "{day} · {time} · {format}",
  note: "Their note",
  accept: "Accept",
  cant: "I can’t",
  whyCant: "What should I tell them?",
  reasons: { time: "The time doesn’t suit me", not_interested: "I’m no longer interested" },
  back: "Back",
  accepted: "Interview accepted. It is in your Interviews with a calendar file, a brief and reminders.",
  openInterview: "Open the interview",
  declined: "You said you can’t come. {company} was told.",
  cancelled: "{company} cancelled this invitation.",
  expired: "The time of this invitation has passed.",
  announceAccepted: "Interview accepted",
  announceDeclined: "Answer sent",
  inbox: {
    invite: "{title}: you are invited to an interview on {day} at {time}.",
    cancelled: "{title}: the employer cancelled the interview on {day} at {time}.",
  },
} as const;

export const inviteErrorsEn = {
  invite_exists: "They already have an invitation waiting for an answer. Suggest another time instead.",
  invite_time_out_of_range: "Choose a time from one hour to 60 days ahead.",
  invite_not_open: "This invitation is no longer open.",
  invite_expired: "The time of this invitation has passed.",
} as const;

type InviteErrors = CatalogOf<typeof inviteErrorsEn>;
type Invites = CatalogOf<typeof invitesEn>;
type CandidateInvite = CatalogOf<typeof candidateInviteEn>;

export const invitesRu: Invites = {
  title: "Собеседование",
  listTag: "Приглашён на собеседование",
  none: "Собеседование с кандидатом ещё не назначено.",
  invite: "Пригласить на собеседование",
  formTitle: "Приглашение на собеседование",
  note: "Записка для кандидата (необязательно)",
  noteHint: "Например, кого спросить на месте или что взять с собой.",
  send: "Отправить приглашение",
  close: "Не сейчас",
  told: "Кандидат узнает об этом в приложении и в Telegram и сможет принять приглашение одним нажатием.",
  status: {
    proposed: "Ждём ответа",
    accepted: "Принято. Собеседование в календаре кандидата.",
    declined: "Не сможет прийти: {reason}",
    cancelled: "Отменено",
    expired: "Ответа не было до назначенного времени",
  },
  declineReason: { time: "не подходит время", not_interested: "вакансия больше не интересна" },
  when: "{day}, {time} · {format}",
  cancelInvite: "Отозвать приглашение",
  cancelInterview: "Отменить собеседование",
  another: "Предложить другое время",
  confirmTitle: "Отменить собеседование?",
  confirmBody: "Кандидат узнает, что собеседование отменено. Пригласить его можно снова.",
  confirmAction: "Отменить собеседование",
  earlier: "Прежние приглашения",
  sent: "Приглашение отправлено",
  cancelled: "Приглашение отменено",
  errors: {
    soon: "Выберите время не раньше чем через час.",
    far: "Выберите время в ближайшие 60 дней.",
    url: "Укажите ссылку, которая начинается с https://",
  },
  inbox: {
    accepted: "Кандидат по вакансии «{title}» принял приглашение на {day}, {time}.",
    declined: "Кандидат по вакансии «{title}» не сможет прийти {day} в {time}: {reason}.",
  },
  next: "{day}, {time}",
  nextWith: "с кандидатом {name}",
  nextSomeone: "с кандидатом",
};

export const candidateInviteRu: CandidateInvite = {
  title: "{company} приглашает вас на собеседование",
  when: "{day} · {time} · {format}",
  note: "Записка от работодателя",
  accept: "Принять",
  cant: "Не смогу",
  whyCant: "Что им передать?",
  reasons: { time: "Мне не подходит время", not_interested: "Вакансия мне больше не интересна" },
  back: "Назад",
  accepted: "Приглашение принято. Собеседование — в разделе «Собеседования»: с файлом для календаря, справкой и напоминаниями.",
  openInterview: "Открыть собеседование",
  declined: "Вы ответили, что не сможете прийти. {company} об этом знает.",
  cancelled: "{company} отменил это приглашение.",
  expired: "Время этого приглашения прошло.",
  announceAccepted: "Приглашение принято",
  announceDeclined: "Ответ отправлен",
  inbox: {
    invite: "{title}: вас приглашают на собеседование {day} в {time}.",
    cancelled: "{title}: работодатель отменил собеседование {day} в {time}.",
  },
};

export const invitesUz: Invites = {
  title: "Suhbat",
  listTag: "Suhbatga taklif qilingan",
  none: "U bilan hali suhbat belgilanmagan.",
  invite: "Suhbatga taklif qilish",
  formTitle: "Suhbatga taklif",
  note: "Nomzod uchun izoh (ixtiyoriy)",
  noteHint: "Masalan, kimni so‘rash kerakligi yoki nima olib kelish kerakligi.",
  send: "Taklifni yuborish",
  close: "Hozir emas",
  told: "Nomzodga ilovada va Telegramda xabar boradi, u taklifni bir bosishda qabul qila oladi.",
  status: {
    proposed: "Javobini kutyapmiz",
    accepted: "Qabul qildi. Suhbat uning taqvimida.",
    declined: "Kela olmaydi: {reason}",
    cancelled: "Bekor qilingan",
    expired: "Belgilangan vaqtgacha javob bo‘lmadi",
  },
  declineReason: { time: "vaqt to‘g‘ri kelmaydi", not_interested: "endi qiziqmaydi" },
  when: "{day}, {time} · {format}",
  cancelInvite: "Taklifni qaytarib olish",
  cancelInterview: "Suhbatni bekor qilish",
  another: "Boshqa vaqt taklif qilish",
  confirmTitle: "Suhbat bekor qilinsinmi?",
  confirmBody: "Nomzodga suhbat bekor qilingani haqida xabar boradi. Uni yana taklif qilishingiz mumkin.",
  confirmAction: "Suhbatni bekor qilish",
  earlier: "Oldingi takliflar",
  sent: "Taklif yuborildi",
  cancelled: "Taklif bekor qilindi",
  errors: {
    soon: "Kamida bir soatdan keyingi vaqtni tanlang.",
    far: "Yaqin 60 kun ichidagi vaqtni tanlang.",
    url: "https:// bilan boshlanadigan havolani kiriting",
  },
  inbox: {
    accepted: "«{title}» bo‘yicha nomzod {day}, soat {time} dagi suhbatga rozi bo‘ldi.",
    declined: "«{title}» bo‘yicha nomzod {day}, soat {time} da kela olmaydi: {reason}.",
  },
  next: "{day}, {time}",
  nextWith: "{name} bilan",
  nextSomeone: "nomzod bilan",
};

export const candidateInviteUz: CandidateInvite = {
  title: "{company} sizni suhbatga taklif qilmoqda",
  when: "{day} · {time} · {format}",
  note: "Ish beruvchining izohi",
  accept: "Qabul qilish",
  cant: "Bora olmayman",
  whyCant: "Ularga nima deyay?",
  reasons: { time: "Vaqt menga to‘g‘ri kelmaydi", not_interested: "Bu vakansiya endi menga qiziq emas" },
  back: "Orqaga",
  accepted: "Taklif qabul qilindi. Suhbat «Suhbatlar» bo‘limida: taqvim fayli, ma’lumotnoma va eslatmalar bilan.",
  openInterview: "Suhbatni ochish",
  declined: "Bora olmasligingizni aytdingiz. {company} bundan xabardor.",
  cancelled: "{company} bu taklifni bekor qildi.",
  expired: "Bu taklifning vaqti o‘tib ketdi.",
  announceAccepted: "Taklif qabul qilindi",
  announceDeclined: "Javob yuborildi",
  inbox: {
    invite: "{title}: sizni {day}, soat {time} da suhbatga taklif qilishdi.",
    cancelled: "{title}: ish beruvchi {day}, soat {time} dagi suhbatni bekor qildi.",
  },
};

export const invitesCyrl: Invites = {
  title: "Суҳбат",
  listTag: "Суҳбатга таклиф қилинган",
  none: "У билан ҳали суҳбат белгиланмаган.",
  invite: "Суҳбатга таклиф қилиш",
  formTitle: "Суҳбатга таклиф",
  note: "Номзод учун изоҳ (ихтиёрий)",
  noteHint: "Масалан, кимни сўраш кераклиги ёки нима олиб келиш кераклиги.",
  send: "Таклифни юбориш",
  close: "Ҳозир эмас",
  told: "Номзодга иловада ва Телеграмда хабар боради, у таклифни бир босишда қабул қила олади.",
  status: {
    proposed: "Жавобини кутяпмиз",
    accepted: "Қабул қилди. Суҳбат унинг тақвимида.",
    declined: "Кела олмайди: {reason}",
    cancelled: "Бекор қилинган",
    expired: "Белгиланган вақтгача жавоб бўлмади",
  },
  declineReason: { time: "вақт тўғри келмайди", not_interested: "энди қизиқмайди" },
  when: "{day}, {time} · {format}",
  cancelInvite: "Таклифни қайтариб олиш",
  cancelInterview: "Суҳбатни бекор қилиш",
  another: "Бошқа вақт таклиф қилиш",
  confirmTitle: "Суҳбат бекор қилинсинми?",
  confirmBody: "Номзодга суҳбат бекор қилингани ҳақида хабар боради. Уни яна таклиф қилишингиз мумкин.",
  confirmAction: "Суҳбатни бекор қилиш",
  earlier: "Олдинги таклифлар",
  sent: "Таклиф юборилди",
  cancelled: "Таклиф бекор қилинди",
  errors: {
    soon: "Камида бир соатдан кейинги вақтни танланг.",
    far: "Яқин 60 кун ичидаги вақтни танланг.",
    url: "https:// билан бошланадиган ҳаволани киритинг",
  },
  inbox: {
    accepted: "«{title}» бўйича номзод {day}, соат {time} даги суҳбатга рози бўлди.",
    declined: "«{title}» бўйича номзод {day}, соат {time} да кела олмайди: {reason}.",
  },
  next: "{day}, {time}",
  nextWith: "{name} билан",
  nextSomeone: "номзод билан",
};

export const candidateInviteCyrl: CandidateInvite = {
  title: "{company} сизни суҳбатга таклиф қилмоқда",
  when: "{day} · {time} · {format}",
  note: "Иш берувчининг изоҳи",
  accept: "Қабул қилиш",
  cant: "Бора олмайман",
  whyCant: "Уларга нима дейай?",
  reasons: { time: "Вақт менга тўғри келмайди", not_interested: "Бу вакансия энди менга қизиқ эмас" },
  back: "Орқага",
  accepted: "Таклиф қабул қилинди. Суҳбат «Суҳбатлар» бўлимида: тақвим файли, маълумотнома ва эслатмалар билан.",
  openInterview: "Суҳбатни очиш",
  declined: "Бора олмаслигингизни айтдингиз. {company} бундан хабардор.",
  cancelled: "{company} бу таклифни бекор қилди.",
  expired: "Бу таклифнинг вақти ўтиб кетди.",
  announceAccepted: "Таклиф қабул қилинди",
  announceDeclined: "Жавоб юборилди",
  inbox: {
    invite: "{title}: сизни {day}, соат {time} да суҳбатга таклиф қилишди.",
    cancelled: "{title}: иш берувчи {day}, соат {time} даги суҳбатни бекор қилди.",
  },
};

export const inviteErrorsRu: InviteErrors = {
  invite_exists: "У кандидата уже есть приглашение без ответа. Лучше предложите другое время.",
  invite_time_out_of_range: "Выберите время от часа до 60 дней вперёд.",
  invite_not_open: "Это приглашение больше не действует.",
  invite_expired: "Время этого приглашения прошло.",
};

export const inviteErrorsUz: InviteErrors = {
  invite_exists: "Nomzodda javob kutilayotgan taklif bor. Boshqa vaqt taklif qiling.",
  invite_time_out_of_range: "Bir soatdan 60 kungacha bo‘lgan vaqtni tanlang.",
  invite_not_open: "Bu taklif endi amalda emas.",
  invite_expired: "Bu taklifning vaqti o‘tib ketdi.",
};

export const inviteErrorsCyrl: InviteErrors = {
  invite_exists: "Номзодда жавоб кутилаётган таклиф бор. Бошқа вақт таклиф қилинг.",
  invite_time_out_of_range: "Бир соатдан 60 кунгача бўлган вақтни танланг.",
  invite_not_open: "Бу таклиф энди амалда эмас.",
  invite_expired: "Бу таклифнинг вақти ўтиб кетди.",
};
