/**
 * Screening questions (HIRING_PLAN.md → H9): the standard questions, the editor's "Questions (optional)" section, the
 * questions on the job page and the public page, answering them in Review and send, the answers in the employer's
 * inbox and the applicant checklist. Merges into `screening`; the errors into `errors`, the notification into
 * `notifications.kind`. Uzbek Cyrillic is written by hand. Keys named `one`, `few`, `many` and `other` are plural forms.
 */
import type { CatalogOf } from "../types";

export const screeningEn = {
  // The wording of each standard question, by its key (the API sends the key, so every language reads its own).
  standard: {
    salary_expectation: "What salary do you expect?",
    start_date: "When can you start?",
    notice_period: "What is your notice period?",
    relocation: "Are you open to relocation?",
    business_travel: "Are you open to business travel?",
    work_format: "Which work format suits you: office, remote or hybrid?",
    portfolio: "Link to your portfolio or work samples",
  },
  type: { yes_no: "Yes or no", text: "Written answer" },
  yes: "Yes",
  no: "No",
  // The job page and the public vacancy page.
  list: {
    title: "The employer asks",
    lead: "You answer these once, before you apply. I fill in what you’ve answered before.",
    publicLead: "Everyone who applies answers these.",
  },
  // Review and send.
  apply: {
    title: "The employer’s questions",
    lead: {
      one: "{company} asks {count} question. Your answer goes with your application.",
      other: "{company} asks {count} questions. Your answers go with your application.",
    },
    leadPlain: {
      one: "The employer asks {count} question. Your answer goes with your application.",
      other: "The employer asks {count} questions. Your answers go with your application.",
    },
    fromSaved: "From your saved answers",
    save: "Save for next time",
    saveAnswer: "Save answer",
    saved: "Answer saved.",
    missing: { one: "Answer {count} question to send.", other: "Answer {count} questions to send." },
    allAnswered: "Every question is answered.",
    change: "Change",
  },
  // The vacancy editor.
  editor: {
    title: "Questions (optional)",
    lead: "Up to 3 short questions every applicant answers before applying. A candidate answers once; their saved answers fill in next time.",
    common: "Common questions",
    own: "Your own questions",
    addYesNo: "Add a yes or no question",
    addText: "Add a question with a written answer",
    questionLabel: "Question {n}",
    typeLabel: "Answer type for question {n}",
    mustBeYes: "Only a yes fits",
    mustBeYesHelp: "Adds it to the checklist I read applicants against. Someone who answers no is marked “answered no”.",
    remove: "Remove question {n}",
    count: "{count} of 3",
    full: "That’s 3. Remove one to add another.",
    preview: "What candidates see",
    previewEmpty: "No questions: candidates apply with their CV and message.",
    tooShort: "Write the question: at least 3 characters.",
    duplicate: "This question is already asked.",
    added: "Question added.",
    removed: "Question removed.",
  },
  // The applicant list and the applicant's page.
  inbox: {
    filter: "Answers",
    any: "Any answers",
    anyNo: "Answered no where only a yes fits",
    answered: "{question}: {answer}",
    selectNo: "Select everyone who answered no",
    selectedNo: {
      one: "Selected {count} applicant who answered no.",
      other: "Selected {count} applicants who answered no.",
    },
    noneNo: "No one on this page answered no.",
    title: "Answers to your questions",
  },
  // A question line in the applicant checklist (H3).
  review: {
    answeredYes: "Answered yes.",
    answeredNo: "Answered no.",
    notAsked: "Applied before you asked this. Ask in the interview.",
  },
} as const;

export const screeningErrorsEn = {
  answers_missing: "Answer the employer’s questions first.",
  invalid_answer: "Answer yes or no.",
  too_many_answers: "You have 100 saved answers. Delete one in your profile to save a new one.",
} as const;

export const answersNeededEn = {
  one: "Answer {count} question to apply to {title}.",
  other: "Answer {count} questions to apply to {title}.",
} as const;

