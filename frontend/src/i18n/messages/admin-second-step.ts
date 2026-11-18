/**
 * Admin second step (LAUNCH_PLAN.md L3). App names arrive as `{apps}` and the server command is shown as code by
 * the screen, so every language keeps them in Latin letters.
 */
export const adminSecondStepEn = {
  ssSetupTitle: "Protect the admin console",
  ssSetupLead:
    "Admin accounts need a second step: a 6-digit code from an authenticator app such as {apps}. Setting it up takes a minute; after that the code is asked once each time you sign in.",
  ssStart: "Set up the authenticator app",
  ssScanTitle: "Scan this code with the app",
  ssScanLead: "No camera? Choose “Enter a setup key” in the app and type this key:",
  ssQr: "QR code for the authenticator app",
  ssCodeLabel: "6-digit code from the app",
  ssConfirm: "Confirm",
  ssBackupTitle: "Save your backup codes",
  ssBackupLead:
    "If your phone is lost, each of these codes opens the admin console once. Keep them somewhere safe, away from this computer. They are shown only now.",
  ssCopy: "Copy the codes",
  ssCopied: "Copied",
  ssSaved: "I saved them",
  ssVerifyTitle: "Enter the code from your authenticator app",
  ssVerifyLead: "The admin console asks for it once each time you sign in.",
  ssUseBackup: "Use a backup code instead",
  ssUseApp: "Use the authenticator app",
  ssBackupLabel: "Backup code",
  ssContinue: "Continue",
  ssBackupLeft: "Backup codes left: {count}. When they run low, reset the app with the server command and set it up again.",
  ssLost: "Lost the phone and the backup codes? Run this on the server with your email; then sign in and set the app up again:",
  ssBackupWrong: "That backup code isn’t right or was already used.",
  ss_error_invalid_code: "That code isn’t right. Use the current code from the app; it changes every 30 seconds.",
  ss_error_too_many_attempts: "Too many wrong codes. Try again in 15 minutes.",
  ssSignInAgainLead:
    "To keep someone with an old copy of your session from doing this, the setup needs a fresh sign-in. Sign in again and you will come straight back here.",
  ssSignInAgain: "Sign in again",
  ss_error_sign_in_again: "For safety, the setup needs a fresh sign-in. Sign in again and start it once more.",
  ss_error_already_enabled: "The authenticator app is already set up. Reload the page.",
  ss_error_not_started: "Start the setup again.",
} as const;

type Messages = Record<keyof typeof adminSecondStepEn, string>;

export const adminSecondStepRu: Messages = {
  ssSetupTitle: "Защитите админку",
  ssSetupLead:
    "Аккаунтам администраторов нужен второй шаг: 6-значный код из приложения-аутентификатора, например {apps}. Настройка займёт минуту; потом код спрашивается один раз при каждом входе.",
  ssStart: "Настроить приложение",
  ssScanTitle: "Отсканируйте этот код в приложении",
  ssScanLead: "Нет камеры? Выберите в приложении «Ввести ключ настройки» и введите этот ключ:",
  ssQr: "QR-код для приложения-аутентификатора",
  ssCodeLabel: "6-значный код из приложения",
  ssConfirm: "Подтвердить",
  ssBackupTitle: "Сохраните резервные коды",
  ssBackupLead:
    "Если телефон потеряется, каждый из этих кодов один раз откроет админку. Храните их в надёжном месте, не на этом компьютере. Они показываются только сейчас.",
  ssCopy: "Скопировать коды",
  ssCopied: "Скопировано",
  ssSaved: "Коды сохранены",
  ssVerifyTitle: "Введите код из приложения-аутентификатора",
  ssVerifyLead: "Админка спрашивает его один раз при каждом входе.",
  ssUseBackup: "Ввести резервный код",
  ssUseApp: "Ввести код из приложения",
  ssBackupLabel: "Резервный код",
  ssContinue: "Продолжить",
  ssBackupLeft: "Осталось резервных кодов: {count}. Когда их станет мало, сбросьте приложение командой на сервере и настройте заново.",
  ssLost:
    "Потеряли телефон и резервные коды? Выполните на сервере эту команду со своим email, затем войдите и настройте приложение заново:",
  ssBackupWrong: "Резервный код неверный или уже использован.",
  ss_error_invalid_code: "Код неверный. Введите текущий код из приложения: он меняется каждые 30 секунд.",
  ss_error_too_many_attempts: "Слишком много неверных кодов. Попробуйте через 15 минут.",
  ssSignInAgainLead:
    "Чтобы этого не сделал тот, у кого есть старая копия вашей сессии, для настройки нужен свежий вход. Войдите снова — и сразу вернётесь сюда.",
  ssSignInAgain: "Войти снова",
  ss_error_sign_in_again: "Для безопасности настройке нужен свежий вход. Войдите снова и начните ещё раз.",
  ss_error_already_enabled: "Приложение уже настроено. Обновите страницу.",
  ss_error_not_started: "Начните настройку заново.",
};

