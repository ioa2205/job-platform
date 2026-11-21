/**
 * The employer door (LAUNCH_PLAN.md L4): employer sign-up and log-in pages, the "Job seekers / Employers" switch,
 * the "Hiring?" band on the main landing, the full `/employers` page and the guided setup steps. Merged into the
 * `employer` namespace as `employer.doors`. Uzbek Cyrillic is written by hand.
 */
import type { CatalogOf } from "../types";

export const doorsEn = {
  switchLabel: "Who is this for",
  seekers: "Job seekers",
  employers: "Employers",
  auth: {
    signupTitle: "Create your employer account",
    signupLead: "Then add your company and post your first vacancy. It takes about five minutes.",
    signupHint: "Hiring has its own workspace. The same account can also look for a job.",
    haveAccount: "Already hiring with us? <link>Log in</link>",
    seekerSignup: "Looking for a job? <link>Sign up as a job seeker</link>",
    loginTitle: "Log in to hire",
    loginLead: "Log in the same way you signed up. Your vacancies and applicants are in your workspace.",
    newHere: "New to hiring here? <link>Create an employer account</link>",
    seekerLogin: "Looking for a job? <link>Log in as a job seeker</link>",
    panelSignupCaption: "For employers · free during the pilot",
    panelSignupLine: "Applicants arrive with a clean CV, in one inbox.",
    panelLoginCaption: "Your hiring workspace",
    panelLoginLine: "Pick up where you left off.",
  },
  band: {
    title: "Hiring for your team?",
    body: "Post a vacancy and see each CV checked against your requirements with exact quotes from the text — on the web or in Telegram.",
    link: "For employers",
  },
  page: {
    howTitle: "How it works",
    how: {
      writeTitle: "Write the vacancy together",
      writeBody:
        "Start from a few words, a photo of a printed notice, or an existing post. See pay ranges for similar roles and check every line before publishing.",
      readTitle: "See who fits first",
      readBody:
        "Every CV is checked against your must-haves with exact quotes from the text — no scores, and nobody hidden. External CVs join the same list.",
      answerTitle: "Reply to everyone",
      answerBody:
        "Shortlist or decline in batches with a reason; closing a role notifies everyone still waiting. Your company card shows your response rate.",
      meetTitle: "Interview and send an offer",
      meetBody:
        "Offer up to three time slots, prepare questions for each must-have, collect team feedback, and send the offer directly in the app.",
    },
    sample: {
      years: "3+ years as an accountant",
      quote: "Accountant, retail chain, 2022 – now",
      oneC: "Works in 1C",
      excel: "Excel",
      tax: "Monthly tax reports",
      deadlines: "Meets month-end deadlines",
    },
    principlesTitle: "What the assistant never does",
    principles: {
      scoreTitle: "No scores",
      scoreBody: "No percentages or rankings — just a checklist quoted from the CV that you can correct.",
      blindTitle: "Reads CVs blind",
      blindBody: "It never sees the candidate’s name, contacts, age, or photo.",
      neverTitle: "Never acts alone",
      neverBody: "It never rejects, hides, or contacts any applicant.",
      approveTitle: "You check every word",
      approveBody: "Nothing it drafts goes out until you have read and approved it.",
    },
    telegramTitle: "Hire from Telegram",
    telegramLead: "Review applicants and act on new CVs directly in the bot.",
    telegram: {
      cards: "New applicants arrive as cards with Shortlist and Not a fit buttons.",
      brief: "A daily morning brief at your chosen hour: new CVs, waiting candidates, today’s interviews.",
      forward: "Forward a job post or voice note for a draft, or send a CV you received elsewhere to add it.",
    },
    telegramNote: "Full CVs and publishing stay on the web.",
    reachTitle: "Who you reach",
    reachLead:
      "Job seekers with a set profile — skills, target role, and city. Vacancies reach fitting candidates in Uzbek and Russian, with a reach estimate shown before you publish.",
    reachProfiles: "{count}+ job seekers with a ready profile",
    reachVacancies: "{count}+ vacancies read from job channels this week",
    reachEarly: "We are in a pilot: early candidates are filling out profiles now, so your vacancy stands out right away.",
    verifyTitle: "Why companies are verified",
    verifyBody:
      "Candidates run into fake listings too often — upfront fees, card details, paid training. Our team verifies that a company is registered and that you represent it.",
    verifyPoints: {
      badge: "Verified companies carry the “Verified employer” mark.",
      live: "Their vacancies go live at once. A person reads the others first, and any text with warning signs.",
      page: "They get a public page with their logo and can post to their own Telegram channel.",
      more: "They can keep more vacancies open at once.",
    },
    freeTitle: "Free during the pilot",
    freeBody: "Every feature on this page is free while the pilot runs.",
    questionsTitle: "Questions",
    questions: {
      whoQ: "Do I need to be a registered company?",
      whoA: "No. Companies, recruiting agencies, and sole proprietors can all post. Unverified listings are checked by a person before going live.",
      whereQ: "Where do my vacancies appear?",
      whereA: "In matching job seekers’ shortlists and on a shareable page with a preview card in Telegram.",
      screenQ: "Can I ask applicants questions?",
      screenA:
        "Yes, up to three short questions such as pay or start date. Candidates answer before applying, and you can filter by their answers.",
      cvQ: "Who sees the applicants’ CVs?",
      cvA: "Your owners and recruiters. Interviewers see only assigned applicants without contacts, and CVs are removed after the vacancy closes.",
      teamQ: "Can colleagues hire with me?",
      teamA: "Yes. Invite colleagues as owners, recruiters, or interviewers, assign applicants, and leave notes with @mentions.",
    },
    closingTitle: "Post your first vacancy in five minutes.",
  },
  setup: {
    step: "Step {n} of 3",
    company: "Your company",
    verify: "Verification",
    vacancy: "First vacancy",
    verifyTitle: "Ask for the verified mark",
    verifyLead: "Verified companies go live without waiting and can keep more vacancies open. You can do this later on the company page.",
    skip: "Skip for now",
    next: "Post your first vacancy",
  },
} as const;

