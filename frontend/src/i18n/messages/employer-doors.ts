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
    title: "Hiring?",
    body: "Post a vacancy, and the assistant reads every CV against your must-haves. Free during the pilot.",
    link: "For employers",
  },
  page: {
    howTitle: "How it works",
    how: {
      writeTitle: "Write the vacancy with the assistant",
      writeBody:
        "Describe the job in a few words, add a photo of a printed notice or paste the post you have. Pay and conditions come only from your words. You see what similar jobs pay and check every line before it goes live.",
      readTitle: "See who fits first",
      readBody:
        "The assistant reads every CV against your must-haves and quotes the words that show each one. Applicants are ordered by that, never by a score, and nobody is hidden. CVs you received elsewhere join the same list.",
      answerTitle: "Answer everyone",
      answerBody:
        "Shortlist or decline many people at once; each one hears your answer and the reason. Closing a vacancy tells everyone still waiting in the same step, and your company card shows how many applicants you answer.",
      meetTitle: "Interview and make an offer",
      meetBody:
        "Offer up to three times to choose from, prepare with questions for each must-have and collect every interviewer’s feedback. The offer reaches the candidate, who answers it in the app.",
    },
    sample: {
      years: "3+ years as an accountant",
      quote: "Accountant, retail chain, 2022 – now",
      oneC: "Works in 1C",
      excel: "Excel",
      tax: "Monthly tax reports",
      deadlines: "Meets month-end deadlines",
    },
    principlesTitle: "The assistant prepares. You decide.",
    principles: {
      scoreTitle: "No scores",
      scoreBody: "No percentages or ratings: a checklist in the CV’s own words that you can check and correct.",
      blindTitle: "Reads CVs blind",
      blindBody: "It reads the CV without the name, contacts, age or photo.",
      neverTitle: "Never acts on its own",
      neverBody: "It never rejects, hides or contacts anyone.",
      approveTitle: "You see every word",
      approveBody: "Nothing it writes goes out before you have read it.",
    },
    telegramTitle: "Hire from Telegram",
    telegramLead: "Most of a hiring day works from the bot.",
    telegram: {
      cards: "Each new applicant arrives as a card with Shortlist and Not a fit.",
      brief: "A morning brief at the hour you choose: who is new, who is waiting, today’s interviews.",
      forward: "Forward a vacancy post or send a voice note to get a draft. Send a CV someone gave you to add them.",
    },
    telegramNote: "Full CVs and publishing stay on the web.",
    reachTitle: "Who you reach",
    reachLead:
      "Job seekers who set up a profile here: their skills, the work they want and where. Your vacancy goes to the people it fits, in Uzbek and Russian, and before you publish you see roughly how many that is.",
    reachProfiles: "{count}+ job seekers with a ready profile",
    reachVacancies: "{count}+ vacancies read from job channels this week",
    reachEarly: "We are in a pilot: the first job seekers are setting up their profiles now, so your vacancy is among the first they see.",
    verifyTitle: "Why companies are verified",
    verifyBody:
      "Job seekers here meet fake vacancies too often: payment up front, card details, “training fees”. So a person on our team checks that a company is registered and that the account really acts for it.",
    verifyPoints: {
      badge: "Verified companies carry the “Verified employer” mark.",
      live: "Their vacancies go live at once. A person reads the others first, and any text with warning signs.",
      page: "They get a public page with their logo and can post vacancies to their own Telegram channel.",
      more: "They can keep more vacancies open at once.",
    },
    freeTitle: "Free during the pilot",
    freeBody: "Everything on this page costs nothing while we run the pilot.",
    questionsTitle: "Questions",
    questions: {
      whoQ: "Do I need to be a registered company?",
      whoA: "No. Companies, recruiting agencies and sole proprietors can all post. Without verification, each vacancy is read by a person before it goes live.",
      whereQ: "Where do my vacancies appear?",
      whereA:
        "In the shortlists of job seekers whose profile fits the vacancy, and on a page with a link you can share, which shows a preview card in Telegram.",
      screenQ: "Can I ask applicants questions?",
      screenA:
        "Yes, up to three short ones, such as pay or start date. Candidates answer before they can apply, and you can filter applicants by the answers.",
      cvQ: "Who sees the applicants’ CVs?",
      cvA: "The owners and recruiters of your company. Interviewers see only the applicants assigned to them, without contacts. CVs are deleted a limited time after the vacancy closes.",
      teamQ: "Can colleagues hire with me?",
      teamA: "Yes. Invite them as owners, recruiters or interviewers, assign applicants to each other and leave notes with @mentions.",
    },
    closingTitle: "Your next hire is already looking.",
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
    title: "Нанимаете?",
    body: "Опубликуйте вакансию, и помощник прочитает каждое резюме по вашим обязательным требованиям. Бесплатно на время пилота.",
    link: "Работодателям",
  },
  page: {
    howTitle: "Как это работает",
    how: {
      writeTitle: "Напишите вакансию с помощником",
      writeBody:
        "Опишите работу в двух словах, добавьте фото печатного объявления или вставьте готовый пост. Зарплата и условия берутся только из ваших слов. Вы видите, сколько платят на похожих вакансиях, и проверяете каждую строку до публикации.",
      readTitle: "Сначала те, кто подходит",
      readBody:
        "Помощник читает каждое резюме по вашим обязательным требованиям и цитирует слова, которые подтверждают каждое из них. Кандидаты упорядочены по этому, а не по баллам, и никто не скрыт. Резюме, полученные в другом месте, попадают в тот же список.",
      answerTitle: "Ответьте всем",
      answerBody:
        "Отбирайте или отказывайте сразу многим: каждый получит ваш ответ и причину. При закрытии вакансии все, кто ещё ждёт, узнают об этом в тот же шаг, а карточка компании показывает, скольким кандидатам вы отвечаете.",
      meetTitle: "Собеседуйте и делайте предложение",
      meetBody:
        "Предложите до трёх вариантов времени, подготовьтесь с вопросами по каждому обязательному требованию и соберите отзыв каждого интервьюера. Предложение о работе приходит кандидату, и он отвечает на него в приложении.",
    },
    sample: {
      years: "Бухгалтером от 3 лет",
      quote: "Бухгалтер, торговая сеть, 2022 – сейчас",
      oneC: "Работа в 1С",
      excel: "Excel",
      tax: "Ежемесячная налоговая отчётность",
      deadlines: "Укладывается в сроки закрытия месяца",
    },
    principlesTitle: "Помощник готовит. Решаете вы.",
    principles: {
      scoreTitle: "Без баллов",
      scoreBody: "Никаких процентов и рейтингов: список требований словами самого резюме, который можно проверить и поправить.",
      blindTitle: "Читает без личных данных",
      blindBody: "Он читает резюме без имени, контактов, возраста и фото.",
      neverTitle: "Ничего не делает сам",
      neverBody: "Он никого не отклоняет, не скрывает и ни с кем не связывается.",
      approveTitle: "Вы видите каждое слово",
      approveBody: "Ничего из написанного им не уходит, пока вы это не прочли.",
    },
    telegramTitle: "Нанимайте из Telegram",
    telegramLead: "Большая часть рабочего дня по найму — прямо в боте.",
    telegram: {
      cards: "Каждый новый кандидат приходит карточкой с кнопками «В избранное» и «Не подходит».",
      brief: "Утренняя сводка в удобный вам час: кто новый, кто ждёт, сегодняшние собеседования.",
      forward:
        "Перешлите пост с вакансией или отправьте голосовое — получится черновик. Пришлите резюме, которое вам дали, — и кандидат добавится.",
    },
    telegramNote: "Полные резюме и публикация — на сайте.",
    reachTitle: "Кого вы найдёте",
    reachLead:
      "Соискателей, которые заполнили здесь профиль: навыки, какую работу и где они ищут. Вакансия попадает к тем, кому подходит, на узбекском и русском, а ещё до публикации вы видите, примерно скольким она подходит.",
    reachProfiles: "{count}+ соискателей с готовым профилем",
    reachVacancies: "{count}+ вакансий из каналов о работе за эту неделю",
    reachEarly: "Мы в пилоте: первые соискатели сейчас заполняют профили, и ваша вакансия будет среди первых, которые они увидят.",
    verifyTitle: "Зачем проверять компании",
    verifyBody:
      "Соискатели слишком часто встречают фальшивые вакансии: оплата вперёд, данные карты, «плата за обучение». Поэтому человек из нашей команды проверяет, что компания зарегистрирована и аккаунт действительно её представляет.",
    verifyPoints: {
      badge: "У проверенных компаний есть отметка «Проверенный работодатель».",
      live: "Их вакансии публикуются сразу. Остальные сначала читает человек, как и любой текст с тревожными признаками.",
      page: "У них есть публичная страница с логотипом, и вакансии можно публиковать в своём Telegram-канале.",
      more: "Они могут держать открытыми больше вакансий.",
    },
    freeTitle: "Бесплатно на время пилота",
    freeBody: "Всё, что описано на этой странице, бесплатно, пока идёт пилот.",
    questionsTitle: "Вопросы",
    questions: {
      whoQ: "Нужно ли быть зарегистрированной компанией?",
      whoA: "Нет. Публиковать могут компании, кадровые агентства и ИП. Без проверки каждую вакансию перед публикацией читает человек.",
      whereQ: "Где появятся мои вакансии?",
      whereA:
        "В подборках соискателей, чей профиль подходит вакансии, и на странице со ссылкой, которой можно поделиться: в Telegram она показывается карточкой.",
      screenQ: "Можно ли задать кандидатам вопросы?",
      screenA: "Да, до трёх коротких, например о зарплате или дате выхода. Кандидаты отвечают до отклика, а по ответам можно фильтровать.",
      cvQ: "Кто видит резюме откликнувшихся?",
      cvA: "Владельцы и рекрутеры вашей компании. Интервьюеры видят только назначенных им кандидатов и без контактов. Резюме удаляются через ограниченное время после закрытия вакансии.",
      teamQ: "Могут ли коллеги нанимать вместе со мной?",
      teamA:
        "Да. Пригласите их владельцами, рекрутерами или интервьюерами, назначайте друг другу кандидатов и оставляйте заметки с @упоминаниями.",
    },
    closingTitle: "Ваш будущий сотрудник уже ищет работу.",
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
    title: "Xodim kerakmi?",
    body: "Vakansiya joylang, yordamchi har bir rezyumeni majburiy talablaringiz bo‘yicha o‘qib chiqadi. Pilot davrida bepul.",
    link: "Ish beruvchilarga",
  },
  page: {
    howTitle: "Qanday ishlaydi",
    how: {
      writeTitle: "Vakansiyani yordamchi bilan yozing",
      writeBody:
        "Ishni bir necha so‘zda tasvirlang, bosma e’lon rasmini qo‘shing yoki tayyor postingizni qo‘ying. Maosh va shartlar faqat sizning so‘zlaringizdan olinadi. O‘xshash ishlarda qancha to‘lashini ko‘rasiz va e’londan oldin har bir qatorni tekshirasiz.",
      readTitle: "Avval mos kelganlarni ko‘ring",
      readBody:
        "Yordamchi har bir rezyumeni majburiy talablaringiz bo‘yicha o‘qiydi va har birini tasdiqlaydigan so‘zlarni keltiradi. Nomzodlar ball bo‘yicha emas, shunga qarab tartiblanadi va hech kim yashirilmaydi. Boshqa joyda olgan rezyumelaringiz ham shu ro‘yxatga tushadi.",
      answerTitle: "Hammaga javob bering",
      answerBody:
        "Bir nechta odamni birdaniga saralang yoki rad eting: har biri javobingiz va sababini oladi. Vakansiyani yopganingizda hali kutayotganlarning hammasiga shu qadamda xabar beriladi, kompaniya kartangizda esa nechta nomzodga javob berishingiz ko‘rinadi.",
      meetTitle: "Suhbat o‘tkazing va taklif yuboring",
      meetBody:
        "Tanlash uchun uchtagacha vaqt taklif qiling, har bir majburiy talab bo‘yicha savollar bilan tayyorlaning va har bir intervyuerning fikrini yig‘ing. Ish taklifi nomzodga boradi, u ilovada javob beradi.",
    },
    sample: {
      years: "Kamida 3 yil buxgalter",
      quote: "Buxgalter, savdo tarmog‘i, 2022 – hozir",
      oneC: "1C dasturida ishlash",
      excel: "Excel",
      tax: "Oylik soliq hisobotlari",
      deadlines: "Oy yakuni muddatlariga ulguradi",
    },
    principlesTitle: "Yordamchi tayyorlaydi. Qarorni siz qilasiz.",
    principles: {
      scoreTitle: "Ballarsiz",
      scoreBody: "Foiz yoki reyting yo‘q: rezyumening o‘z so‘zlari bilan, tekshirib tuzatish mumkin bo‘lgan talablar ro‘yxati.",
      blindTitle: "Shaxsiy ma’lumotsiz o‘qiydi",
      blindBody: "Rezyumeni ism, kontaktlar, yosh va rasmsiz o‘qiydi.",
      neverTitle: "O‘zi hech narsa qilmaydi",
      neverBody: "Hech kimni rad etmaydi, yashirmaydi va hech kim bilan bog‘lanmaydi.",
      approveTitle: "Har bir so‘zni ko‘rasiz",
      approveBody: "U yozgan hech narsa siz o‘qimaguningizcha yuborilmaydi.",
    },
    telegramTitle: "Telegram orqali xodim tanlang",
    telegramLead: "Xodim tanlash kunining ko‘p qismi botda ishlaydi.",
    telegram: {
      cards: "Har bir yangi nomzod «Saralash» va «Mos emas» tugmalari bor kartochka bo‘lib keladi.",
      brief: "Siz tanlagan soatda ertalabki xulosa: kim yangi, kim kutyapti, bugungi suhbatlar.",
      forward:
        "Vakansiya postini uzating yoki ovozli xabar yuboring, qoralama tayyor bo‘ladi. Sizga berilgan rezyumeni yuborsangiz, nomzod qo‘shiladi.",
    },
    telegramNote: "To‘liq rezyume va e’lon qilish saytda.",
    reachTitle: "Kimlarga yetib borasiz",
    reachLead:
      "Bu yerda profil to‘ldirgan ish izlovchilarga: ko‘nikmalari, qanday ish va qayerda izlashlari. Vakansiya mos kelgan odamlarga o‘zbek va rus tilida boradi, e’londan oldin esa taxminan nechta odamga mosligini ko‘rasiz.",
    reachProfiles: "{count}+ ish izlovchining profili tayyor",
    reachVacancies: "Shu hafta ish kanallaridan {count}+ vakansiya o‘qildi",
    reachEarly:
      "Biz pilot bosqichidamiz: birinchi ish izlovchilar hozir profil to‘ldirmoqda, vakansiyangiz ular ko‘radigan birinchilar orasida bo‘ladi.",
    verifyTitle: "Kompaniyalar nega tekshiriladi",
    verifyBody:
      "Ish izlovchilar soxta vakansiyalarga juda tez-tez duch keladi: oldindan to‘lov, karta ma’lumotlari, «o‘qish uchun to‘lov». Shuning uchun jamoamizdan bir odam kompaniya ro‘yxatdan o‘tganini va hisob haqiqatan uning nomidan ishlayotganini tekshiradi.",
    verifyPoints: {
      badge: "Tekshirilgan kompaniyalarda «Tasdiqlangan ish beruvchi» belgisi bor.",
      live: "Ularning vakansiyalari darhol e’lon qilinadi. Boshqalarnikini, shuningdek shubhali belgilari bor har qanday matnni avval odam o‘qiydi.",
      page: "Ularning logotipli ochiq sahifasi bo‘ladi, vakansiyalarni o‘z Telegram kanaliga joylash mumkin.",
      more: "Ular bir vaqtda ko‘proq vakansiyani ochiq tuta oladi.",
    },
    freeTitle: "Pilot davrida bepul",
    freeBody: "Bu sahifadagi hamma narsa pilot davomida bepul.",
    questionsTitle: "Savollar",
    questions: {
      whoQ: "Ro‘yxatdan o‘tgan kompaniya bo‘lishim shartmi?",
      whoA: "Yo‘q. Kompaniyalar, rekruting agentliklari va yakka tartibdagi tadbirkorlar joylay oladi. Tekshiruvsiz har bir vakansiyani e’londan oldin odam o‘qiydi.",
      whereQ: "Vakansiyalarim qayerda chiqadi?",
      whereA:
        "Profili vakansiyaga mos ish izlovchilarning tanlovlarida va ulashish mumkin bo‘lgan havolali sahifada: Telegramda u karta bo‘lib ko‘rinadi.",
      screenQ: "Nomzodlarga savol bera olamanmi?",
      screenA:
        "Ha, uchtagacha qisqa savol, masalan maosh yoki ishni boshlash sanasi haqida. Nomzodlar ariza yuborishdan oldin javob beradi, javoblar bo‘yicha filtrlash mumkin.",
      cvQ: "Nomzodlarning rezyumesini kim ko‘radi?",
      cvA: "Kompaniyangiz egalari va rekruterlari. Intervyuerlar faqat o‘zlariga biriktirilgan nomzodlarni kontaktlarsiz ko‘radi. Rezyumelar vakansiya yopilgandan keyin cheklangan muddatda o‘chiriladi.",
      teamQ: "Hamkasblarim men bilan birga xodim tanlay oladimi?",
      teamA:
        "Ha. Ularni ega, rekruter yoki intervyuer sifatida taklif qiling, nomzodlarni bir-biringizga biriktiring va @eslatmali izohlar qoldiring.",
    },
    closingTitle: "Kelajakdagi xodimingiz allaqachon ish izlayapti.",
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
    title: "Ходим керакми?",
    body: "Вакансия жойланг, ёрдамчи ҳар бир резюмени мажбурий талабларингиз бўйича ўқиб чиқади. Пилот даврида бепул.",
    link: "Иш берувчиларга",
  },
  page: {
    howTitle: "Қандай ишлайди",
    how: {
      writeTitle: "Вакансияни ёрдамчи билан ёзинг",
      writeBody:
        "Ишни бир неча сўзда тасвирланг, босма эълон расмини қўшинг ёки тайёр постингизни қўйинг. Маош ва шартлар фақат сизнинг сўзларингиздан олинади. Ўхшаш ишларда қанча тўлашини кўрасиз ва эълондан олдин ҳар бир қаторни текширасиз.",
      readTitle: "Аввал мос келганларни кўринг",
      readBody:
        "Ёрдамчи ҳар бир резюмени мажбурий талабларингиз бўйича ўқийди ва ҳар бирини тасдиқлайдиган сўзларни келтиради. Номзодлар балл бўйича эмас, шунга қараб тартибланади ва ҳеч ким яширилмайди. Бошқа жойда олган резюмеларингиз ҳам шу рўйхатга тушади.",
      answerTitle: "Ҳаммага жавоб беринг",
      answerBody:
        "Бир нечта одамни бирданига сараланг ёки рад этинг: ҳар бири жавобингиз ва сабабини олади. Вакансияни ёпганингизда ҳали кутаётганларнинг ҳаммасига шу қадамда хабар берилади, компания картангизда эса нечта номзодга жавоб беришингиз кўринади.",
      meetTitle: "Суҳбат ўтказинг ва таклиф юборинг",
      meetBody:
        "Танлаш учун учтагача вақт таклиф қилинг, ҳар бир мажбурий талаб бўйича саволлар билан тайёрланинг ва ҳар бир интервьюернинг фикрини йиғинг. Иш таклифи номзодга боради, у иловада жавоб беради.",
    },
    sample: {
      years: "Камида 3 йил бухгалтер",
      quote: "Бухгалтер, савдо тармоғи, 2022 – ҳозир",
      oneC: "1С дастурида ишлаш",
      excel: "Эксел",
      tax: "Ойлик солиқ ҳисоботлари",
      deadlines: "Ой якуни муддатларига улгуради",
    },
    principlesTitle: "Ёрдамчи тайёрлайди. Қарорни сиз қиласиз.",
    principles: {
      scoreTitle: "Балларсиз",
      scoreBody: "Фоиз ёки рейтинг йўқ: резюменинг ўз сўзлари билан, текшириб тузатиш мумкин бўлган талаблар рўйхати.",
      blindTitle: "Шахсий маълумотсиз ўқийди",
      blindBody: "Резюмени исм, контактлар, ёш ва расмсиз ўқийди.",
      neverTitle: "Ўзи ҳеч нарса қилмайди",
      neverBody: "Ҳеч кимни рад этмайди, яширмайди ва ҳеч ким билан боғланмайди.",
      approveTitle: "Ҳар бир сўзни кўрасиз",
      approveBody: "У ёзган ҳеч нарса сиз ўқимагунингизча юборилмайди.",
    },
    telegramTitle: "Telegram орқали ходим танланг",
    telegramLead: "Ходим танлаш кунининг кўп қисми ботда ишлайди.",
    telegram: {
      cards: "Ҳар бир янги номзод «Саралаш» ва «Мос эмас» тугмалари бор карточка бўлиб келади.",
      brief: "Сиз танлаган соатда эрталабки хулоса: ким янги, ким кутяпти, бугунги суҳбатлар.",
      forward:
        "Вакансия постини узатинг ёки овозли хабар юборинг, қоралама тайёр бўлади. Сизга берилган резюмени юборсангиз, номзод қўшилади.",
    },
    telegramNote: "Тўлиқ резюме ва эълон қилиш сайтда.",
    reachTitle: "Кимларга етиб борасиз",
    reachLead:
      "Бу ерда профил тўлдирган иш изловчиларга: кўникмалари, қандай иш ва қаерда излашлари. Вакансия мос келган одамларга ўзбек ва рус тилида боради, эълондан олдин эса тахминан нечта одамга мослигини кўрасиз.",
    reachProfiles: "{count}+ иш изловчининг профили тайёр",
    reachVacancies: "Шу ҳафта иш каналларидан {count}+ вакансия ўқилди",
    reachEarly:
      "Биз пилот босқичидамиз: биринчи иш изловчилар ҳозир профил тўлдирмоқда, вакансиянгиз улар кўрадиган биринчилар орасида бўлади.",
    verifyTitle: "Компаниялар нега текширилади",
    verifyBody:
      "Иш изловчилар сохта вакансияларга жуда тез-тез дуч келади: олдиндан тўлов, карта маълумотлари, «ўқиш учун тўлов». Шунинг учун жамоамиздан бир одам компания рўйхатдан ўтганини ва ҳисоб ҳақиқатан унинг номидан ишлаётганини текширади.",
    verifyPoints: {
      badge: "Текширилган компанияларда «Тасдиқланган иш берувчи» белгиси бор.",
      live: "Уларнинг вакансиялари дарҳол эълон қилинади. Бошқаларникини, шунингдек шубҳали белгилари бор ҳар қандай матнни аввал одам ўқийди.",
      page: "Уларнинг логотипли очиқ саҳифаси бўлади, вакансияларни ўз Telegram каналига жойлаш мумкин.",
      more: "Улар бир вақтда кўпроқ вакансияни очиқ тута олади.",
    },
    freeTitle: "Пилот даврида бепул",
    freeBody: "Бу саҳифадаги ҳамма нарса пилот давомида бепул.",
    questionsTitle: "Саволлар",
    questions: {
      whoQ: "Рўйхатдан ўтган компания бўлишим шартми?",
      whoA: "Йўқ. Компаниялар, рекрутинг агентликлари ва якка тартибдаги тадбиркорлар жойлай олади. Текширувсиз ҳар бир вакансияни эълондан олдин одам ўқийди.",
      whereQ: "Вакансияларим қаерда чиқади?",
      whereA:
        "Профили вакансияга мос иш изловчиларнинг танловларида ва улашиш мумкин бўлган ҳаволали саҳифада: Telegramда у карта бўлиб кўринади.",
      screenQ: "Номзодларга савол бера оламанми?",
      screenA:
        "Ҳа, учтагача қисқа савол, масалан маош ёки ишни бошлаш санаси ҳақида. Номзодлар ариза юборишдан олдин жавоб беради, жавоблар бўйича филтрлаш мумкин.",
      cvQ: "Номзодларнинг резюмесини ким кўради?",
      cvA: "Компаниянгиз эгалари ва рекрутерлари. Интервьюерлар фақат ўзларига бириктирилган номзодларни контактларсиз кўради. Резюмелар вакансия ёпилгандан кейин чекланган муддатда ўчирилади.",
      teamQ: "Ҳамкасбларим мен билан бирга ходим танлай оладими?",
      teamA:
        "Ҳа. Уларни эга, рекрутер ёки интервьюер сифатида таклиф қилинг, номзодларни бир-бирингизга бириктиринг ва @эслатмали изоҳлар қолдиринг.",
    },
    closingTitle: "Келажакдаги ходимингиз аллақачон иш излаяпти.",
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
