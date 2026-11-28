// Ukrainian signer catalogue. English keys are the source; every key is
// translated here, so a signer never falls back to English by accident.
// Legal wording is a starting point only: the install's administrator remains
// responsible for what signers agree to and should have it reviewed.

import type { Message, SignerMessageKey } from "./i18n.ts";

export const uk: Partial<Record<SignerMessageKey, Message>> = {
  "approval.intro":
    "{sender} просить вас переглянути «{title}» і схвалити або відхилити його. Вам не потрібно нічого заповнювати, і нічого вашого до документа не додається.",
  "approval.invitation.subject": "{sender} просить вас схвалити «{title}»",
  "approval.cta": "Переглянути й схвалити або відхилити документ",
  "approval.ctaText": "Перегляньте й схваліть або відхиліть документ тут:",
  "approval.noAccount": "Для схвалення не потрібен обліковий запис {product}.",
  "approval.reminder.auto.subject":
    "Нагадування: {sender} чекає на ваше схвалення «{title}»",
  "approval.reminder.manual.subject": "{sender} нагадує вам схвалити «{title}»",
  "approval.reminder.auto.intro":
    "{sender} досі чекає на ваше схвалення «{title}», надісланого через {product}.",
  "approval.reminder.manual.intro":
    "{sender} нагадує вам схвалити «{title}» через {product}.",
  "approval.done": "Ваше схвалення записано для «{title}».",
  "approval.reject": "Відхилити",
  "approval.approve": "Схвалити",
  "approval.role": "Затверджувач",
  "approval.rejected.title": "Ви відхилили цей документ",
  "approval.rejected.description":
    "Ваше відхилення записано, і відправника повідомлено. Більше нічого робити не потрібно, і це посилання більше не відкриває документ.",
  "approval.finish.description": "Ви схвалюєте «{title}» від {sender}.",
  "approval.finish.title": "Схвалити цей документ?",
  "approval.finish.confirm":
    "Натискаючи «Схвалити», ви підтверджуєте, що переглянули цей документ і схвалюєте його. Ваше схвалення буде записано в журнал аудиту та сертифікат. Ви не ставите підпис на документі.",
  "approval.approving": "Схвалення...",
  "approval.consent.description":
    "{sender} надіслав вам «{title}» для перегляду й схвалення в електронній формі.",
  "approval.consent.title": "Перш ніж схвалити",
  "approval.reject.description":
    "Відправника ({sender}) буде повідомлено про відхилення. Це завершує конверт для всіх і не може бути скасовано.",
  "approval.reject.title": "Відхилити цей документ?",
  "approval.rejecting": "Відхилення...",
  "certificate.signersApprovers": "Підписанти й затверджувачі",
  "certificate.approverNote":
    "Затверджувачі переглянули документ і схвалили або відхилили його. Вони не ставили підпис, і нічого їхнього на документі не відображено.",
  "certificate.approvals": "Схвалення",
  "certificate.approvedBy": "Схвалено {who} о {date}",
  "certificate.rejectedBy": "Відхилено {who} о {date}{reason}",
  "certificate.approvedAt": "Схвалено о {date}",
  "certificate.rejectedAt": "Відхилено о {date}",
  "certificate.approvalWaiting": "Очікує схвалення",
  "certificate.approvalWaitingVoided":
    "Очікувало схвалення, коли конверт було анульовано",
  "certificate.approvalWaitingDeclined":
    "Очікувало схвалення, коли конверт було відхилено",
  "certificate.approvedIp": "Схвалено з IP-адреси {ip}",
  "live.remaining": {
    one: "Залишилося {count} обов’язкове поле",
    few: "Залишилося {count} обов’язкові поля",
    many: "Залишилося {count} обов’язкових полів",
    other: "Залишилося {count} обов’язкового поля",
  },
  "email.voided.signedNote":
    "Процес підписання скасовано, тому документ, який ви підписали, не буде завершено. Більше нічого робити не потрібно.",
  "email.ctaText": "Перегляньте й підпишіть документ тут:",
  "privacy.lastUpdated": "Останнє оновлення: {date}",
  "state.completed.title": "Цей конверт завершено",
  "state.completed.body":
    "Усі підписали цей документ. Більше нічого робити не потрібно.",
  "certificate.title": "Сертифікат завершення SignuDoc",
  "certificate.auditTitle": "Сертифікат аудиту SignuDoc",
  "certificate.id": "Ідентифікатор конверта: {value}",
  "certificate.document": "Назва документа: {value}",
  "certificate.source": "Вихідний PDF: {value}",
  "certificate.sourceHash": "Хеш вихідного документа: {value}",
  "certificate.signedHash": "SHA-256 підписаного документа: {value}",
  "certificate.auditHash": "Відбиток журналу аудиту (SHA-256): {value}",
  "certificate.status": "Статус: {value}",
  "certificate.signers": "Підписанти",
  "certificate.parallel":
    "Підписантів з однаковим номером просили підписати одночасно. Кожен номер починався, коли всі з попереднім номером підписали.",
  "certificate.cc": "Отримувачі копії",
  "certificate.ccNote":
    "Отримали копію завершеного документа. Вони його не підписували.",
  "certificate.events": "Події аудиту",
  "certificate.check": "Як перевірити цей запис",
  "certificate.checkBody":
    "Підписаний документ і цей сертифікат кожен запечатано цифровим підписом. PDF-читач показує печатку як дійсну, лише якщо файл не змінювався після її накладення. Значення SHA-256 вище також можна перевірити на сторінці «Перевірити» цього сайту.",
  "certificate.completed": "Завершено",
  "certificate.declined": "Відхилено",
  "certificate.voided": "Анульовано",
  "certificate.sent": "Надіслано",
  "certificate.draft": "Чернетка",
  "certificate.completedAt": "Завершено о",
  "certificate.declinedAt": "Відхилено о",
  "certificate.voidedAt": "Анульовано о",
  "certificate.recordedAt": "Записано о",
  "certificate.signedAt": "Підписано {date}",
  "certificate.signerDeclinedAt": "Відхилено {date}",
  "certificate.waitingVoided":
    "Очікувало підпису, коли конверт було анульовано",
  "certificate.waitingDeclined":
    "Очікувало підпису, коли конверт було відхилено",
  "certificate.waiting": "Очікує підпису",
  "certificate.notReached": "Не дійшло",
  "certificate.language": "Мова: {language}",
  "certificate.statement": "Заява про згоду: {statement}",
  "certificate.identified": "Ідентифіковано за допомогою: {methods}",
  "certificate.link":
    "володіння надісланим електронною поштою посиланням для підписання",
  "certificate.agreed":
    "Погодився(-лася) використовувати електронні записи й підписи {date}{version}",
  "certificate.version": " (редакція повідомлення {version})",
  "certificate.adopted": "Підпис прийнято за допомогою: {methods}",
  "certificate.ip": "Підписано з IP-адреси {ip}",
  "certificate.qualified": "кваліфікований електронний підпис",
  "certificate.advanced": "удосконалений електронний підпис",
  "certificate.through": " через {provider}",
  "certificate.provider":
    "Підписано за допомогою {level}{provider}{method}; підпис міститься в підписаному PDF",
  "certificate.issuer": ", виданий {issuer}",
  "certificate.serial": ", серійний номер {serial}",
  "certificate.validTo": ", дійсний до {date}",
  "certificate.signingCertificate":
    "Сертифікат підпису: {subject}{issuer}{serial}{validTo}",
  "certificate.timestamp":
    "Підпис містить позначку часу від служби позначок часу",
  "certificate.anotherSite": "інший сайт",
  "certificate.apiKey": " через API-ключ «{key}»",
  "certificate.embedded":
    "посилання для підписання, надане застосунку за адресою {origin}{key} (вбудоване підписання; ідентифікацію підписанта залишено цьому застосунку)",
  "certificate.method.typed": "набраний",
  "certificate.method.drawn": "намальований",
  "certificate.method.uploaded": "завантажений",
  "certificate.auth.access_code": "код доступу від відправника",
  "certificate.auth.account":
    "власний обліковий запис, з адресою електронної пошти та паролем для входу",
  "certificate.auth.email_code":
    "одноразовий код, надісланий електронною поштою",
  "certificate.reauth":
    "адреса електронної пошти та пароль, введені повторно для підписання",
  "error.completeRequired": "Заповніть усі обов’язкові поля перед завершенням.",
  "error.credentials.identityNotConfirmed":
    "Ваш обліковий запис зараз не може підписати цей документ: адміністратор має підтвердити вашу особу, а вашу адресу електронної пошти — підтвердити. Зверніться до відправника або адміністратора.",
  "error.credentials.locked":
    "Цей обліковий запис заблоковано для підписання після {attempts} неправильних паролів. Попросіть адміністратора розблокувати його.",
  "error.credentials.wrongMany": {
    one: "Ця адреса електронної пошти або пароль неправильні. Залишилася {count} спроба до блокування облікового запису для підписання.",
    few: "Ця адреса електронної пошти або пароль неправильні. Залишилося {count} спроби до блокування облікового запису для підписання.",
    many: "Ця адреса електронної пошти або пароль неправильні. Залишилося {count} спроб до блокування облікового запису для підписання.",
    other:
      "Ця адреса електронної пошти або пароль неправильні. Залишилося {count} спроби до блокування облікового запису для підписання.",
  },
  "error.credentials.wrongOne":
    "Ця адреса електронної пошти або пароль неправильні. Залишилася {count} спроба до блокування облікового запису для підписання.",
  "error.disclosureChanged":
    "Повідомлення про розкриття змінилося. Перезавантажте сторінку, щоб прочитати поточне.",
  "error.documentChanged":
    "Документ змінився, поки ви підписували. Відкрийте посилання для підписання знову.",
  "error.drawnEmpty": "Дані зображення намальованого підпису порожні.",
  "error.drawnMustBePng":
    "Намальовані підписи потрібно надсилати як зображення PNG.",
  "error.drawnTooLarge": "Дані зображення намальованого підпису завеликі.",
  "error.dropdownEntry":
    "Виберіть один із наведених варіантів у кожному списку.",
  "error.envelopeChangedWhileDeclining":
    "Конверт змінився, поки ви відхиляли. Відкрийте посилання для підписання знову.",
  "error.fieldOnce": "Кожне поле можна надіслати лише один раз.",
  "error.fieldSaveFailed": "Не вдалося зберегти одне або кілька значень полів.",
  "error.finalizeFailed": "Не вдалося завершити цей завершений конверт.",
  "error.linkInactive": "Це посилання для підписання більше не активне.",
  "error.needConsent":
    "Погодьтеся на використання електронних записів і підписів перед підписанням.",
  "error.nextSignerActivate":
    "Не вдалося активувати наступного підписанта цього конверта.",
  "error.noCodeNeeded": "Для цього посилання код не потрібен.",
  "error.noFieldsAssigned":
    "Цьому підписанту не призначено жодного поля для підписання.",
  "error.notProviderSigned":
    "Цей документ не підписано через постачальника послуг підписання.",
  "error.numberEntry": "Введіть число, наприклад 1250 або 12.5.",
  "error.part11NoAccount":
    "Цей документ надіслано для підписів за Part 11, але для вас немає облікового запису чи значення підпису. Попросіть відправника надіслати його знову.",
  "error.providerRequired":
    "Цей документ підписується сертифікатом на ваше ім’я. Продовжте на сторінці підписання.",
  "error.radioTooMany":
    "Виберіть лише один варіант у кожній групі перемикачів.",
  "error.sessionEnded": "Цей сеанс підписання завершено.",
  "error.sourceMissing":
    "Не вдалося знайти вихідний документ для цього конверта.",
  "error.codeExpired": "Термін дії цього коду минув. Надішліть новий.",
  "error.codeWrong": "Цей код неправильний.",
  "error.checkNotNeeded": "Ця перевірка не потрібна.",
  "error.enterCredentials":
    "Введіть адресу електронної пошти та пароль, щоб підписати.",
  "field.canvas.checkbox": "Прапорець",
  "field.canvas.date": "Дата",
  "field.canvas.dropdown": "Вибрати",
  "field.canvas.fallback": "Поле",
  "field.canvas.initials": "Ініціал",
  "field.canvas.name": "Ім’я",
  "field.canvas.number": "Число",
  "field.canvas.radio": "Варіант",
  "field.canvas.signature": "Підпис",
  "field.canvas.text": "Текст",
  "field.label.checkbox": "Прапорець",
  "field.label.date": "Дата",
  "field.label.dropdown": "Виберіть один",
  "field.label.fallback": "Поле",
  "field.label.initials": "Ваші ініціали тут",
  "field.label.name": "Ім’я",
  "field.label.number": "Введіть число",
  "field.label.radio": "Варіант",
  "field.label.signature": "Підпишіть тут",
  "field.label.text": "Введіть текст",
  "field.noun.initials": "ініціали",
  "field.noun.signature": "підпис",
  "field.summary.checkbox": "Прапорець",
  "field.summary.date": "Дата",
  "field.summary.dropdown": "Список",
  "field.summary.fallback": "Поле",
  "field.summary.initials": "Ініціали",
  "field.summary.name": "Ім’я",
  "field.summary.number": "Число",
  "field.summary.radio": "Вибір",
  "field.summary.signature": "Підпис",
  "field.summary.text": "Текстове поле",
  "consentDialog.agree": "Погодитися й продовжити",
  "consentDialog.checkboxAria":
    "Я погоджуюся на використання електронних записів і підписів",
  "consentDialog.description":
    "{sender} надіслав вам «{title}» для підписання в електронній формі.",
  "consentDialog.saveError": "Зараз не вдалося зберегти вашу згоду.",
  "consentDialog.title": "Перш ніж підписати",
  "declineDialog.cancel": "Скасувати",
  "declineDialog.declineToSign": "Відмовитися від підписання",
  "declineDialog.declining": "Відхилення...",
  "declineDialog.description":
    "Відправника ({sender}) буде повідомлено про вашу відмову. Це не можна скасувати.",
  "declineDialog.reason": "Причина (необов’язково)",
  "declineDialog.reasonPlaceholder":
    "Спершу хотів(-ла) б обговорити деякі умови...",
  "declineDialog.title": "Відмовитися від підписання?",
  "disclosure.contactAt": "{sender}, {contact}",
  "disclosure.consent":
    "Я прочитав(-ла) наведене вище повідомлення, можу відкривати й зберігати PDF-файли на цьому пристрої та погоджуюся на використання електронних записів і підписів для цього документа.",
  "disclosure.covers.heading": "На що поширюється ця згода",
  "disclosure.covers.text":
    "На цей документ і повідомлення про нього, які надсилаються вам через цей сайт.",
  "disclosure.needs.heading": "Що вам потрібно",
  "disclosure.needs.text":
    "Сучасний веббраузер і пристрій, який може відкривати та зберігати PDF-файли. Ви отримаєте підписаний документ електронною поштою, тому підтримуйте свою адресу електронної пошти актуальною у відправника. Завантажте й збережіть підписану копію: це ваш запис.",
  "disclosure.paper.heading": "Ви можете вибрати паперовий варіант",
  "disclosure.paper.text":
    "Ви не зобов’язані погоджуватися. Щоб підписати на папері або попросити паперову копію будь-якого документа після підписання, зверніться до {contact}. Паперова копія безкоштовна, якщо {sender} не повідомить вам інше до вашого запиту.",
  "disclosure.using.heading": "Використання електронних записів і підписів",
  "disclosure.using.text":
    "{sender} просить вас отримати цей документ і підписати його електронно, а не на папері. Якщо ви погоджуєтеся, ваш електронний підпис має таку саму силу, як власноручний, а документи, отримані в такий спосіб, вважаються врученими вам у письмовій формі.",
  "disclosure.withdraw.heading": "Відкликання вашої згоди",
  "disclosure.withdraw.text":
    "Ви можете відкликати цю згоду в будь-який час до підписання, відмовившись або повідомивши {contact}. Відкликання не скасовує підпис, який ви вже поставили.",
  "done.closeTab": "Можете закрити цю вкладку.",
  "download.expired.title": "Термін дії цього посилання для завантаження минув",
  "download.expired.description":
    "Посилання для завантаження діють обмежений час. Ви можете надіслати нові на адресу електронної пошти, на яку надсилався цей документ.",
  "download.renew.error": "Зараз не вдалося надіслати нові посилання.",
  "download.renew.sent": "Нові посилання вже прямують на {email}.",
  "download.renew.sending": "Надсилання...",
  "download.renew.button": "Надіслати мені нові посилання для завантаження",
  "state.embedExpired":
    "Попросіть застосунок, яким ви користуєтеся, надіслати нове посилання для підписання.",
  "done.emailComing":
    "Ви отримаєте електронний лист із підписаним документом, коли всі сторони підпишуть.",
  "done.fallbackTitle": "цей документ",
  "done.recorded": "Ваш підпис записано для «{title}».",
  "done.title": "Усе готово.",
  "email.code.line": "Ваш код для відкриття «{title}» у {product}:",
  "email.code.subject": "Ваш код для «{title}»",
  "email.code.valid":
    "Він діє {minutes} хвилин. Якщо ви щойно не відкривали посилання для підписання, проігноруйте цей лист.",
  "email.completion.attached":
    "Завершений документ і його сертифікат додано. Збережіть їх: це ваша копія угоди.",
  "email.completion.copyLine": "{sender} попросив надіслати вам копію.",
  "email.completion.fromSender":
    "«{title}» від {sender} повністю підписано в {product}.",
  "email.completion.linksHeading":
    "Посилання для завантаження (доступні {days} днів; для простроченого посилання можна надіслати нове):",
  "email.completion.linksNote":
    "Посилання для завантаження доступні {days} днів. Для простроченого посилання можна надіслати нове.",
  "email.completion.ready": "Завершений документ і його сертифікат готові.",
  "email.completion.subject": "«{title}» повністю підписано",
  "email.cta": "Переглянути й підписати документ",
  "email.deadlineLine": "Термін дії цього запиту спливає {date}.",
  "email.downloadCertificate": "Завантажити сертифікат",
  "email.downloadRedactedCertificate":
    "Завантажити сертифікат із прихованими даними",
  "email.downloadSigned": "Завантажити підписаний PDF",
  "email.footer.contact": "Контакти",
  "email.footer.privacyNotice": "Повідомлення про конфіденційність",
  "email.footer.privacyPolicy": "Політика конфіденційності",
  "email.footer.questions": "Питання? Звертайтеся до {address}.",
  "email.footer.sentByOrg": "Надіслано {organization} за допомогою {product}.",
  "email.footer.sentByProduct": "Надіслано за допомогою {product}.",
  "email.footer.terms": "Умови надання послуг",
  "email.greeting": "Вітаємо, {name}!",
  "email.invitation.sent": "{sender} надіслав вам «{title}» через {product}.",
  "email.invitation.subject": "{sender} просить ваш підпис на «{title}»",
  "email.newestLink":
    "Якщо ви отримали новіше запрошення або нагадування з посиланням, використовуйте найновіше.",
  "email.noAccount": "Для підписання не потрібен обліковий запис {product}.",
  "email.reminder.auto.intro":
    "{sender} досі чекає на ваш підпис «{title}», надісланого через {product}.",
  "email.reminder.auto.subject":
    "Нагадування: {sender} чекає на ваш підпис «{title}»",
  "email.reminder.manual.intro":
    "{sender} нагадує вам підписати «{title}» через {product}.",
  "email.reminder.manual.subject": "{sender} нагадує вам підписати «{title}»",
  "email.renewal.keep": "Завантажте й збережіть файли: це ваша копія запису.",
  "email.renewal.line":
    "Ось нові посилання для завантаження «{title}» у {product}. Вони діють {days} днів.",
  "email.renewal.subject": "Нові посилання для завантаження «{title}»",
  "email.text.certificateLabel": "Сертифікат",
  "email.text.redactedCertificateLabel": "Сертифікат із прихованими даними",
  "email.text.signedPdfLabel": "Підписаний PDF",
  "email.voided.body": "{sender} анулював «{title}» у {product}.",
  "email.voided.note":
    "Процес підписання скасовано. Більше нічого робити не потрібно.",
  "email.voided.subject": "«{title}» анульовано {sender}",
  "finishDialog.advanced":
    "Цей документ вимагає удосконаленого електронного підпису, створеного сертифікатом на ваше ім’я.",
  "finishDialog.back": "Назад",
  "finishDialog.confirmMeaning":
    "Я підтверджую це значення. Моє ім’я, дата й час та це значення будуть надруковані разом із моїм підписом.",
  "finishDialog.confirmMeaningAria": "Я підтверджую значення свого підпису",
  "finishDialog.continueToProvider": "Перейти до {provider}",
  "finishDialog.description": "Ви підписуєте «{title}» від {sender}.",
  "finishDialog.emailAddress": "Адреса електронної пошти",
  "finishDialog.enterCredentials":
    "Введіть адресу електронної пошти та пароль свого облікового запису, щоб підписати.",
  "finishDialog.finishing": "Завершення...",
  "finishDialog.finishSigning": "Завершити підписання",
  "finishDialog.meaningOfSignature": "Значення вашого підпису",
  "finishDialog.password": "Пароль",
  "finishDialog.plainConfirm":
    "Натискаючи «Завершити», ви підтверджуєте, що ваш електронний підпис має бути обов’язковим для цього документа.",
  "finishDialog.preparing": "Підготовка...",
  "finishDialog.providerSteps":
    "Далі {provider} попросить вас підтвердити свою особу й схвалити підпис. Коли все буде готово, ви повернетеся сюди. Продовжуючи, ви підтверджуєте, що ваш підпис має бути обов’язковим для цього документа.",
  "finishDialog.qualified":
    "Цей документ вимагає кваліфікованого електронного підпису, створеного сертифікатом на ваше ім’я.",
  "finishDialog.title": "Завершити підписання?",
  "footer.eSignatures": "Електронні підписи",
  "footer.eSignaturesLong": "Для чого це",
  "footer.poweredBy": "Працює на {name}",
  "footer.privacy": "Конфіденційність",
  "footer.privacyLong": "Політика конфіденційності",
  "footer.privacyNotice": "Повідомлення про конфіденційність",
  "footer.terms": "Умови",
  "footer.termsLong": "Умови надання послуг",
  "live.allComplete": "Усі обов’язкові поля заповнено",
  "live.assignedFields": "Призначені поля",
  "live.canvasClearedMany": {
    one: "Полотно очищено {count} раз",
    few: "Полотно очищено {count} рази",
    many: "Полотно очищено {count} разів",
    other: "Полотно очищено {count} разу",
  },
  "live.canvasClearedOne": "Полотно очищено один раз",
  "live.checked": "Позначено",
  "live.chooseOne": "Виберіть один",
  "live.currentSigner": "Поточний підписант",
  "live.currentSignerView": "Перегляд поточного підписанта",
  "live.defaultDeclineError":
    "Зараз не вдалося записати вашу відмову. Перезавантажте сторінку або попросіть у відправника нове посилання для підписання.",
  "live.defaultSubmitError":
    "Зараз не вдалося завершити підписання. Перезавантажте сторінку або попросіть у відправника нове посилання для підписання.",
  "live.decline": "Відхилити",
  "live.declineConfirm.description":
    "Вашу відмову записано. Більше нічого робити не потрібно, і це посилання більше не відкриває документ.",
  "live.declineConfirm.title": "Ви відмовилися підписувати",
  "live.documentPage": "Сторінка документа",
  "live.downloadPdf": "Завантажити PDF",
  "live.enterANumber": "Введіть число",
  "live.enterText": "Введіть текст",
  "live.fieldOnPage": "{label} · Сторінка {page}",
  "live.finish": "Завершити",
  "live.fromSender": "Від {sender}",
  "live.lockedFieldsNote":
    "Значення попередніх підписантів залишаються видимими, але заблокованими. Взаємодіяти можна лише з призначеними вам полями.",
  "live.lockedValues": "Заблоковані значення видно",
  "live.manyRemaining": {
    one: "Залишилося {count} обов’язкове поле",
    few: "Залишилося {count} обов’язкові поля",
    many: "Залишилося {count} обов’язкових полів",
    other: "Залишилося {count} обов’язкового поля",
  },
  "live.noAnswer": "Немає відповіді",
  "live.noFieldsBody":
    "Переходьте між сторінками, щоб переглянути призначені вам поля та заповнені значення попередніх підписантів.",
  "live.noFieldsTitle": "На цій сторінці немає полів підписанта",
  "live.notANumber": "Не число",
  "live.numberWarning":
    "Поле числа, позначене червоним, не містить числа. {message}",
  "live.oneRemaining": "Залишилося {count} обов’язкове поле",
  "live.optional": "Необов’язково",
  "live.pageOf": "Сторінка {page} з {count}",
  "live.previousPage": "Попередня сторінка",
  "live.nextPage": "Наступна сторінка",
  "live.readyToFinish": "Готово до завершення",
  "live.tapToSign": "Торкніться, щоб підписати",
  "live.toolbar.manyRemaining": {
    one: "Залишилося {count} обов’язкове",
    few: "Залишилося {count} обов’язкові",
    many: "Залишилося {count} обов’язкових",
    other: "Залишилося {count} обов’язкового",
  },
  "live.unchecked": "Не позначено",
  "meaning.approval.label": "Схвалення",
  "meaning.approval.statement": "Я схвалюю цей документ.",
  "meaning.authorship.label": "Авторство",
  "meaning.authorship.statement": "Я є автором цього документа.",
  "meaning.responsibility.label": "Відповідальність",
  "meaning.responsibility.statement":
    "Я беру відповідальність за цей документ.",
  "meaning.review.label": "Розгляд",
  "meaning.review.statement": "Я розглянув(-ла) цей документ.",
  "modal.addInitials": "Додайте свої ініціали",
  "modal.addSignature": "Додайте свій підпис",
  "modal.applyInitials": "Застосувати ініціали",
  "modal.applySignature": "Застосувати підпис",
  "modal.canvasAria": "Полотно для малювання підпису",
  "modal.cancel": "Скасувати",
  "modal.clear": "Очистити",
  "modal.completedAlt": "{signer} заповнив(-ла) {fieldType}",
  "modal.description":
    "Підписуючи, ви погоджуєтеся, що цей електронний підпис є юридичним еквівалентом вашого власноручного підпису.",
  "modal.drawnInitials": "Намальовані ініціали",
  "modal.drawnSignature": "Намальований підпис",
  "modal.drawPrompt": "Малюйте мишею або пальцем",
  "modal.drawTab": "Намалювати",
  "modal.initialsPreviewAlt": "Попередній перегляд ініціалів",
  "modal.rendered": "Відображено в стилі підпису",
  "modal.signaturePreviewAlt": "Попередній перегляд підпису",
  "modal.typeInitials": "Введіть ініціали",
  "modal.typeInitialsPlaceholder": "Введіть свої ініціали",
  "modal.typeSignature": "Введіть підпис",
  "modal.typeSignaturePlaceholder": "Введіть свій підпис",
  "modal.typeTab": "Ввести",
  "pills.complete": "Завершено",
  "pills.fixThis": "Виправте це",
  "pills.required": "Обов’язково",
  "privacy.basis.body":
    "Щоб дозволити вам переглянути й підписати документ, доставити копії та зберегти докази того, хто що й коли підписав. Підставою є вжиття заходів для укладення чи виконання договору, стороною якого ви є (стаття 6(1)(b) GDPR), законний інтерес організації довести угоду (стаття 6(1)(f)) та будь-який юридичний обов’язок зберігати записи (стаття 6(1)(c)).",
  "privacy.basis.heading": "Чому та на якій підставі",
  "privacy.collected.emails":
    "Записи про електронні листи, надіслані вам щодо документа.",
  "privacy.collected.entries":
    "Те, що ви вводите: ваш підпис або ініціали (набрані чи намальовані), дати, текст і прапорці або причина відмови.",
  "privacy.collected.evidence":
    "Докази підписання: коли ви відкрили, погодилися й підписали, ваша IP-адреса, опис вашого браузера та перевірки, які ви пройшли (наприклад, код електронною поштою).",
  "privacy.collected.heading": "Що збирається",
  "privacy.collected.name":
    "Ваше ім’я та адреса електронної пошти, надані відправником.",
  "privacy.description":
    "Як використовується ваша інформація, коли ви підписуєте документ тут.",
  "privacy.fallbackOrganization": "Організація, яка керує цим сайтом",
  "privacy.intro":
    "{organization} використовує цей сайт для надсилання документів на електронний підпис. У цьому повідомленні пояснюється, яка інформація про вас збирається під час підписання, чому та що ви можете з цим зробити.",
  "privacy.recipients.body":
    "Інші сторони документа бачать ваше ім’я, адресу електронної пошти та підпис. Сервіси, які забезпечують роботу цього сайту, обробляють її для {organization}: постачальник хостингу (Vercel), постачальник бази даних (наприклад, Neon), файлове сховище (Vercel Blob) і постачальник електронної пошти (Resend). Деякі з них розташовані в Сполучених Штатах; якщо інформація виходить за межі Європейського економічного простору, вона захищена рамками конфіденційності даних ЄС–США або стандартними договірними положеннями.",
  "privacy.recipients.heading": "Хто ще її обробляє",
  "privacy.responsible.body":
    "{organization} відповідає за вашу інформацію («контролер»).",
  "privacy.responsible.contactLead": "Зв’яжіться з ними за адресою",
  "privacy.responsible.contactTail": ".",
  "privacy.responsible.heading": "Хто відповідальний",
  "privacy.responsible.noContact":
    "Зв’яжіться з ними через особу, яка надіслала вам документ.",
  "privacy.retention.days":
    "Завершені документи та їхні журнали аудиту видаляються через {days} днів після завершення.",
  "privacy.retention.drafts":
    "Ненадіслані чернетки видаляються через {days} днів без змін.",
  "privacy.retention.heading": "Як довго зберігається",
  "privacy.retention.untilDeleted":
    "Завершені документи та їхні журнали аудиту зберігаються, доки організація їх не видалить, оскільки вони є доказами угоди, і багато з них за законом потрібно зберігати роками.",
  "privacy.rights.body":
    "Ви можете попросити {organization} надати копію вашої інформації, виправити її, обмежити її використання або заперечити проти нього чи видалити її. Підписаний запис може зберігатися попри запит про видалення, поки він потрібен як доказ або за законом (стаття 17(3) GDPR). Ви також можете подати скаргу до органу захисту даних за місцем проживання чи роботи.",
  "privacy.rights.heading": "Ваші права",
  "privacy.title": "Повідомлення про конфіденційність для підписантів",
  "providerProblem.cancelled":
    "Ви не завершили підписання в {provider}. Нічого не підписано, тому можете спробувати знову.",
  "providerProblem.expired":
    "Ваш попередній сеанс підписання завершився, не дійшовши до кінця. Нічого не підписано, тому можете спробувати знову.",
  "providerProblem.failed":
    "{provider} не зміг завершити ваш підпис. Нічого не підписано. Спробуйте ще раз або попросіть допомоги у відправника.",
  "providerProblem.name":
    "Сертифікат, яким ви підписали в {provider}, видано не на те ім’я, на яке надіслано цей документ. Нічого не підписано. Якщо ім’я неправильне, попросіть відправника надіслати документ знову на ім’я, вказане у вашому сертифікаті.",
  "state.alreadySigned.description":
    "Ви вже підписали або схвалили цей документ. Більше нічого робити не потрібно.",
  "state.alreadySigned.title": "Ви вже завершили",
  "state.declined.description":
    "Підписант відмовився або затверджувач відхилив цей документ. Більше нічого робити не потрібно.",
  "state.declined.title": "Цей конверт відхилено",
  "state.error.description":
    "Зараз не вдалося завантажити цей документ. Перезавантажте сторінку або попросіть у відправника нове посилання для підписання.",
  "state.error.title": "Щось пішло не так. Спробуйте ще раз.",
  "state.expired.description":
    "Попросіть у відправника нове посилання для підписання.",
  "state.expired.title": "Термін дії цього посилання минув",
  "state.voided.description":
    "Відправник скасував цей документ. Більше нічого робити не потрібно.",
  "state.voided.title": "Цей конверт анульовано",
  "verify.accessCodeHelper":
    "Відправник надав вам цей код окремо, наприклад телефоном.",
  "verify.accessCodeLabel": "Код доступу",
  "verify.accountHelper":
    "Цей документ підписується вашим власним обліковим записом тут. Введіть пароль, з яким ви входите.",
  "verify.accountLabel": "Пароль",
  "verify.checkError": "Зараз не вдалося перевірити код.",
  "verify.tooMany":
    "Забагато спроб. Зачекайте перед повторною спробою або попросіть допомоги у відправника.",
  "verify.unavailable":
    "Це посилання для підписання більше недоступне. Попросіть у відправника нове посилання.",
  "verify.accountError":
    "Не вдалося підтвердити вашу особу. Перевірте адресу електронної пошти та пароль або зверніться до відправника.",
  "verify.cooldown":
    "Код уже надіслано на {email} менше хвилини тому, тому нового листа не надіслано. Використайте той код або надішліть новий, коли завершиться відлік на кнопці.",
  "verify.resendReady":
    "Код надіслано на {email}. Якщо він не надійшов, зараз можна надіслати новий.",
  "verify.resendWait": "Надіслати новий код через {seconds} с",
  "verify.codeSent": "Код надіслано на {email}.",
  "verify.continue": "Продовжити",
  "verify.emailAddress": "Адреса електронної пошти",
  "verify.emailCodeHelper":
    "Ми надсилаємо 6-значний код на адресу, на яку надсилався цей документ.",
  "verify.emailCodeLabel": "Код з вашої електронної пошти",
  "verify.emailHelper": "Адреса, на яку надсилався цей документ ({email}).",
  "verify.emailMeCode": "Надіслати мені код електронною поштою",
  "verify.intro":
    "{sender} попросив перевірити вас, перш ніж ви відкриєте «{title}».",
  "verify.sendError": "Зараз не вдалося надіслати код.",
  "verify.sendNewCode": "Надіслати новий код",
  "verify.step": "Крок {step} з {total}.",
  "verify.title": "Підтвердьте, що це ви",
};