export const screeningRu: CatalogOf<typeof screeningEn> = {
  standard: {
    salary_expectation: "Какую зарплату вы ожидаете?",
    start_date: "Когда вы можете приступить к работе?",
    notice_period: "Какой у вас срок отработки на текущем месте?",
    relocation: "Готовы ли вы к переезду?",
    business_travel: "Готовы ли вы к командировкам?",
    work_format: "Какой формат работы вам подходит: офис, удалённо или гибрид?",
    portfolio: "Ссылка на портфолио или примеры работ",
  },
  type: { yes_no: "Да или нет", text: "Ответ текстом" },
  yes: "Да",
  no: "Нет",
  list: {
    title: "Работодатель спрашивает",
    lead: "Вы отвечаете один раз, перед откликом. То, на что вы уже отвечали, я заполню сам.",
    publicLead: "На эти вопросы отвечает каждый, кто откликается.",
  },
  apply: {
    title: "Вопросы работодателя",
    lead: {
      one: "{company} задаёт {count} вопрос. Ответ уйдёт вместе с откликом.",
      few: "{company} задаёт {count} вопроса. Ответы уйдут вместе с откликом.",
      many: "{company} задаёт {count} вопросов. Ответы уйдут вместе с откликом.",
      other: "{company} задаёт {count} вопроса. Ответы уйдут вместе с откликом.",
    },
    leadPlain: {
      one: "Работодатель задаёт {count} вопрос. Ответ уйдёт вместе с откликом.",
      few: "Работодатель задаёт {count} вопроса. Ответы уйдут вместе с откликом.",
      many: "Работодатель задаёт {count} вопросов. Ответы уйдут вместе с откликом.",
      other: "Работодатель задаёт {count} вопроса. Ответы уйдут вместе с откликом.",
    },
    fromSaved: "Из ваших сохранённых ответов",
    save: "Сохранить на будущее",
    saveAnswer: "Сохранить ответ",
    saved: "Ответ сохранён.",
    missing: {
      one: "Ответьте на {count} вопрос, чтобы отправить.",
      few: "Ответьте на {count} вопроса, чтобы отправить.",
      many: "Ответьте на {count} вопросов, чтобы отправить.",
      other: "Ответьте на {count} вопроса, чтобы отправить.",
    },
    allAnswered: "На все вопросы есть ответ.",
    change: "Изменить",
  },
  editor: {
    title: "Вопросы (необязательно)",
    lead: "До 3 коротких вопросов, на которые каждый кандидат отвечает перед откликом. Кандидат отвечает один раз, дальше его сохранённые ответы подставятся сами.",
    common: "Частые вопросы",
    own: "Свои вопросы",
    addYesNo: "Добавить вопрос «да или нет»",
    addText: "Добавить вопрос с ответом текстом",
    questionLabel: "Вопрос {n}",
    typeLabel: "Тип ответа на вопрос {n}",
    mustBeYes: "Подходит только «да»",
    mustBeYesHelp: "Вопрос попадёт в список, по которому я читаю отклики. Ответивших «нет» я отмечу: «ответил(а) нет».",
    remove: "Удалить вопрос {n}",
    count: "{count} из 3",
    full: "Уже 3 вопроса. Удалите один, чтобы добавить другой.",
    preview: "Что увидят кандидаты",
    previewEmpty: "Вопросов нет: кандидаты откликаются с резюме и сообщением.",
    tooShort: "Напишите вопрос: не меньше 3 символов.",
    duplicate: "Такой вопрос уже есть.",
    added: "Вопрос добавлен.",
    removed: "Вопрос удалён.",
  },
  inbox: {
    filter: "Ответы",
    any: "Любые ответы",
    anyNo: "Ответили «нет», где подходит только «да»",
    answered: "{question}: {answer}",
    selectNo: "Выбрать всех, кто ответил «нет»",
    selectedNo: {
      one: "Выбран {count} кандидат, ответивший «нет».",
      few: "Выбрано {count} кандидата, ответивших «нет».",
      many: "Выбрано {count} кандидатов, ответивших «нет».",
      other: "Выбрано {count} кандидата, ответивших «нет».",
    },
    noneNo: "На этой странице никто не ответил «нет».",
    title: "Ответы на ваши вопросы",
  },
  review: {
    answeredYes: "Ответил(а) «да».",
    answeredNo: "Ответил(а) «нет».",
    notAsked: "Откликнулся(-лась) до того, как вы задали этот вопрос. Спросите на собеседовании.",
  },
};

export const screeningErrorsRu: CatalogOf<typeof screeningErrorsEn> = {
  answers_missing: "Сначала ответьте на вопросы работодателя.",
  invalid_answer: "Ответьте «да» или «нет».",
  too_many_answers: "У вас 100 сохранённых ответов. Удалите один в профиле, чтобы сохранить новый.",
};

export const answersNeededRu = {
  one: "Ответьте на {count} вопрос, чтобы откликнуться на {title}.",
  few: "Ответьте на {count} вопроса, чтобы откликнуться на {title}.",
  many: "Ответьте на {count} вопросов, чтобы откликнуться на {title}.",
  other: "Ответьте на {count} вопроса, чтобы откликнуться на {title}.",
};