export type Doors = CatalogOf<typeof doorsEn>;

export const doorsRu: Doors = {
  switchLabel: "Для кого",
  seekers: "Соискателям",
  employers: "Работодателям",
  auth: {
    signupTitle: "Аккаунт работодателя",
    signupLead: "Потом добавьте компанию и опубликуйте первую вакансию. Это займёт около пяти минут.",
    signupHint: "У найма своё рабочее пространство. Тем же аккаунтом можно и искать работу.",
    haveAccount: "Уже нанимаете у нас? <link>Войти</link>",
    seekerSignup: "Ищете работу? <link>Регистрация для соискателей</link>",
    loginTitle: "Вход для работодателей",
    loginLead: "Войдите тем же способом, что и при регистрации. Вакансии и отклики ждут в рабочем пространстве.",
    newHere: "Впервые нанимаете здесь? <link>Создать аккаунт работодателя</link>",
    seekerLogin: "Ищете работу? <link>Вход для соискателей</link>",
    panelSignupCaption: "Работодателям · бесплатно на время пилота",
    panelSignupLine: "Отклики с аккуратным резюме, в одном месте.",
    panelLoginCaption: "Ваше рабочее пространство",
    panelLoginLine: "Продолжайте с того же места.",
  },
  band: {
    title: "Ищете сотрудников?",
    body: "Опубликуйте вакансию и смотрите каждого кандидата с проверкой по вашим требованиям и цитатами из резюме — на сайте или в Telegram.",
    link: "Работодателям",
  },
  page: {
    howTitle: "Как это работает",
    how: {
      writeTitle: "Напишите вакансию вместе",
      writeBody:
        "Начните с пары фраз, фото объявления или готового текста. Сравните зарплату с похожими ролями и проверьте каждую строку до публикации.",
      readTitle: "Сначала те, кто подходит",
      readBody:
        "Каждое резюме проверяется по обязательным требованиям с точными цитатами — без баллов, и никто не скрыт. Резюме из других источников попадают в тот же список.",
      answerTitle: "Ответьте всем",
      answerBody:
        "Отбирайте или отказывайте сразу группе кандидатов с причиной; при закрытии вакансии все ожидающие получат ответ. Карточка компании показывает, как часто вы отвечаете.",
      meetTitle: "Собеседуйте и отправьте оффер",
      meetBody:
        "Предложите до трёх вариантов времени, подготовьте вопросы по требованиям, соберите отзывы команды и отправьте предложение в приложении.",
    },
    sample: {
      years: "Бухгалтером от 3 лет",
      quote: "Бухгалтер, торговая сеть, 2022 – сейчас",
      oneC: "Работа в 1С",
      excel: "Excel",
      tax: "Ежемесячная налоговая отчётность",
      deadlines: "Укладывается в сроки закрытия месяца",
    },
    principlesTitle: "Что помощник никогда не делает",
    principles: {
      scoreTitle: "Без баллов",
      scoreBody: "Никаких процентов и рейтингов — только список требований с цитатами из резюме, который можно поправить.",
      blindTitle: "Читает без личных данных",
      blindBody: "Он не видит имени, контактов, возраста и фото кандидата.",
      neverTitle: "Ничего не решает сам",
      neverBody: "Он никогда никого не отклоняет, не скрывает и никому не пишет сам.",
      approveTitle: "Вы проверяете каждое слово",
      approveBody: "Ни один черновик не уйдёт кандидату без вашего подтверждения.",
    },
    telegramTitle: "Нанимайте из Telegram",
    telegramLead: "Разбирайте отклики и принимайте решения прямо в боте.",
    telegram: {
      cards: "Новые кандидаты приходят карточками с кнопками «В избранное» и «Не подходит».",
      brief: "Утренняя сводка в выбранный час: кто откликнулся, кто ждёт ответа и собеседования на сегодня.",
      forward: "Перешлите пост или голосовое, чтобы получить черновик вакансии, либо отправьте готовое резюме, чтобы добавить кандидата.",
    },
    telegramNote: "Полные резюме и публикация — на сайте.",
    reachTitle: "Кого вы найдёте",
    reachLead:
      "Соискатели с заполненным профилем: навыки, желаемая работа и город. Вакансия доходит до подходящих кандидатов на узбекском и русском, а примерный охват виден ещё до публикации.",
    reachProfiles: "{count}+ соискателей с готовым профилем",
    reachVacancies: "{count}+ вакансий из каналов о работе за эту неделю",
    reachEarly: "Мы в пилоте: первые соискатели сейчас заполняют профили, и вашу вакансию увидят одной из первых.",
    verifyTitle: "Зачем проверять компании",
    verifyBody:
      "Соискатели часто сталкиваются с фальшивыми вакансиями: предоплата, данные карты, платное обучение. Наша команда проверяет, что компания зарегистрирована и вы её представляете.",
    verifyPoints: {
      badge: "Проверенные компании получают отметку «Проверенный работодатель».",
      live: "Их вакансии выходят сразу. Остальные, как и тексты с тревожными признаками, сначала смотрит модератор.",
      page: "У компании появляется публичная страница с логотипом и автопостинг в свой Telegram-канал.",
      more: "Можно держать открытыми больше вакансий одновременно.",
    },
    freeTitle: "Бесплатно на время пилота",
    freeBody: "Все возможности на этой странице бесплатны, пока идёт пилот.",
    questionsTitle: "Вопросы",
    questions: {
      whoQ: "Нужно ли быть зарегистрированной компанией?",
      whoA: "Нет. Публиковать могут компании, агентства и ИП. Вакансии непроверенных компаний сначала смотрит модератор.",
      whereQ: "Где появятся мои вакансии?",
      whereA: "В подборках подходящих соискателей и на отдельной странице со ссылкой, которая в Telegram раскрывается карточкой.",
      screenQ: "Можно ли задать кандидатам вопросы?",
      screenA: "Да, до трёх коротких, например о зарплате или дате выхода. Кандидаты отвечают до отклика, а по ответам можно фильтровать.",
      cvQ: "Кто видит резюме откликнувшихся?",
      cvA: "Владельцы и рекрутеры компании. Интервьюеры видят только назначенных им кандидатов и без контактов; после закрытия вакансии резюме удаляются.",
      teamQ: "Могут ли коллеги нанимать вместе со мной?",
      teamA:
        "Да. Пригласите коллег как владельцев, рекрутеров или интервьюеров, назначайте кандидатов и оставляйте заметки с @упоминаниями.",
    },
    closingTitle: "Опубликуйте первую вакансию за пять минут.",
  },
  setup: {
    step: "Шаг {n} из 3",
    company: "Ваша компания",
    verify: "Проверка",
    vacancy: "Первая вакансия",
    verifyTitle: "Запросите отметку о проверке",
    verifyLead:
      "Проверенные компании публикуют вакансии без ожидания и могут держать открытыми больше вакансий. Это можно сделать и позже на странице компании.",
    skip: "Пропустить",
    next: "Опубликовать первую вакансию",
  },
};

