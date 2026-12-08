import { signal } from '@preact/signals'
import type { Lang } from './types'
import { store } from './util'

const ar = {
  dir: 'rtl',
  // common
  loading: 'جارٍ التحميل…', retry: 'إعادة المحاولة', save: 'حفظ', saved: 'تم الحفظ', cancel: 'إلغاء', close: 'إغلاق',
  back: 'رجوع', yes: 'نعم', no: 'لا', min: 'د', minutes: 'دقيقة', any: 'أي حلاق', today: 'اليوم', tomorrow: 'غداً',
  closed: 'مغلق', open: 'مفتوح', install: 'تثبيت التطبيق', delete: 'حذف', add: 'إضافة', edit: 'تعديل',
  notConfigured: 'الموقع لم يُربط بقاعدة البيانات بعد.', notConfiguredHint: 'املأ ملف config.json بعنوان Supabase والمفتاح العام.',
  // customer
  joinQueue: 'انضم للطابور', bookTime: 'احجز موعداً', nowServing: 'يُخدم الآن', waitingCount: 'في الانتظار',
  estWait: 'الانتظار المتوقع', service: 'الخدمة', barber: 'الحلاق', name: 'الاسم', phone: 'رقم الهاتف (اختياري)',
  phoneReq: 'رقم الهاتف', consent: 'أوافق على حفظ اسمي ورقمي لغرض هذه الزيارة فقط، ويُحذف الرقم تلقائياً خلال 30 يوماً.',
  confirm: 'تأكيد', pickDay: 'اختر اليوم', pickTime: 'اختر الوقت', noSlots: 'لا توجد أوقات متاحة في هذا اليوم.',
  yourNumber: 'رقمك', ahead: 'قبلك', people: 'شخص', yourTurn: 'حان دورك! تفضل إلى الكرسي', servedBy: 'عند',
  visitDone: 'شكراً لزيارتك 🌟', visitCancelled: 'تم إلغاء الزيارة', noShow: 'فاتك الدور',
  cancelVisit: 'إلغاء الحجز', postpone: 'أخّرني دوراً واحداً', cancelAsk: 'هل تريد الإلغاء فعلاً؟',
  apptAt: 'موعدك', apptQueued: 'دخلت الطابور قبل موعدك بقليل', addCal: 'أضف للتقويم', keepPage: 'احتفظ بهذه الصفحة لمتابعة دورك.',
  myVisit: 'زيارتي', visitNotFound: 'لم نجد هذه الزيارة.', inShop: 'أنت داخل الصالون', hours: 'أوقات العمل',
  notOnDuty: 'غير متواجد الآن', durationPrice: 'المدة والسعر', directions: 'الاتجاهات',
  days: ['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'],
  err: {
    consent_required: 'يجب الموافقة على حفظ البيانات.', bad_name: 'اكتب اسماً صحيحاً (حرفان على الأقل).',
    bad_phone: 'رقم الهاتف غير صحيح.', slot_taken: 'هذا الوقت حُجز للتو، اختر وقتاً آخر.',
    busy: 'ضغط كبير الآن، حاول بعد دقيقة.', too_many: 'لديك عدة حجوزات قائمة بهذا الرقم.',
    closed: 'الصالون مغلق الآن.', shop_only: 'الانضمام للطابور من داخل الصالون فقط (امسح رمز QR).',
    remote_full: 'اكتمل عدد المنضمين عن بُعد، تعال إلى الصالون.', already_in_queue: 'أنت مسجّل في الطابور مسبقاً.',
    bad_service: 'الخدمة غير متاحة.', bad_barber: 'الحلاق غير متاح.', forbidden: 'لا تملك صلاحية لهذا الإجراء.',
    no_such_user: 'لا يوجد حساب بهذا البريد. اطلب من الحلاق إنشاء حساب أولاً.', bad_pay: 'طريقة دفع غير صحيحة.',
    network: 'تعذّر الاتصال. تحقق من الإنترنت وحاول مجدداً.',
  },
  // screen
  scanToJoin: 'امسح للانضمام للطابور', next: 'التالي', free: 'متاح', queueEmpty: 'لا أحد في الانتظار',
  // staff
  staffTitle: 'حساب الحلاقين', email: 'البريد الإلكتروني', password: 'كلمة المرور', login: 'دخول', logout: 'خروج',
  signup: 'إنشاء حساب', haveAccount: 'لديّ حساب', noAccount: 'ليس لديّ حساب', loginFail: 'البريد أو كلمة المرور غير صحيحة.',
  checkEmail: 'أرسلنا رابط تأكيد إلى بريدك. بعد التأكيد اطلب من صاحب الصالون ربط حسابك.',
  notLinked: 'حسابك غير مربوط بأي حلاق بعد. أعطِ صاحب الصالون بريدك ليربطه من الإعدادات.',
  forgot: 'نسيت كلمة المرور', resetSent: 'إذا كان البريد مسجلاً فستصلك رسالة لإعادة التعيين.',
  newPassword: 'كلمة مرور جديدة', setPassword: 'حفظ كلمة المرور', weakPassword: 'كلمة المرور 10 أحرف على الأقل.',
  chair: 'الكرسي', onDuty: 'متواجد', offDuty: 'خارج الدوام', callNext: 'إنهاء واستدعاء التالي', noShowBtn: 'لم يحضر',
  finish: 'إنهاء الحالي', card: 'بطاقة', cash: 'نقداً', current: 'الحالي', nobody: 'لا يوجد زبون الآن', queue: 'الطابور',
  appointments: 'المواعيد', walkin: 'إضافة زبون حاضر', up: 'أعلى', down: 'أسفل', remove: 'إزالة', whatsapp: 'واتساب',
  waTurnSoon: 'مرحباً {name}، دورك يقترب في {salon}. الرجاء الحضور خلال 10 دقائق.',
  earnings: 'الدخل', period: 'الفترة', day: 'اليوم', week: 'هذا الأسبوع', month: 'هذا الشهر', from: 'من', to: 'إلى',
  clients: 'الزبائن', revenue: 'الإيراد', share: 'حصة الحلاق', salonShare: 'حصة الصالون', rent: 'الإيجار',
  rentNote: 'الإيجار ثابت ولا يدخل في نسبة الإيراد', allBarbers: 'كل الحلاقين', total: 'المجموع', history: 'السجل',
  src: { shop: 'في المحل', remote: 'عن بُعد', appt: 'موعد', staff: 'أضافه الحلاق' },
  printReport: 'طباعة / PDF', noData: 'لا توجد بيانات لهذه الفترة.',
  // settings
  settingsTitle: 'الإعدادات', ownerOnly: 'هذه الصفحة لصاحب الصالون فقط.', tabSalon: 'الصالون', tabHours: 'الأوقات',
  tabServices: 'الخدمات', tabBarbers: 'الحلاقون', tabBooking: 'الحجز', salonName: 'اسم الصالون', ownerName: 'اسم المالك',
  address: 'العنوان', city: 'المدينة', salonPhone: 'هاتف الصالون', instagram: 'إنستغرام', welcome: 'رسالة ترحيب',
  logo: 'الشعار', logoPick: 'اختر صورة', logoRemove: 'إزالة الشعار', timezone: 'المنطقة الزمنية',
  opens: 'يفتح', closes: 'يغلق', nameAr: 'الاسم بالعربية', nameFi: 'الاسم بالفنلندية', nameEn: 'الاسم بالإنجليزية',
  duration: 'المدة (دقيقة)', price: 'السعر €', active: 'مفعّل', payModel: 'طريقة المحاسبة', pct: 'نسبة %', rentM: 'إيجار شهري',
  ownerChair: 'المالك نفسه', pctVal: 'النسبة %', rentVal: 'الإيجار €/شهر', linkEmail: 'بريد حساب الحلاق',
  link: 'ربط', unlink: 'فك الربط', linked: 'مربوط بـ', bookingMode: 'الانضمام للطابور',
  modeOpen: 'مفتوح للجميع (من البيت أو المحل)', modeShop: 'من داخل المحل فقط (رمز QR)', modeLimit: 'عن بُعد بعدد محدود',
  remoteLimit: 'أقصى عدد عن بُعد في الطابور', autoCall: 'استدعاء تلقائي عند فراغ الحلاق', bookDays: 'الحجز المسبق حتى (أيام)',
  shopQr: 'رمز QR داخل المحل', shopQrHint: 'اطبعه وضعه داخل الصالون. من يمسحه يُعتبر حاضراً.', newCode: 'رمز جديد (يُبطل القديم)',
  newCodeAsk: 'سيتوقف الرمز المطبوع القديم عن العمل. متابعة؟', print: 'طباعة', links: 'روابط الشاشات',
  linkCustomer: 'صفحة الزبائن', linkScreen: 'شاشة الصالون (التلفاز)', linkStaff: 'حساب الحلاقين', copy: 'نسخ', copied: 'نُسخ',
  deleteAsk: 'حذف نهائياً؟', inUse: 'لا يمكن الحذف لأن له سجلات؛ أوقف تفعيله بدلاً من ذلك.', badImage: 'الصورة غير مدعومة (PNG أو JPG أو WebP).',
  unsaved: 'تغييرات غير محفوظة',
}