export const screeningUz: CatalogOf<typeof screeningEn> = {
  standard: {
    salary_expectation: "Qancha maosh kutyapsiz?",
    start_date: "Qachondan ishga chiqa olasiz?",
    notice_period: "Hozirgi ishingizdan ketish uchun qancha vaqt kerak?",
    relocation: "Boshqa shaharga ko‘chishga tayyormisiz?",
    business_travel: "Xizmat safarlariga chiqa olasizmi?",
    work_format: "Qaysi ish formati sizga mos: ofis, masofaviy yoki gibrid?",
    portfolio: "Portfolio yoki ishlaringizga havola",
  },
  type: { yes_no: "Ha yoki yo‘q", text: "Yozma javob" },
  yes: "Ha",
  no: "Yo‘q",
  list: {
    title: "Ish beruvchi so‘raydi",
    lead: "Ariza berishdan oldin bir marta javob berasiz. Avval bergan javoblaringizni o‘zim to‘ldiraman.",
    publicLead: "Ariza beruvchilarning hammasi shu savollarga javob beradi.",
  },
  apply: {
    title: "Ish beruvchining savollari",
    lead: {
      one: "{company} {count} ta savol beradi. Javobingiz arizangiz bilan birga ketadi.",
      other: "{company} {count} ta savol beradi. Javoblaringiz arizangiz bilan birga ketadi.",
    },
    leadPlain: {
      one: "Ish beruvchi {count} ta savol beradi. Javobingiz arizangiz bilan birga ketadi.",
      other: "Ish beruvchi {count} ta savol beradi. Javoblaringiz arizangiz bilan birga ketadi.",
    },
    fromSaved: "Saqlangan javoblaringizdan",
    save: "Keyingi safar uchun saqlash",
    saveAnswer: "Javobni saqlash",
    saved: "Javob saqlandi.",
    missing: { one: "Yuborish uchun {count} ta savolga javob bering.", other: "Yuborish uchun {count} ta savolga javob bering." },
    allAnswered: "Hamma savollarga javob berildi.",
    change: "O‘zgartirish",
  },
  editor: {
    title: "Savollar (ixtiyoriy)",
    lead: "Har bir nomzod ariza berishdan oldin javob beradigan 3 tagacha qisqa savol. Nomzod bir marta javob beradi, keyingi safar saqlangan javoblari o‘zi to‘ldiriladi.",
    common: "Ko‘p so‘raladigan savollar",
    own: "O‘z savollaringiz",
    addYesNo: "«Ha yoki yo‘q» savolini qo‘shish",
    addText: "Yozma javobli savol qo‘shish",
    questionLabel: "{n}-savol",
    typeLabel: "{n}-savolga javob turi",
    mustBeYes: "Faqat «ha» mos keladi",
    mustBeYesHelp:
      "Savol nomzodlarni tekshiradigan ro‘yxatga qo‘shiladi. «Yo‘q» deb javob berganlarni «yo‘q deb javob berdi» deb belgilayman.",
    remove: "{n}-savolni olib tashlash",
    count: "3 tadan {count} ta",
    full: "3 ta savol bor. Boshqasini qo‘shish uchun bittasini olib tashlang.",
    preview: "Nomzodlar nimani ko‘radi",
    previewEmpty: "Savol yo‘q: nomzodlar rezyume va xabar bilan ariza beradi.",
    tooShort: "Savolni yozing: kamida 3 ta belgi.",
    duplicate: "Bu savol allaqachon bor.",
    added: "Savol qo‘shildi.",
    removed: "Savol olib tashlandi.",
  },
  inbox: {
    filter: "Javoblar",
    any: "Har qanday javob",
    anyNo: "Faqat «ha» mos keladigan savolga «yo‘q» deganlar",
    answered: "{question}: {answer}",
    selectNo: "«Yo‘q» deganlarning hammasini tanlash",
    selectedNo: { one: "«Yo‘q» degan {count} ta nomzod tanlandi.", other: "«Yo‘q» degan {count} ta nomzod tanlandi." },
    noneNo: "Bu sahifada hech kim «yo‘q» demadi.",
    title: "Savollaringizga javoblar",
  },
  review: {
    answeredYes: "«Ha» deb javob berdi.",
    answeredNo: "«Yo‘q» deb javob berdi.",
    notAsked: "Bu savolni qo‘shishingizdan oldin ariza bergan. Suhbatda so‘rang.",
  },
};

export const screeningErrorsUz: CatalogOf<typeof screeningErrorsEn> = {
  answers_missing: "Avval ish beruvchining savollariga javob bering.",
  invalid_answer: "«Ha» yoki «yo‘q» deb javob bering.",
  too_many_answers: "Sizda 100 ta saqlangan javob bor. Yangisini saqlash uchun profilingizda bittasini o‘chiring.",
};

export const answersNeededUz = {
  one: "{title} vakansiyasiga ariza berish uchun {count} ta savolga javob bering.",
  other: "{title} vakansiyasiga ariza berish uchun {count} ta savolga javob bering.",
};