export const adminSecondStepUzLatn: Messages = {
  ssSetupTitle: "Admin panelni himoyalang",
  ssSetupLead:
    "Admin hisoblariga ikkinchi qadam kerak: autentifikator ilovasidagi 6 xonali kod, masalan {apps}. Sozlash bir daqiqa oladi; keyin kod har safar kirganingizda bir marta so‘raladi.",
  ssStart: "Ilovani sozlash",
  ssScanTitle: "Bu kodni ilovada skanerlang",
  ssScanLead: "Kamera yo‘qmi? Ilovada «Sozlash kalitini kiritish»ni tanlang va shu kalitni yozing:",
  ssQr: "Autentifikator ilovasi uchun QR kod",
  ssCodeLabel: "Ilovadagi 6 xonali kod",
  ssConfirm: "Tasdiqlash",
  ssBackupTitle: "Zaxira kodlarni saqlang",
  ssBackupLead:
    "Telefon yo‘qolsa, bu kodlarning har biri admin panelni bir marta ochadi. Ularni xavfsiz joyda, bu kompyuterdan alohida saqlang. Ular faqat hozir ko‘rsatiladi.",
  ssCopy: "Kodlarni nusxalash",
  ssCopied: "Nusxalandi",
  ssSaved: "Saqlab qo‘ydim",
  ssVerifyTitle: "Autentifikator ilovasidagi kodni kiriting",
  ssVerifyLead: "Admin panel uni har safar kirganingizda bir marta so‘raydi.",
  ssUseBackup: "Zaxira kod kiritish",
  ssUseApp: "Ilovadagi kodni kiritish",
  ssBackupLabel: "Zaxira kod",
  ssContinue: "Davom etish",
  ssBackupLeft: "Qolgan zaxira kodlar: {count}. Kam qolganda ilovani serverdagi buyruq bilan o‘chirib, qayta sozlang.",
  ssLost: "Telefon ham, zaxira kodlar ham yo‘qoldimi? Serverda shu buyruqni emailingiz bilan bajaring, so‘ng kirib, ilovani qayta sozlang:",
  ssBackupWrong: "Zaxira kod noto‘g‘ri yoki allaqachon ishlatilgan.",
  ss_error_invalid_code: "Kod noto‘g‘ri. Ilovadagi joriy kodni kiriting: u har 30 soniyada o‘zgaradi.",
  ss_error_too_many_attempts: "Noto‘g‘ri kod juda ko‘p kiritildi. 15 daqiqadan keyin urinib ko‘ring.",
  ssSignInAgainLead:
    "Sessiyangizning eski nusxasi bor odam buni qila olmasligi uchun sozlashga yangi kirish kerak. Qaytadan kiring — shu yerga qaytasiz.",
  ssSignInAgain: "Qaytadan kirish",
  ss_error_sign_in_again: "Xavfsizlik uchun sozlashga yangi kirish kerak. Qaytadan kiring va yana boshlang.",
  ss_error_already_enabled: "Ilova allaqachon sozlangan. Sahifani yangilang.",
  ss_error_not_started: "Sozlashni qaytadan boshlang.",
};

/** Written by hand: the admin catalog's automatic transliteration would spell QR and “kompyuter” wrongly. */
export const adminSecondStepUzCyrl: Messages = {
  ssSetupTitle: "Админ панелни ҳимояланг",
  ssSetupLead:
    "Админ ҳисобларига иккинчи қадам керак: аутентификатор иловасидаги 6 хонали код, масалан {apps}. Созлаш бир дақиқа олади; кейин код ҳар сафар кирганингизда бир марта сўралади.",
  ssStart: "Иловани созлаш",
  ssScanTitle: "Бу кодни иловада сканерланг",
  ssScanLead: "Камера йўқми? Иловада «Созлаш калитини киритиш»ни танланг ва шу калитни ёзинг:",
  ssQr: "Аутентификатор иловаси учун QR код",
  ssCodeLabel: "Иловадаги 6 хонали код",
  ssConfirm: "Тасдиқлаш",
  ssBackupTitle: "Захира кодларни сақланг",
  ssBackupLead:
    "Телефон йўқолса, бу кодларнинг ҳар бири админ панелни бир марта очади. Уларни хавфсиз жойда, бу компьютердан алоҳида сақланг. Улар фақат ҳозир кўрсатилади.",
  ssCopy: "Кодларни нусхалаш",
  ssCopied: "Нусхаланди",
  ssSaved: "Сақлаб қўйдим",
  ssVerifyTitle: "Аутентификатор иловасидаги кодни киритинг",
  ssVerifyLead: "Админ панел уни ҳар сафар кирганингизда бир марта сўрайди.",
  ssUseBackup: "Захира код киритиш",
  ssUseApp: "Иловадаги кодни киритиш",
  ssBackupLabel: "Захира код",
  ssContinue: "Давом этиш",
  ssBackupLeft: "Қолган захира кодлар: {count}. Кам қолганда иловани сервердаги буйруқ билан ўчириб, қайта созланг.",
  ssLost:
    "Телефон ҳам, захира кодлар ҳам йўқолдими? Серверда шу буйруқни электрон почтангиз билан бажаринг, сўнг кириб, иловани қайта созланг:",
  ssBackupWrong: "Захира код нотўғри ёки аллақачон ишлатилган.",
  ss_error_invalid_code: "Код нотўғри. Иловадаги жорий кодни киритинг: у ҳар 30 сонияда ўзгаради.",
  ss_error_too_many_attempts: "Нотўғри код жуда кўп киритилди. 15 дақиқадан кейин уриниб кўринг.",
  ssSignInAgainLead:
    "Сессиянгизнинг эски нусхаси бор одам буни қила олмаслиги учун созлашга янги кириш керак. Қайтадан киринг — шу ерга қайтасиз.",
  ssSignInAgain: "Қайтадан кириш",
  ss_error_sign_in_again: "Хавфсизлик учун созлашга янги кириш керак. Қайтадан киринг ва яна бошланг.",
  ss_error_already_enabled: "Илова аллақачон созланган. Саҳифани янгиланг.",
  ss_error_not_started: "Созлашни қайтадан бошланг.",
};