type Dict = typeof ar

const fi: Dict = {
  dir: 'ltr',
  loading: 'Ladataan…', retry: 'Yritä uudelleen', save: 'Tallenna', saved: 'Tallennettu', cancel: 'Peruuta', close: 'Sulje',
  back: 'Takaisin', yes: 'Kyllä', no: 'Ei', min: 'min', minutes: 'minuuttia', any: 'Kuka tahansa', today: 'Tänään', tomorrow: 'Huomenna',
  closed: 'Suljettu', open: 'Avoinna', install: 'Asenna sovellus', delete: 'Poista', add: 'Lisää', edit: 'Muokkaa',
  notConfigured: 'Sivustoa ei ole vielä yhdistetty tietokantaan.', notConfiguredHint: 'Täytä config.json-tiedostoon Supabase-osoite ja julkinen avain.',
  joinQueue: 'Liity jonoon', bookTime: 'Varaa aika', nowServing: 'Palvelussa nyt', waitingCount: 'Jonossa',
  estWait: 'Arvioitu odotus', service: 'Palvelu', barber: 'Parturi', name: 'Nimi', phone: 'Puhelinnumero (valinnainen)',
  phoneReq: 'Puhelinnumero', consent: 'Hyväksyn, että nimeni ja numeroni tallennetaan vain tätä käyntiä varten. Numero poistetaan automaattisesti 30 päivän kuluessa.',
  confirm: 'Vahvista', pickDay: 'Valitse päivä', pickTime: 'Valitse aika', noSlots: 'Tälle päivälle ei ole vapaita aikoja.',
  yourNumber: 'Numerosi', ahead: 'Edelläsi', people: 'henkilöä', yourTurn: 'Sinun vuorosi! Tule tuoliin', servedBy: 'Parturi',
  visitDone: 'Kiitos käynnistä 🌟', visitCancelled: 'Käynti peruttu', noShow: 'Vuorosi meni ohi',
  cancelVisit: 'Peru varaus', postpone: 'Siirrä minua yksi paikka taaksepäin', cancelAsk: 'Haluatko varmasti perua?',
  apptAt: 'Aikasi', apptQueued: 'Olet nyt jonossa varausaikasi mukaan', addCal: 'Lisää kalenteriin', keepPage: 'Pidä tämä sivu auki seurataksesi vuoroasi.',
  myVisit: 'Käyntini', visitNotFound: 'Käyntiä ei löytynyt.', inShop: 'Olet liikkeessä', hours: 'Aukioloajat',
  notOnDuty: 'Ei paikalla nyt', durationPrice: 'Kesto ja hinta', directions: 'Reittiohjeet',
  days: ['Maanantai', 'Tiistai', 'Keskiviikko', 'Torstai', 'Perjantai', 'Lauantai', 'Sunnuntai'],
  err: {
    consent_required: 'Hyväksy tietojen tallennus.', bad_name: 'Kirjoita kelvollinen nimi (vähintään 2 merkkiä).',
    bad_phone: 'Puhelinnumero ei kelpaa.', slot_taken: 'Aika varattiin juuri, valitse toinen.',
    busy: 'Ruuhkaa juuri nyt, yritä minuutin päästä.', too_many: 'Tällä numerolla on jo useita varauksia.',
    closed: 'Liike on nyt suljettu.', shop_only: 'Jonoon voi liittyä vain liikkeessä (skannaa QR-koodi).',
    remote_full: 'Etäjono on täynnä, tule liikkeeseen.', already_in_queue: 'Olet jo jonossa.',
    bad_service: 'Palvelu ei ole saatavilla.', bad_barber: 'Parturi ei ole saatavilla.', forbidden: 'Ei oikeutta tähän toimintoon.',
    no_such_user: 'Tällä sähköpostilla ei ole tiliä. Pyydä parturia luomaan tili ensin.', bad_pay: 'Virheellinen maksutapa.',
    network: 'Yhteys epäonnistui. Tarkista verkko ja yritä uudelleen.',
  },
  scanToJoin: 'Skannaa ja liity jonoon', next: 'Seuraavana', free: 'Vapaa', queueEmpty: 'Jono on tyhjä',
  staffTitle: 'Parturin tili', email: 'Sähköposti', password: 'Salasana', login: 'Kirjaudu', logout: 'Kirjaudu ulos',
  signup: 'Luo tili', haveAccount: 'Minulla on tili', noAccount: 'Minulla ei ole tiliä', loginFail: 'Väärä sähköposti tai salasana.',
  checkEmail: 'Lähetimme vahvistuslinkin sähköpostiisi. Vahvistuksen jälkeen pyydä omistajaa liittämään tilisi.',
  notLinked: 'Tiliäsi ei ole vielä liitetty parturiin. Anna sähköpostisi omistajalle, niin hän liittää sen asetuksista.',
  forgot: 'Unohdin salasanan', resetSent: 'Jos sähköposti on rekisteröity, saat palautusviestin.',
  newPassword: 'Uusi salasana', setPassword: 'Tallenna salasana', weakPassword: 'Salasanassa vähintään 10 merkkiä.',
  chair: 'Tuoli', onDuty: 'Paikalla', offDuty: 'Ei vuorossa', callNext: 'Valmis – kutsu seuraava', noShowBtn: 'Ei saapunut',
  finish: 'Lopeta nykyinen', card: 'Kortti', cash: 'Käteinen', current: 'Nykyinen', nobody: 'Ei asiakasta nyt', queue: 'Jono',
  appointments: 'Varaukset', walkin: 'Lisää paikalla oleva asiakas', up: 'Ylös', down: 'Alas', remove: 'Poista', whatsapp: 'WhatsApp',
  waTurnSoon: 'Hei {name}, vuorosi lähestyy – {salon}. Tule 10 minuutin sisällä.',
  earnings: 'Tulot', period: 'Jakso', day: 'Tänään', week: 'Tämä viikko', month: 'Tämä kuukausi', from: 'Alkaen', to: 'Asti',
  clients: 'Asiakkaat', revenue: 'Myynti', share: 'Parturin osuus', salonShare: 'Liikkeen osuus', rent: 'Vuokra',
  rentNote: 'Vuokra on kiinteä eikä riipu myynnistä', allBarbers: 'Kaikki parturit', total: 'Yhteensä', history: 'Historia',
  src: { shop: 'Liikkeessä', remote: 'Etänä', appt: 'Varaus', staff: 'Parturin lisäämä' },
  printReport: 'Tulosta / PDF', noData: 'Ei tietoja tältä jaksolta.',
  settingsTitle: 'Asetukset', ownerOnly: 'Tämä sivu on vain omistajalle.', tabSalon: 'Liike', tabHours: 'Aukiolo',
  tabServices: 'Palvelut', tabBarbers: 'Parturit', tabBooking: 'Varaus', salonName: 'Liikkeen nimi', ownerName: 'Omistajan nimi',
  address: 'Osoite', city: 'Kaupunki', salonPhone: 'Liikkeen puhelin', instagram: 'Instagram', welcome: 'Tervetuloviesti',
  logo: 'Logo', logoPick: 'Valitse kuva', logoRemove: 'Poista logo', timezone: 'Aikavyöhyke',
  opens: 'Avautuu', closes: 'Sulkeutuu', nameAr: 'Nimi arabiaksi', nameFi: 'Nimi suomeksi', nameEn: 'Nimi englanniksi',
  duration: 'Kesto (min)', price: 'Hinta €', active: 'Käytössä', payModel: 'Palkkamalli', pct: 'Prosentti %', rentM: 'Kuukausivuokra',
  ownerChair: 'Omistaja itse', pctVal: 'Prosentti %', rentVal: 'Vuokra €/kk', linkEmail: 'Parturin tilin sähköposti',
  link: 'Liitä', unlink: 'Irrota', linked: 'Liitetty:', bookingMode: 'Jonoon liittyminen',
  modeOpen: 'Avoin kaikille (kotoa tai liikkeestä)', modeShop: 'Vain liikkeessä (QR-koodi)', modeLimit: 'Etänä rajoitetusti',
  remoteLimit: 'Etäliittyjiä jonossa enintään', autoCall: 'Kutsu automaattisesti kun parturi vapautuu', bookDays: 'Varaus etukäteen (päivää)',
  shopQr: 'Liikkeen QR-koodi', shopQrHint: 'Tulosta ja aseta liikkeeseen. Skannaaja katsotaan paikalla olevaksi.', newCode: 'Uusi koodi (vanha lakkaa toimimasta)',
  newCodeAsk: 'Vanha tulostettu koodi lakkaa toimimasta. Jatketaanko?', print: 'Tulosta', links: 'Näyttöjen linkit',
  linkCustomer: 'Asiakassivu', linkScreen: 'Liikkeen näyttö (TV)', linkStaff: 'Parturin tili', copy: 'Kopioi', copied: 'Kopioitu',
  deleteAsk: 'Poistetaanko pysyvästi?', inUse: 'Ei voi poistaa, koska sillä on historiaa; poista se käytöstä.', badImage: 'Kuvamuotoa ei tueta (PNG, JPG tai WebP).',
  unsaved: 'Tallentamattomia muutoksia',
}