export const doorsUz: Doors = {
  switchLabel: "Kim uchun",
  seekers: "Ish izlovchilarga",
  employers: "Ish beruvchilarga",
  auth: {
    signupTitle: "Ish beruvchi hisobini yarating",
    signupLead: "Keyin kompaniyangizni qo‘shib, birinchi vakansiyani joylang. Taxminan besh daqiqa oladi.",
    signupHint: "Xodim qidirish uchun alohida ish maydoni bor. Shu hisob bilan ish ham izlash mumkin.",
    haveAccount: "Biz orqali xodim olyapsizmi? <link>Kirish</link>",
    seekerSignup: "Ish izlayapsizmi? <link>Ish izlovchi sifatida ro‘yxatdan o‘ting</link>",
    loginTitle: "Ish beruvchilar uchun kirish",
    loginLead: "Ro‘yxatdan o‘tgan usulingiz bilan kiring. Vakansiyalar va arizalar ish maydoningizda.",
    newHere: "Bu yerda birinchi marta xodim qidiryapsizmi? <link>Ish beruvchi hisobini yarating</link>",
    seekerLogin: "Ish izlayapsizmi? <link>Ish izlovchi sifatida kiring</link>",
    panelSignupCaption: "Ish beruvchilarga · pilot davrida bepul",
    panelSignupLine: "Arizalar toza rezyume bilan, bir joyda keladi.",
    panelLoginCaption: "Sizning ish maydoningiz",
    panelLoginLine: "To‘xtagan joyingizdan davom eting.",
  },
  band: {
    title: "Jamoangizga xodim kerakmi?",
    body: "Vakansiya joylang va har bir nomzod rezyumesini talablaringiz bo‘yicha aniq iqtiboslar bilan ko‘ring — saytda yoki Telegramda.",
    link: "Ish beruvchilarga",
  },
  page: {
    howTitle: "Qanday ishlaydi",
    how: {
      writeTitle: "Vakansiyani birga yozing",
      writeBody:
        "Bir necha so‘zdan, bosma e’lon rasmidan yoki tayyor matndan boshlang. O‘xshash ishlar maoshini ko‘ring va e’londan oldin har bir qatorni tekshiring.",
      readTitle: "Mos nomzodlarni birinchi ko‘ring",
      readBody:
        "Har bir rezyume majburiy talablaringiz bo‘yicha aniq iqtiboslar bilan tekshiriladi — ballarsiz va hech kim yashirilmaydi. Boshqa joydan kelgan rezyumelar ham shu ro‘yxatga qo‘shiladi.",
      answerTitle: "Hammaga javob bering",
      answerBody:
        "Nomzodlarni bir yo‘la saralang yoki sabab bilan rad eting; vakansiya yopilganda kutayotganlarning barchasi xabar oladi. Kompaniya kartasida javob berish ko‘rsatkichi ko‘rinadi.",
      meetTitle: "Suhbat o‘tkazing va taklif yuboring",
      meetBody:
        "Uchtagacha vaqt taklif qiling, talablar bo‘yicha savollar tayyorlang, jamoa fikrlarini yig‘ing va taklifni ilova orqali yuboring.",
    },
    sample: {
      years: "Kamida 3 yil buxgalter",
      quote: "Buxgalter, savdo tarmog‘i, 2022 – hozir",
      oneC: "1C dasturida ishlash",
      excel: "Excel",
      tax: "Oylik soliq hisobotlari",
      deadlines: "Oy yakuni muddatlariga ulguradi",
    },
    principlesTitle: "Yordamchi nimalarni qilmaydi",
    principles: {
      scoreTitle: "Ball qo‘ymaydi",
      scoreBody: "Foiz yoki reyting yo‘q — faqat rezyumedan olingan iqtibosli ro‘yxat, uni o‘zingiz tuzatishingiz mumkin.",
      blindTitle: "Shaxsiy ma’lumotsiz o‘qiydi",
      blindBody: "Nomzodning ismi, kontaktlari, yoshi va rasmini ko‘rmaydi.",
      neverTitle: "O‘zi qaror qilmaydi",
      neverBody: "Hech kimni rad etmaydi, yashirmaydi va o‘zicha xabar yubormaydi.",
      approveTitle: "Har bir so‘zni tekshirasiz",
      approveBody: "U tayyorlagan birorta matn siz tasdiqlamaguningizcha yuborilmaydi.",
    },
    telegramTitle: "Telegramdan boshqaring",
    telegramLead: "Kundalik saralash va tezkor qarorlar — to‘g‘ridan-to‘g‘ri botda.",
    telegram: {
      cards: "Har bir yangi nomzod «Saralash» va «Mos emas» tugmalari bilan karta ko‘rinishida keladi.",
      brief: "Tanlagan soatingizda ertalabki xulosa: yangi arizalar, javob kutayotganlar va bugungi suhbatlar.",
      forward:
        "Vakansiya postini yoki ovozli xabarni uzating — qoralama tayyor bo‘ladi; boshqa joydan kelgan rezyumeni yuborsangiz, ro‘yxatga qo‘shiladi.",
    },
    telegramNote: "To‘liq rezyumelar va e’lon qilish saytda.",
    reachTitle: "Kimlarga yetib borasiz",
    reachLead:
      "Profil to‘ldirgan nomzodlar — ko‘nikmalari, izlayotgan ishi va shahri. Vakansiya mos kelganlarga o‘zbek va rus tillarida ko‘rinadi, taxminiy qamrov esa e’londan oldin ko‘rsatiladi.",
    reachProfiles: "{count}+ ish izlovchining profili tayyor",
    reachVacancies: "Shu hafta ish kanallaridan {count}+ vakansiya o‘qildi",
    reachEarly:
      "Hozir pilot bosqichidamiz: dastlabki nomzodlar profillarini to‘ldirmoqda, shuning uchun vakansiyangiz birinchilardan bo‘lib ko‘rinadi.",
    verifyTitle: "Kompaniyalar nega tekshiriladi",
    verifyBody:
      "Nomzodlar soxta e’lonlarga tez-tez duch keladi: oldindan to‘lov, karta ma’lumotlari, pullik o‘qish. Jamoamiz kompaniya ro‘yxatdan o‘tganini va siz uning vakili ekaningizni tekshiradi.",
    verifyPoints: {
      badge: "Tasdiqlangan kompaniyalarda «Tasdiqlangan ish beruvchi» belgisi bo‘ladi.",
      live: "Vakansiyalari darhol chiqadi; tasdiqlanmagan va shubhali belgilari bor matnlarni avval xodim ko‘rib chiqadi.",
      page: "Logotipli ochiq sahifaga ega bo‘ladi va vakansiyalarni o‘z Telegram kanaliga joylay oladi.",
      more: "Bir vaqtda ko‘proq vakansiyani ochiq tuta oladi.",
    },
    freeTitle: "Pilot davrida bepul",
    freeBody: "Bu sahifadagi barcha imkoniyatlar pilot davrida bepul.",
    questionsTitle: "Savollar",
    questions: {
      whoQ: "Ro‘yxatdan o‘tgan kompaniya bo‘lishim shartmi?",
      whoA: "Yo‘q. Kompaniyalar, rekruting agentliklari va yakka tartibdagi tadbirkorlar joylay oladi. Tasdiqlanmagan e’lonlarni avval xodim ko‘rib chiqadi.",
      whereQ: "Vakansiyalarim qayerda chiqadi?",
      whereA: "Mos nomzodlarning tanlovlarida va Telegramda karta bo‘lib ko‘rinadigan ulashish havolasida.",
      screenQ: "Nomzodlarga savol bera olamanmi?",
      screenA:
        "Ha, uchtagacha qisqa savol — masalan, maosh yoki ish boshlash sanasi haqida. Nomzodlar ariza yuborishdan oldin javob beradi, siz esa javoblar bo‘yicha saralaysiz.",
      cvQ: "Nomzodlarning rezyumesini kim ko‘radi?",
      cvA: "Kompaniyangiz egalari va rekruterlari. Intervyuerlar faqat o‘zlariga biriktirilgan nomzodlarni kontaktlarsiz ko‘radi; vakansiya yopilgach, rezyumelar o‘chiriladi.",
      teamQ: "Hamkasblarim men bilan birga xodim tanlay oladimi?",
      teamA: "Ha. Ularni ega, rekruter yoki intervyuer sifatida taklif qiling, nomzodlarni biriktiring va @eslatmali izohlar yozing.",
    },
    closingTitle: "Birinchi vakansiyani besh daqiqada joylang.",
  },
  setup: {
    step: "{n}-qadam, jami 3",
    company: "Kompaniyangiz",
    verify: "Tekshiruv",
    vacancy: "Birinchi vakansiya",
    verifyTitle: "Tasdiqlash belgisini so‘rang",
    verifyLead:
      "Tekshirilgan kompaniyalar vakansiyalarni kutmasdan e’lon qiladi va ko‘proq vakansiyani ochiq tuta oladi. Buni keyinroq kompaniya sahifasida ham qilish mumkin.",
    skip: "Hozircha o‘tkazib yuborish",
    next: "Birinchi vakansiyani joylash",
  },
};

