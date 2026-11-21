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
    body: "Post a vacancy and get applications with a clean CV in one inbox. Free during the pilot.",
    link: "For employers",
  },
  page: {
    howTitle: "How it works",
    how: {
      postTitle: "Post your vacancy",
      postBody:
        "Tell the assistant in a few words, paste the post you already have, or fill in a short form. You check every field before it goes live.",
      checkTitle: "We check it",
      checkBody:
        "A person reads vacancies from companies that are not verified yet, and any text with warning signs, before job seekers see it.",
      arriveTitle: "Applications arrive",
      arriveBody:
        "Each applicant comes with a clean CV and a message, in one inbox. CVs people send you elsewhere join the same inbox and are checked the same way.",
      inviteTitle: "Interview and make an offer",
      inviteBody:
        "Shortlist, decline with a reason, or offer up to three interview times. Prepare with questions for the role, collect your team’s feedback and send the offer. The applicant gets every answer.",
    },
    reachTitle: "Who you reach",
    reachLead: "Job seekers who set up a profile here: their skills, the work they want and where. Vacancies go to the people they fit.",
    reachProfiles: "{count}+ job seekers with a ready profile",
    reachVacancies: "{count}+ vacancies read from job channels this week",
    reachEarly: "We are in a pilot: the first job seekers are setting up their profiles now, so your vacancy is among the first they see.",
    verifyTitle: "Why companies are verified",
    verifyBody:
      "Job seekers here meet fake vacancies too often: payment up front, card details, “training fees”. So a person on our team checks that a company is registered and that the account really acts for it.",
    verifyPoints: {
      badge: "Verified companies carry the “Verified employer” mark.",
      live: "Their vacancies go live without waiting for a check.",
      more: "They can keep more vacancies open at once.",
    },
    freeTitle: "Free during the pilot",
    freeBody: "Posting vacancies, the applicant inbox and interview invitations cost nothing while we run the pilot.",
    questionsTitle: "Questions",
    questions: {
      whoQ: "Do I need to be a registered company?",
      whoA: "No. Companies, recruiting agencies and sole proprietors can all post. Without verification, each vacancy is read by a person before it goes live.",
      whereQ: "Where do my vacancies appear?",
      whereA:
        "In the shortlists of job seekers whose profile fits the vacancy, and on a page with a link you can share, which shows a preview card in Telegram. Verified companies also get a public company page with their logo, and can post each vacancy to their own Telegram channel.",
      cvQ: "Who sees the applicants’ CVs?",
      cvA: "Only the members of your company, and only for a limited time after the vacancy closes. Then they are deleted.",
      teamQ: "Can colleagues hire with me?",
      teamA: "Yes. Invite them with a link; owners decide who can change the company.",
      telegramQ: "Does it work in Telegram?",
      telegramA:
        "Yes. Each new applicant arrives as a card with Shortlist and Not a fit buttons, or only a morning brief if you prefer. Forward a vacancy post or send a voice note to make a draft, or send a CV someone gave you to add them as an applicant. Full CVs and publishing stay on the web.",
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
    body: "Опубликуйте вакансию и получайте отклики с аккуратным резюме в одном месте. Бесплатно на время пилота.",
    link: "Работодателям",
  },
  page: {
    howTitle: "Как это работает",
    how: {
      postTitle: "Опубликуйте вакансию",
      postBody:
        "Опишите работу помощнику в двух словах, вставьте готовый пост или заполните короткую форму. Перед публикацией вы проверяете каждое поле.",
      checkTitle: "Мы проверяем",
      checkBody: "Вакансии ещё не проверенных компаний и тексты с тревожными признаками человек читает до того, как их увидят соискатели.",
      arriveTitle: "Приходят отклики",
      arriveBody:
        "Каждый соискатель приходит с аккуратным резюме и сообщением, всё в одном списке. Резюме, которые вам прислали в другом месте, попадают туда же и проверяются так же.",
      inviteTitle: "Собеседуйте и делайте предложение",
      inviteBody:
        "Отберите, откажите с причиной или предложите до трёх вариантов времени. Подготовьтесь с вопросами по должности, соберите отзывы команды и отправьте предложение. Соискатель получает каждый ваш ответ.",
    },
    reachTitle: "Кого вы найдёте",
    reachLead: "Соискателей, которые заполнили здесь профиль: навыки, какую работу и где они ищут. Вакансия попадает к тем, кому подходит.",
    reachProfiles: "{count}+ соискателей с готовым профилем",
    reachVacancies: "{count}+ вакансий из каналов о работе за эту неделю",
    reachEarly: "Мы в пилоте: первые соискатели сейчас заполняют профили, и ваша вакансия будет среди первых, которые они увидят.",
    verifyTitle: "Зачем проверять компании",
    verifyBody:
      "Соискатели слишком часто встречают фальшивые вакансии: оплата вперёд, данные карты, «плата за обучение». Поэтому человек из нашей команды проверяет, что компания зарегистрирована и аккаунт действительно её представляет.",
    verifyPoints: {
      badge: "У проверенных компаний есть отметка «Проверенный работодатель».",
      live: "Их вакансии публикуются без ожидания проверки.",
      more: "Они могут держать открытыми больше вакансий.",
    },
    freeTitle: "Бесплатно на время пилота",
    freeBody: "Публикация вакансий, список откликов и приглашения на собеседования ничего не стоят, пока идёт пилот.",
    questionsTitle: "Вопросы",
    questions: {
      whoQ: "Нужно ли быть зарегистрированной компанией?",
      whoA: "Нет. Публиковать могут компании, кадровые агентства и ИП. Без проверки каждую вакансию перед публикацией читает человек.",
      whereQ: "Где появятся мои вакансии?",
      whereA:
        "В подборках соискателей, чей профиль подходит вакансии, и на странице со ссылкой, которой можно поделиться: в Telegram она показывается карточкой. У проверенных компаний есть и публичная страница компании с логотипом, а каждую вакансию можно публиковать в своём Telegram-канале.",
      cvQ: "Кто видит резюме откликнувшихся?",
      cvA: "Только участники вашей компании и только ограниченное время после закрытия вакансии. Потом резюме удаляются.",
      teamQ: "Могут ли коллеги нанимать вместе со мной?",
      teamA: "Да. Пригласите их по ссылке; владельцы решают, кто может менять данные компании.",
      telegramQ: "Это работает в Telegram?",
      telegramA:
        "Да. Каждый новый кандидат приходит карточкой с кнопками «В избранное» и «Не подходит» — или только утренняя сводка, если так удобнее. Перешлите пост с вакансией или отправьте голосовое, и получится черновик, а присланное вам резюме добавит кандидата. Полные резюме и публикация — на сайте.",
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
    body: "Vakansiya joylang va arizalarni toza rezyume bilan bir joyda oling. Pilot davrida bepul.",
    link: "Ish beruvchilarga",
  },
  page: {
    howTitle: "Qanday ishlaydi",
    how: {
      postTitle: "Vakansiyani joylang",
      postBody:
        "Yordamchiga bir necha so‘zda ayting, tayyor postingizni qo‘ying yoki qisqa shaklni to‘ldiring. E’lon qilishdan oldin har bir maydonni o‘zingiz tekshirasiz.",
      checkTitle: "Biz tekshiramiz",
      checkBody:
        "Hali tasdiqlanmagan kompaniyalarning vakansiyalarini va shubhali belgilari bor matnlarni ish izlovchilar ko‘rishidan oldin odam o‘qib chiqadi.",
      arriveTitle: "Arizalar keladi",
      arriveBody:
        "Har bir nomzod toza rezyume va xabar bilan, hammasi bitta ro‘yxatda. Boshqa joyda yuborilgan rezyumelar ham shu ro‘yxatga tushadi va xuddi shunday tekshiriladi.",
      inviteTitle: "Suhbat o‘tkazing va taklif yuboring",
      inviteBody:
        "Saralang, sababini aytib rad eting yoki uchtagacha suhbat vaqtini taklif qiling. Lavozim bo‘yicha savollar bilan tayyorlaning, jamoa fikrini yig‘ing va ish taklifini yuboring. Nomzod har bir javobingizni oladi.",
    },
    reachTitle: "Kimlarga yetib borasiz",
    reachLead:
      "Bu yerda profil to‘ldirgan ish izlovchilarga: ko‘nikmalari, qanday ish va qayerda izlashlari. Vakansiya mos kelgan odamlarga boradi.",
    reachProfiles: "{count}+ ish izlovchining profili tayyor",
    reachVacancies: "Shu hafta ish kanallaridan {count}+ vakansiya o‘qildi",
    reachEarly:
      "Biz pilot bosqichidamiz: birinchi ish izlovchilar hozir profil to‘ldirmoqda, vakansiyangiz ular ko‘radigan birinchilar orasida bo‘ladi.",
    verifyTitle: "Kompaniyalar nega tekshiriladi",
    verifyBody:
      "Ish izlovchilar soxta vakansiyalarga juda tez-tez duch keladi: oldindan to‘lov, karta ma’lumotlari, «o‘qish uchun to‘lov». Shuning uchun jamoamizdan bir odam kompaniya ro‘yxatdan o‘tganini va hisob haqiqatan uning nomidan ishlayotganini tekshiradi.",
    verifyPoints: {
      badge: "Tekshirilgan kompaniyalarda «Tasdiqlangan ish beruvchi» belgisi bor.",
      live: "Ularning vakansiyalari tekshiruvni kutmasdan e’lon qilinadi.",
      more: "Ular bir vaqtda ko‘proq vakansiyani ochiq tuta oladi.",
    },
    freeTitle: "Pilot davrida bepul",
    freeBody: "Pilot davom etar ekan, vakansiya joylash, arizalar ro‘yxati va suhbatga takliflar bepul.",
    questionsTitle: "Savollar",
    questions: {
      whoQ: "Ro‘yxatdan o‘tgan kompaniya bo‘lishim shartmi?",
      whoA: "Yo‘q. Kompaniyalar, rekruting agentliklari va yakka tartibdagi tadbirkorlar joylay oladi. Tekshiruvsiz har bir vakansiyani e’londan oldin odam o‘qiydi.",
      whereQ: "Vakansiyalarim qayerda chiqadi?",
      whereA:
        "Profili vakansiyaga mos ish izlovchilarning tanlovlarida va ulashish mumkin bo‘lgan havolali sahifada: Telegramda u karta bo‘lib ko‘rinadi. Tasdiqlangan kompaniyalarning logotipli ochiq kompaniya sahifasi ham bor, har bir vakansiyani o‘z Telegram kanaliga joylash mumkin.",
      cvQ: "Nomzodlarning rezyumesini kim ko‘radi?",
      cvA: "Faqat kompaniyangiz a’zolari va vakansiya yopilgandan keyin cheklangan muddat. Keyin ular o‘chiriladi.",
      teamQ: "Hamkasblarim men bilan birga xodim tanlay oladimi?",
      teamA: "Ha. Ularni havola orqali taklif qiling; kompaniyani kim o‘zgartira olishini egalari hal qiladi.",
      telegramQ: "Telegramda ishlaydimi?",
      telegramA:
        "Ha. Har bir yangi nomzod «Saralash» va «Mos emas» tugmalari bor kartochka bo‘lib keladi, xohlasangiz faqat ertalabki xulosa. Vakansiya postini uzating yoki ovozli xabar yuboring, qoralama tayyor bo‘ladi; sizga yuborilgan rezyumeni jo‘natsangiz, nomzod qo‘shiladi. To‘liq rezyume va e’lon qilish saytda.",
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
    body: "Вакансия жойланг ва аризаларни тоза резюме билан бир жойда олинг. Пилот даврида бепул.",
    link: "Иш берувчиларга",
  },
  page: {
    howTitle: "Қандай ишлайди",
    how: {
      postTitle: "Вакансияни жойланг",
      postBody:
        "Ёрдамчига бир неча сўзда айтинг, тайёр постингизни қўйинг ёки қисқа шаклни тўлдиринг. Эълон қилишдан олдин ҳар бир майдонни ўзингиз текширасиз.",
      checkTitle: "Биз текширамиз",
      checkBody:
        "Ҳали тасдиқланмаган компанияларнинг вакансияларини ва шубҳали белгилари бор матнларни иш изловчилар кўришидан олдин одам ўқиб чиқади.",
      arriveTitle: "Аризалар келади",
      arriveBody:
        "Ҳар бир номзод тоза резюме ва хабар билан, ҳаммаси битта рўйхатда. Бошқа жойда юборилган резюмелар ҳам шу рўйхатга тушади ва худди шундай текширилади.",
      inviteTitle: "Суҳбат ўтказинг ва таклиф юборинг",
      inviteBody:
        "Сараланг, сабабини айтиб рад этинг ёки учтагача суҳбат вақтини таклиф қилинг. Лавозим бўйича саволлар билан тайёрланинг, жамоа фикрини йиғинг ва иш таклифини юборинг. Номзод ҳар бир жавобингизни олади.",
    },
    reachTitle: "Кимларга етиб борасиз",
    reachLead:
      "Бу ерда профил тўлдирган иш изловчиларга: кўникмалари, қандай иш ва қаерда излашлари. Вакансия мос келган одамларга боради.",
    reachProfiles: "{count}+ иш изловчининг профили тайёр",
    reachVacancies: "Шу ҳафта иш каналларидан {count}+ вакансия ўқилди",
    reachEarly:
      "Биз пилот босқичидамиз: биринчи иш изловчилар ҳозир профил тўлдирмоқда, вакансиянгиз улар кўрадиган биринчилар орасида бўлади.",
    verifyTitle: "Компаниялар нега текширилади",
    verifyBody:
      "Иш изловчилар сохта вакансияларга жуда тез-тез дуч келади: олдиндан тўлов, карта маълумотлари, «ўқиш учун тўлов». Шунинг учун жамоамиздан бир одам компания рўйхатдан ўтганини ва ҳисоб ҳақиқатан унинг номидан ишлаётганини текширади.",
    verifyPoints: {
      badge: "Текширилган компанияларда «Тасдиқланган иш берувчи» белгиси бор.",
      live: "Уларнинг вакансиялари текширувни кутмасдан эълон қилинади.",
      more: "Улар бир вақтда кўпроқ вакансияни очиқ тута олади.",
    },
    freeTitle: "Пилот даврида бепул",
    freeBody: "Пилот давом этар экан, вакансия жойлаш, аризалар рўйхати ва суҳбатга таклифлар бепул.",
    questionsTitle: "Саволлар",
    questions: {
      whoQ: "Рўйхатдан ўтган компания бўлишим шартми?",
      whoA: "Йўқ. Компаниялар, рекрутинг агентликлари ва якка тартибдаги тадбиркорлар жойлай олади. Текширувсиз ҳар бир вакансияни эълондан олдин одам ўқийди.",
      whereQ: "Вакансияларим қаерда чиқади?",
      whereA:
        "Профили вакансияга мос иш изловчиларнинг танловларида ва улашиш мумкин бўлган ҳаволали саҳифада: Telegramда у карта бўлиб кўринади. Тасдиқланган компанияларнинг логотипли очиқ компания саҳифаси ҳам бор, ҳар бир вакансияни ўз Telegram каналига жойлаш мумкин.",
      cvQ: "Номзодларнинг резюмесини ким кўради?",
      cvA: "Фақат компаниянгиз аъзолари ва вакансия ёпилгандан кейин чекланган муддат. Кейин улар ўчирилади.",
      teamQ: "Ҳамкасбларим мен билан бирга ходим танлай оладими?",
      teamA: "Ҳа. Уларни ҳавола орқали таклиф қилинг; компанияни ким ўзгартира олишини эгалари ҳал қилади.",
      telegramQ: "Telegramда ишлайдими?",
      telegramA:
        "Ҳа. Ҳар бир янги номзод «Саралаш» ва «Мос эмас» тугмалари бор карточка бўлиб келади, хоҳласангиз фақат эрталабки хулоса. Вакансия постини узатинг ёки овозли хабар юборинг, қоралама тайёр бўлади; сизга юборилган резюмени жўнатсангиз, номзод қўшилади. Тўлиқ резюме ва эълон қилиш сайтда.",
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