const en: Dict = {
  dir: 'ltr',
  loading: 'Loading…', retry: 'Try again', save: 'Save', saved: 'Saved', cancel: 'Cancel', close: 'Close',
  back: 'Back', yes: 'Yes', no: 'No', min: 'min', minutes: 'minutes', any: 'Any barber', today: 'Today', tomorrow: 'Tomorrow',
  closed: 'Closed', open: 'Open', install: 'Install app', delete: 'Delete', add: 'Add', edit: 'Edit',
  notConfigured: 'This site is not connected to its database yet.', notConfiguredHint: 'Fill in config.json with the Supabase URL and public key.',
  joinQueue: 'Join the queue', bookTime: 'Book a time', nowServing: 'Now serving', waitingCount: 'Waiting',
  estWait: 'Estimated wait', service: 'Service', barber: 'Barber', name: 'Name', phone: 'Phone (optional)',
  phoneReq: 'Phone', consent: 'I agree that my name and number are stored for this visit only. The number is deleted automatically within 30 days.',
  confirm: 'Confirm', pickDay: 'Pick a day', pickTime: 'Pick a time', noSlots: 'No free times on this day.',
  yourNumber: 'Your number', ahead: 'Ahead of you', people: 'people', yourTurn: "It's your turn! Please come to the chair", servedBy: 'With',
  visitDone: 'Thanks for visiting 🌟', visitCancelled: 'Visit cancelled', noShow: 'You missed your turn',
  cancelVisit: 'Cancel booking', postpone: 'Move me back one place', cancelAsk: 'Really cancel?',
  apptAt: 'Your appointment', apptQueued: "You're now in the queue for your appointment", addCal: 'Add to calendar', keepPage: 'Keep this page to follow your turn.',
  myVisit: 'My visit', visitNotFound: 'Visit not found.', inShop: "You're in the salon", hours: 'Opening hours',
  notOnDuty: 'Not in right now', durationPrice: 'Duration & price', directions: 'Directions',
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  err: {
    consent_required: 'Please accept the data notice.', bad_name: 'Enter a valid name (at least 2 characters).',
    bad_phone: 'Phone number is not valid.', slot_taken: 'That time was just taken, pick another.',
    busy: 'Very busy right now, try again in a minute.', too_many: 'This number already has several bookings.',
    closed: 'The salon is closed now.', shop_only: 'Joining is only possible inside the salon (scan the QR code).',
    remote_full: 'Remote queue is full, please come to the salon.', already_in_queue: "You're already in the queue.",
    bad_service: 'Service not available.', bad_barber: 'Barber not available.', forbidden: 'You are not allowed to do this.',
    no_such_user: 'No account with that e-mail. Ask the barber to sign up first.', bad_pay: 'Invalid payment method.',
    network: 'Connection failed. Check the internet and try again.',
  },
  scanToJoin: 'Scan to join the queue', next: 'Next', free: 'Free', queueEmpty: 'Nobody waiting',
  staffTitle: 'Barber account', email: 'E-mail', password: 'Password', login: 'Log in', logout: 'Log out',
  signup: 'Create account', haveAccount: 'I have an account', noAccount: "I don't have an account", loginFail: 'Wrong e-mail or password.',
  checkEmail: 'We sent a confirmation link to your e-mail. After confirming, ask the owner to link your account.',
  notLinked: 'Your account is not linked to a barber yet. Give your e-mail to the owner to link it in settings.',
  forgot: 'Forgot password', resetSent: 'If the e-mail is registered you will get a reset message.',
  newPassword: 'New password', setPassword: 'Save password', weakPassword: 'Password must be at least 10 characters.',
  chair: 'Chair', onDuty: 'On duty', offDuty: 'Off duty', callNext: 'Done – call next', noShowBtn: 'No-show',
  finish: 'Finish current', card: 'Card', cash: 'Cash', current: 'Current', nobody: 'No customer now', queue: 'Queue',
  appointments: 'Appointments', walkin: 'Add walk-in customer', up: 'Up', down: 'Down', remove: 'Remove', whatsapp: 'WhatsApp',
  waTurnSoon: 'Hi {name}, your turn is coming up at {salon}. Please be here within 10 minutes.',
  earnings: 'Earnings', period: 'Period', day: 'Today', week: 'This week', month: 'This month', from: 'From', to: 'To',
  clients: 'Clients', revenue: 'Revenue', share: 'Barber share', salonShare: 'Salon share', rent: 'Rent',
  rentNote: 'Rent is fixed and not part of the revenue split', allBarbers: 'All barbers', total: 'Total', history: 'History',
  src: { shop: 'In salon', remote: 'Remote', appt: 'Appointment', staff: 'Added by barber' },
  printReport: 'Print / PDF', noData: 'No data for this period.',
  settingsTitle: 'Settings', ownerOnly: 'This page is for the salon owner only.', tabSalon: 'Salon', tabHours: 'Hours',
  tabServices: 'Services', tabBarbers: 'Barbers', tabBooking: 'Booking', salonName: 'Salon name', ownerName: 'Owner name',
  address: 'Address', city: 'City', salonPhone: 'Salon phone', instagram: 'Instagram', welcome: 'Welcome message',
  logo: 'Logo', logoPick: 'Choose image', logoRemove: 'Remove logo', timezone: 'Time zone',
  opens: 'Opens', closes: 'Closes', nameAr: 'Name in Arabic', nameFi: 'Name in Finnish', nameEn: 'Name in English',
  duration: 'Duration (min)', price: 'Price €', active: 'Active', payModel: 'Pay model', pct: 'Percentage %', rentM: 'Monthly rent',
  ownerChair: 'Owner', pctVal: 'Percentage %', rentVal: 'Rent €/month', linkEmail: "Barber's account e-mail",
  link: 'Link', unlink: 'Unlink', linked: 'Linked to', bookingMode: 'Joining the queue',
  modeOpen: 'Open to everyone (home or salon)', modeShop: 'Inside the salon only (QR code)', modeLimit: 'Remote, limited number',
  remoteLimit: 'Max remote customers in queue', autoCall: 'Auto-call when a barber becomes free', bookDays: 'Book ahead up to (days)',
  shopQr: 'In-salon QR code', shopQrHint: 'Print it and place it inside the salon. Whoever scans it counts as present.', newCode: 'New code (old one stops working)',
  newCodeAsk: 'The old printed code will stop working. Continue?', print: 'Print', links: 'Screen links',
  linkCustomer: 'Customer page', linkScreen: 'Salon screen (TV)', linkStaff: 'Barber account', copy: 'Copy', copied: 'Copied',
  deleteAsk: 'Delete permanently?', inUse: 'Cannot delete because it has history; deactivate it instead.', badImage: 'Image not supported (PNG, JPG or WebP).',
  unsaved: 'Unsaved changes',
}

const DICTS: Record<Lang, Dict> = { ar, fi, en }

function initialLang(): Lang {
  const q = new URLSearchParams(location.search).get('lang')
  if (q === 'ar' || q === 'fi' || q === 'en') return q
  const saved = store.get<string>('lang', '')
  if (saved === 'ar' || saved === 'fi' || saved === 'en') return saved
  const nav = (navigator.language || '').slice(0, 2)
  return nav === 'fi' ? 'fi' : nav === 'en' ? 'en' : 'ar'
}

export const lang = signal<Lang>(initialLang())
export const t = () => DICTS[lang.value]

export function setLang(l: Lang) {
  lang.value = l
  store.set('lang', l)
  applyDir()
}
export function applyDir() {
  document.documentElement.lang = lang.value
  document.documentElement.dir = DICTS[lang.value].dir
}
export const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '')