export const doorsCyrl: Doors = {
  switchLabel: "Ким учун",
  seekers: "Иш изловчиларга",
  employers: "Иш берувчиларга",
  auth: {
    signupTitle: "Иш берувчи ҳисобини яратинг",
    signupLead: "Кейин компаниянгизни қўшиб, биринчи вакансияни жойланг. Тахминан беш дақиқа олади.",
    signupHint: "Ходим қидириш учун алоҳида иш майдони бор. Шу ҳисоб билан иш ҳам излаш мумкин.",
    haveAccount: "Биз орқали ходим оляпсизми? <link>Кириш</link>",
    seekerSignup: "Иш излаяпсизми? <link>Иш изловчи сифатида рўйхатдан ўтинг</link>",
    loginTitle: "Иш берувчилар учун кириш",
    loginLead: "Рўйхатдан ўтган усулингиз билан киринг. Вакансиялар ва аризалар иш майдонингизда.",
    newHere: "Бу ерда биринчи марта ходим қидиряпсизми? <link>Иш берувчи ҳисобини яратинг</link>",
    seekerLogin: "Иш излаяпсизми? <link>Иш изловчи сифатида киринг</link>",
    panelSignupCaption: "Иш берувчиларга · пилот даврида бепул",
    panelSignupLine: "Аризалар тоза резюме билан, бир жойда келади.",
    panelLoginCaption: "Сизнинг иш майдонингиз",
    panelLoginLine: "Тўхтаган жойингиздан давом этинг.",
  },
  band: {
    title: "Жамоангизга ходим керакми?",
    body: "Вакансия жойланг ва ҳар бир номзод резюмесини талабларингиз бўйича аниқ иқтибослар билан кўринг — сайтда ёки Telegramда.",
    link: "Иш берувчиларга",
  },
  page: {
    howTitle: "Қандай ишлайди",
    how: {
      writeTitle: "Вакансияни бирга ёзинг",
      writeBody:
        "Бир неча сўздан, босма эълон расмидан ёки тайёр матндан бошланг. Ўхшаш ишлар маошини кўринг ва эълондан олдин ҳар бир қаторни текширинг.",
      readTitle: "Мос номзодларни биринчи кўринг",
      readBody:
        "Ҳар бир резюме мажбурий талабларингиз бўйича аниқ иқтибослар билан текширилади — балларсиз ва ҳеч ким яширилмайди. Бошқа жойдан келган резюмелар ҳам шу рўйхатга қўшилади.",
      answerTitle: "Ҳаммага жавоб беринг",
      answerBody:
        "Номзодларни бир йўла сараланг ёки сабаб билан рад этинг; вакансия ёпилганда кутаётганларнинг барчаси хабар олади. Компания картасида жавоб бериш кўрсаткичи кўринади.",
      meetTitle: "Суҳбат ўтказинг ва таклиф юборинг",
      meetBody:
        "Учтагача вақт таклиф қилинг, талаблар бўйича саволлар тайёрланг, жамоа фикрларини йиғинг ва таклифни илова орқали юборинг.",
    },
    sample: {
      years: "Камида 3 йил бухгалтер",
      quote: "Бухгалтер, савдо тармоғи, 2022 – ҳозир",
      oneC: "1С дастурида ишлаш",
      excel: "Эксел",
      tax: "Ойлик солиқ ҳисоботлари",
      deadlines: "Ой якуни муддатларига улгуради",
    },
    principlesTitle: "Ёрдамчи нималарни қилмайди",
    principles: {
      scoreTitle: "Балл қўймайди",
      scoreBody: "Фоиз ёки рейтинг йўқ — фақат резюмедан олинган иқтибосли рўйхат, уни ўзингиз тузатишингиз мумкин.",
      blindTitle: "Шахсий маълумотсиз ўқийди",
      blindBody: "Номзоднинг исми, контактлари, ёши ва расмини кўрмайди.",
      neverTitle: "Ўзи қарор қилмайди",
      neverBody: "Ҳеч кимни рад этмайди, яширмайди ва ўзича хабар юбормайди.",
      approveTitle: "Ҳар бир сўзни текширасиз",
      approveBody: "У тайёрлаган бирорта матн сиз тасдиқламагунингизча юборилмайди.",
    },
    telegramTitle: "Telegramдан бошқаринг",
    telegramLead: "Кундалик саралаш ва тезкор қарорлар — тўғридан-тўғри ботда.",
    telegram: {
      cards: "Ҳар бир янги номзод «Саралаш» ва «Мос эмас» тугмалари билан карта кўринишида келади.",
      brief: "Танлаган соатингизда эрталабки хулоса: янги аризалар, жавоб кутаётганлар ва бугунги суҳбатлар.",
      forward:
        "Вакансия постини ёки овозли хабарни узатинг — қоралама тайёр бўлади; бошқа жойдан келган резюмени юборсангиз, рўйхатга қўшилади.",
    },
    telegramNote: "Тўлиқ резюмелар ва эълон қилиш сайтда.",
    reachTitle: "Кимларга етиб борасиз",
    reachLead:
      "Профил тўлдирган номзодлар — кўникмалари, излаётган иши ва шаҳри. Вакансия мос келганларга ўзбек ва рус тилларида кўринади, тахминий қамров эса эълондан олдин кўрсатилади.",
    reachProfiles: "{count}+ иш изловчининг профили тайёр",
    reachVacancies: "Шу ҳафта иш каналларидан {count}+ вакансия ўқилди",
    reachEarly:
      "Ҳозир пилот босқичидамиз: дастлабки номзодлар профилларини тўлдирмоқда, шунинг учун вакансиянгиз биринчилардан бўлиб кўринади.",
    verifyTitle: "Компаниялар нега текширилади",
    verifyBody:
      "Номзодлар сохта эълонларга тез-тез дуч келади: олдиндан тўлов, карта маълумотлари, пуллик ўқиш. Жамоамиз компания рўйхатдан ўтганини ва сиз унинг вакили эканингизни текширади.",
    verifyPoints: {
      badge: "Тасдиқланган компанияларда «Тасдиқланган иш берувчи» белгиси бўлади.",
      live: "Вакансиялари дарҳол чиқади; тасдиқланмаган ва шубҳали белгилари бор матнларни аввал ходим кўриб чиқади.",
      page: "Логотипли очиқ саҳифага эга бўлади ва вакансияларни ўз Telegram каналига жойлай олади.",
      more: "Бир вақтда кўпроқ вакансияни очиқ тута олади.",
    },
    freeTitle: "Пилот даврида бепул",
    freeBody: "Бу саҳифадаги барча имкониятлар пилот даврида бепул.",
    questionsTitle: "Саволлар",
    questions: {
      whoQ: "Рўйхатдан ўтган компания бўлишим шартми?",
      whoA: "Йўқ. Компаниялар, рекрутинг агентликлари ва якка тартибдаги тадбиркорлар жойлай олади. Тасдиқланмаган эълонларни аввал ходим кўриб чиқади.",
      whereQ: "Вакансияларим қаерда чиқади?",
      whereA: "Мос номзодларнинг танловларида ва Telegramда карта бўлиб кўринадиган улашиш ҳаволасида.",
      screenQ: "Номзодларга савол бера оламанми?",
      screenA:
        "Ҳа, учтагача қисқа савол — масалан, маош ёки иш бошлаш санаси ҳақида. Номзодлар ариза юборишдан олдин жавоб беради, сиз эса жавоблар бўйича саралайсиз.",
      cvQ: "Номзодларнинг резюмесини ким кўради?",
      cvA: "Компаниянгиз эгалари ва рекрутерлари. Интервьюерлар фақат ўзларига бириктирилган номзодларни контактларсиз кўради; вакансия ёпилгач, резюмелар ўчирилади.",
      teamQ: "Ҳамкасбларим мен билан бирга ходим танлай оладими?",
      teamA: "Ҳа. Уларни эга, рекрутер ёки интервьюер сифатида таклиф қилинг, номзодларни бириктиринг ва @эслатмали изоҳлар ёзинг.",
    },
    closingTitle: "Биринчи вакансияни беш дақиқада жойланг.",
  },
  setup: {
    step: "{n}-қадам, жами 3",
    company: "Компаниянгиз",
    verify: "Текширув",
    vacancy: "Биринчи вакансия",
    verifyTitle: "Тасдиқлаш белгисини сўранг",
    verifyLead:
      "Текширилган компаниялар вакансияларни кутмасдан эълон қилади ва кўпроқ вакансияни очиқ тута олади. Буни кейинроқ компания саҳифасида ҳам қилиш мумкин.",
    skip: "Ҳозирча ўтказиб юбориш",
    next: "Биринчи вакансияни жойлаш",
  },
};