export const screeningCyrl: CatalogOf<typeof screeningEn> = {
  standard: {
    salary_expectation: "Қанча маош кутяпсиз?",
    start_date: "Қачондан ишга чиқа оласиз?",
    notice_period: "Ҳозирги ишингиздан кетиш учун қанча вақт керак?",
    relocation: "Бошқа шаҳарга кўчишга тайёрмисиз?",
    business_travel: "Хизмат сафарларига чиқа оласизми?",
    work_format: "Қайси иш формати сизга мос: офис, масофавий ёки гибрид?",
    portfolio: "Портфолио ёки ишларингизга ҳавола",
  },
  type: { yes_no: "Ҳа ёки йўқ", text: "Ёзма жавоб" },
  yes: "Ҳа",
  no: "Йўқ",
  list: {
    title: "Иш берувчи сўрайди",
    lead: "Ариза беришдан олдин бир марта жавоб берасиз. Аввал берган жавобларингизни ўзим тўлдираман.",
    publicLead: "Ариза берувчиларнинг ҳаммаси шу саволларга жавоб беради.",
  },
  apply: {
    title: "Иш берувчининг саволлари",
    lead: {
      one: "{company} {count} та савол беради. Жавобингиз аризангиз билан бирга кетади.",
      other: "{company} {count} та савол беради. Жавобларингиз аризангиз билан бирга кетади.",
    },
    leadPlain: {
      one: "Иш берувчи {count} та савол беради. Жавобингиз аризангиз билан бирга кетади.",
      other: "Иш берувчи {count} та савол беради. Жавобларингиз аризангиз билан бирга кетади.",
    },
    fromSaved: "Сақланган жавобларингиздан",
    save: "Кейинги сафар учун сақлаш",
    saveAnswer: "Жавобни сақлаш",
    saved: "Жавоб сақланди.",
    missing: { one: "Юбориш учун {count} та саволга жавоб беринг.", other: "Юбориш учун {count} та саволга жавоб беринг." },
    allAnswered: "Ҳамма саволларга жавоб берилди.",
    change: "Ўзгартириш",
  },
  editor: {
    title: "Саволлар (ихтиёрий)",
    lead: "Ҳар бир номзод ариза беришдан олдин жавоб берадиган 3 тагача қисқа савол. Номзод бир марта жавоб беради, кейинги сафар сақланган жавоблари ўзи тўлдирилади.",
    common: "Кўп сўраладиган саволлар",
    own: "Ўз саволларингиз",
    addYesNo: "«Ҳа ёки йўқ» саволини қўшиш",
    addText: "Ёзма жавобли савол қўшиш",
    questionLabel: "{n}-савол",
    typeLabel: "{n}-саволга жавоб тури",
    mustBeYes: "Фақат «ҳа» мос келади",
    mustBeYesHelp: "Савол номзодларни текширадиган рўйхатга қўшилади. «Йўқ» деб жавоб берганларни «йўқ деб жавоб берди» деб белгилайман.",
    remove: "{n}-саволни олиб ташлаш",
    count: "3 тадан {count} та",
    full: "3 та савол бор. Бошқасини қўшиш учун биттасини олиб ташланг.",
    preview: "Номзодлар нимани кўради",
    previewEmpty: "Савол йўқ: номзодлар резюме ва хабар билан ариза беради.",
    tooShort: "Саволни ёзинг: камида 3 та белги.",
    duplicate: "Бу савол аллақачон бор.",
    added: "Савол қўшилди.",
    removed: "Савол олиб ташланди.",
  },
  inbox: {
    filter: "Жавоблар",
    any: "Ҳар қандай жавоб",
    anyNo: "Фақат «ҳа» мос келадиган саволга «йўқ» деганлар",
    answered: "{question}: {answer}",
    selectNo: "«Йўқ» деганларнинг ҳаммасини танлаш",
    selectedNo: { one: "«Йўқ» деган {count} та номзод танланди.", other: "«Йўқ» деган {count} та номзод танланди." },
    noneNo: "Бу саҳифада ҳеч ким «йўқ» демади.",
    title: "Саволларингизга жавоблар",
  },
  review: {
    answeredYes: "«Ҳа» деб жавоб берди.",
    answeredNo: "«Йўқ» деб жавоб берди.",
    notAsked: "Бу саволни қўшишингиздан олдин ариза берган. Суҳбатда сўранг.",
  },
};

export const screeningErrorsCyrl: CatalogOf<typeof screeningErrorsEn> = {
  answers_missing: "Аввал иш берувчининг саволларига жавоб беринг.",
  invalid_answer: "«Ҳа» ёки «йўқ» деб жавоб беринг.",
  too_many_answers: "Сизда 100 та сақланган жавоб бор. Янгисини сақлаш учун профилингизда биттасини ўчиринг.",
};

export const answersNeededCyrl = {
  one: "{title} вакансиясига ариза бериш учун {count} та саволга жавоб беринг.",
  other: "{title} вакансиясига ариза бериш учун {count} та саволга жавоб беринг.",
};
