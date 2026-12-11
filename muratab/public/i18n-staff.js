'use strict';
/*
 * Hindi, Urdu and Tagalog for the screens kitchen and floor staff use every day:
 * navigation, orders and the kitchen board, tables, stock counts and help.
 * Owner screens fall back to English. These translations should be reviewed by native
 * speakers on the team before rollout.
 */
const STAFF_KEYS = [
  'Home', 'Orders', 'Stock', 'Inventory', 'Stock count', 'Count', 'More', 'Suppliers', 'Invoices', 'Transfers', 'Live prices', 'Profit', 'Ramadan', 'Setup', 'Look & feel', 'Help',
  'Today', 'Stock & supply', 'Insights', 'Location',
  'New order', 'Kitchen board', 'Tables', 'Order history', 'Delivery apps', 'New from apps', 'Accepted', 'Preparing', 'Ready', 'Received', 'Completed', 'Rejected', 'Cancelled',
  'Accept', 'Reject', 'Start cooking', 'Cancel', 'Mark ready', 'Served / picked up', 'Dine-in', 'Takeaway', 'Table', '{n} min', 'Nothing here', 'Send to kitchen', 'Current order',
  'Total', 'Clear', 'Kitchen note', 'Customer name', 'Phone', 'Sold out', '{n} portions', 'Tap a dish to add it.', 'No table (bar / counter)', 'Free', '{n} seats', 'in use',
  'Order #{n} sent to the kitchen', 'Order updated', 'Reject order', 'Cancel order', 'Reason (sent to the delivery app)', 'ITEM_UNAVAILABLE', 'TOO_BUSY', 'CLOSED', 'OTHER',
  'portions you can still make', 'Simulated', 'Save', 'Close', 'Done', 'Edit', 'Delete', 'Back', 'More tips', 'Hide tip',
  'Stock count', '{d} of {n} counted', 'saved on this device as you go', 'Scan or type a barcode', 'Scan with camera', 'Find an ingredient', 'System says {q} {u}', 'Less', 'Same',
  'Same as the system', 'Start again', 'Finish count', 'Finish the count?', '{n} items will be updated.', 'Check these big differences:', 'Count saved – {n} items changed',
  'You are offline. Keep counting – everything is saved on this phone.', '{n} finished counts will be sent when the connection is back.',
  'No connection – the count is saved on this phone and will be sent automatically.', 'Start the count again?', 'Clears what you have counted on this device.',
  'The camera isn’t available here. Use a handheld scanner or type the code.', 'Good morning', 'Good afternoon', 'Good evening', 'Live prices', 'Offline',
  'Talk to a person', 'Chat on WhatsApp', 'We usually reply within minutes',
  'Count on your phone: big buttons, or scan the barcode on the shelf label.', 'If the Wi-Fi drops, keep counting – it is saved on the phone and sent later.',
  'Accepting an order takes its ingredients out of stock.', 'Delivery-app orders wait in “New from apps” unless auto-accept is on.', 'Tap a free table to start an order for it.',
];

const STAFF_TRANSLATIONS = {
  hi: ['होम', 'ऑर्डर', 'स्टॉक', 'इन्वेंटरी', 'स्टॉक गिनती', 'गिनती', 'और', 'सप्लायर', 'बिल', 'ट्रांसफ़र', 'लाइव दाम', 'मुनाफ़ा', 'रमज़ान', 'सेटअप', 'रूप-रंग', 'मदद',
    'आज', 'स्टॉक और सप्लाई', 'जानकारी', 'शाखा',
    'नया ऑर्डर', 'किचन बोर्ड', 'टेबल', 'ऑर्डर इतिहास', 'डिलीवरी ऐप', 'ऐप से नए', 'स्वीकार', 'बन रहा है', 'तैयार', 'मिला', 'पूरा', 'अस्वीकार', 'रद्द',
    'स्वीकार करें', 'अस्वीकार करें', 'पकाना शुरू करें', 'रद्द करें', 'तैयार है', 'परोसा / ले गए', 'रेस्टोरेंट में', 'टेकअवे', 'टेबल', '{n} मिनट', 'यहाँ कुछ नहीं', 'किचन भेजें', 'मौजूदा ऑर्डर',
    'कुल', 'साफ़ करें', 'किचन के लिए नोट', 'ग्राहक का नाम', 'फ़ोन', 'ख़त्म', '{n} हिस्से', 'जोड़ने के लिए डिश दबाएँ।', 'बिना टेबल (बार / काउंटर)', 'खाली', '{n} सीटें', 'भरी',
    'ऑर्डर #{n} किचन भेजा गया', 'ऑर्डर अपडेट हुआ', 'ऑर्डर अस्वीकार करें', 'ऑर्डर रद्द करें', 'कारण (डिलीवरी ऐप को भेजा जाएगा)', 'आइटम उपलब्ध नहीं', 'किचन बहुत व्यस्त', 'रेस्टोरेंट बंद', 'दूसरा कारण',
    'और कितने हिस्से बन सकते हैं', 'सिम्युलेटेड', 'सेव करें', 'बंद करें', 'हो गया', 'बदलें', 'हटाएँ', 'वापस', 'और सुझाव', 'सुझाव छिपाएँ',
    'स्टॉक गिनती', '{n} में से {d} गिने', 'इस डिवाइस पर साथ-साथ सेव', 'बारकोड स्कैन करें या लिखें', 'कैमरे से स्कैन करें', 'सामान ढूँढें', 'सिस्टम में {q} {u}', 'कम', 'वही',
    'सिस्टम जितना', 'फिर से शुरू करें', 'गिनती पूरी करें', 'गिनती पूरी करें?', '{n} आइटम अपडेट होंगे।', 'इन बड़े अंतरों को जाँचें:', 'गिनती सेव – {n} आइटम बदले',
    'आप ऑफ़लाइन हैं। गिनते रहें – सब कुछ इस फ़ोन पर सेव है।', 'कनेक्शन लौटने पर {n} पूरी गिनतियाँ भेजी जाएँगी।',
    'कनेक्शन नहीं – गिनती इस फ़ोन पर सेव है और अपने आप भेज दी जाएगी।', 'गिनती फिर से शुरू करें?', 'इस डिवाइस पर की गई गिनती हट जाएगी।',
    'यहाँ कैमरा उपलब्ध नहीं है। हैंड स्कैनर इस्तेमाल करें या कोड लिखें।', 'सुप्रभात', 'नमस्ते', 'शुभ संध्या', 'लाइव दाम', 'ऑफ़लाइन',
    'किसी से बात करें', 'WhatsApp पर बात करें', 'हम आमतौर पर कुछ मिनटों में जवाब देते हैं',
    'फ़ोन पर गिनें: बड़े बटन, या शेल्फ़ लेबल का बारकोड स्कैन करें।', 'Wi-Fi चला जाए तो भी गिनते रहें – फ़ोन पर सेव होकर बाद में भेजा जाएगा।',
    'ऑर्डर स्वीकार करते ही उसका सामान स्टॉक से घट जाता है।', 'डिलीवरी ऐप के ऑर्डर “ऐप से नए” में रुकते हैं, जब तक ऑटो-स्वीकार चालू न हो।', 'खाली टेबल दबाकर उसका ऑर्डर शुरू करें।'],
  ur: ['ہوم', 'آرڈر', 'اسٹاک', 'انوینٹری', 'اسٹاک گنتی', 'گنتی', 'مزید', 'سپلائر', 'بل', 'منتقلی', 'تازہ قیمتیں', 'منافع', 'رمضان', 'سیٹ اپ', 'شکل و صورت', 'مدد',
    'آج', 'اسٹاک اور سپلائی', 'معلومات', 'برانچ',
    'نیا آرڈر', 'کچن بورڈ', 'میزیں', 'آرڈر کی تاریخ', 'ڈیلیوری ایپس', 'ایپس سے نئے', 'قبول', 'تیار ہو رہا ہے', 'تیار', 'موصول', 'مکمل', 'مسترد', 'منسوخ',
    'قبول کریں', 'مسترد کریں', 'پکانا شروع کریں', 'منسوخ کریں', 'تیار ہے', 'پیش کر دیا / لے گئے', 'ریستوران میں', 'ٹیک اوے', 'میز', '{n} منٹ', 'یہاں کچھ نہیں', 'کچن بھیجیں', 'موجودہ آرڈر',
    'کل', 'صاف کریں', 'کچن کے لیے نوٹ', 'گاہک کا نام', 'فون', 'ختم', '{n} حصے', 'شامل کرنے کے لیے ڈش دبائیں۔', 'بغیر میز (بار / کاؤنٹر)', 'خالی', '{n} نشستیں', 'استعمال میں',
    'آرڈر #{n} کچن بھیج دیا گیا', 'آرڈر اپ ڈیٹ ہو گیا', 'آرڈر مسترد کریں', 'آرڈر منسوخ کریں', 'وجہ (ڈیلیوری ایپ کو بھیجی جائے گی)', 'آئٹم دستیاب نہیں', 'کچن بہت مصروف', 'ریستوران بند', 'کوئی اور وجہ',
    'مزید کتنے حصے بن سکتے ہیں', 'نقلی', 'محفوظ کریں', 'بند کریں', 'ہو گیا', 'ترمیم', 'حذف کریں', 'واپس', 'مزید مشورے', 'مشورہ چھپائیں',
    'اسٹاک گنتی', '{n} میں سے {d} گنے', 'اس آلے پر ساتھ ساتھ محفوظ', 'بارکوڈ اسکین کریں یا لکھیں', 'کیمرے سے اسکین کریں', 'چیز تلاش کریں', 'سسٹم میں {q} {u}', 'کم', 'وہی',
    'سسٹم جتنا', 'دوبارہ شروع کریں', 'گنتی مکمل کریں', 'گنتی مکمل کریں؟', '{n} آئٹم اپ ڈیٹ ہوں گے۔', 'ان بڑے فرقوں کو دیکھیں:', 'گنتی محفوظ – {n} آئٹم بدلے',
    'آپ آف لائن ہیں۔ گنتے رہیں – سب کچھ اس فون پر محفوظ ہے۔', 'کنکشن واپس آنے پر {n} مکمل گنتیاں بھیج دی جائیں گی۔',
    'کنکشن نہیں – گنتی اس فون پر محفوظ ہے اور خود بخود بھیج دی جائے گی۔', 'گنتی دوبارہ شروع کریں؟', 'اس آلے پر کی گئی گنتی صاف ہو جائے گی۔',
    'یہاں کیمرا دستیاب نہیں۔ ہینڈ اسکینر استعمال کریں یا کوڈ لکھیں۔', 'صبح بخیر', 'السلام علیکم', 'شام بخیر', 'تازہ قیمتیں', 'آف لائن',
    'کسی سے بات کریں', 'WhatsApp پر بات کریں', 'ہم عموماً چند منٹ میں جواب دیتے ہیں',
    'فون پر گنیں: بڑے بٹن، یا شیلف لیبل کا بارکوڈ اسکین کریں۔', 'اگر Wi-Fi چلا جائے تو گنتے رہیں – فون پر محفوظ ہو کر بعد میں بھیجا جائے گا۔',
    'آرڈر قبول کرتے ہی اس کا سامان اسٹاک سے کم ہو جاتا ہے۔', 'ڈیلیوری ایپ کے آرڈر “ایپس سے نئے” میں رکتے ہیں جب تک خودکار قبولیت بند ہو۔', 'خالی میز دبا کر اس کا آرڈر شروع کریں۔'],
  tl: ['Home', 'Mga Order', 'Stock', 'Imbentaryo', 'Bilang ng Stock', 'Bilang', 'Iba pa', 'Mga Supplier', 'Mga Invoice', 'Mga Lipat', 'Live na Presyo', 'Kita', 'Ramadan', 'Setup', 'Itsura', 'Tulong',
    'Ngayon', 'Stock at Supply', 'Insights', 'Branch',
    'Bagong order', 'Kitchen board', 'Mga Mesa', 'Kasaysayan ng order', 'Delivery apps', 'Bago mula sa apps', 'Tinanggap', 'Niluluto', 'Handa na', 'Natanggap', 'Tapos', 'Tinanggihan', 'Kinansela',
    'Tanggapin', 'Tanggihan', 'Simulan ang pagluto', 'Kanselahin', 'Handa na', 'Naihain / nakuha', 'Dine-in', 'Takeaway', 'Mesa', '{n} min', 'Wala pa rito', 'Ipadala sa kusina', 'Kasalukuyang order',
    'Kabuuan', 'Burahin', 'Paalala sa kusina', 'Pangalan ng customer', 'Telepono', 'Ubos na', '{n} serving', 'I-tap ang ulam para idagdag.', 'Walang mesa (bar / counter)', 'Bakante', '{n} upuan', 'may tao',
    'Naipadala sa kusina ang order #{n}', 'Na-update ang order', 'Tanggihan ang order', 'Kanselahin ang order', 'Dahilan (ipapadala sa delivery app)', 'Walang stock ng item', 'Masyadong abala', 'Sarado', 'Iba pang dahilan',
    'mga serving na kaya pang gawin', 'Simulated', 'I-save', 'Isara', 'Tapos na', 'I-edit', 'Burahin', 'Bumalik', 'Higit pang tips', 'Itago ang tip',
    'Bilang ng Stock', '{d} sa {n} ang nabilang', 'naka-save sa device habang nagbibilang', 'I-scan o i-type ang barcode', 'I-scan gamit ang camera', 'Hanapin ang sangkap', 'Sabi ng system: {q} {u}', 'Bawas', 'Pareho',
    'Pareho sa system', 'Ulitin', 'Tapusin ang bilang', 'Tapusin ang bilang?', '{n} item ang maa-update.', 'Suriin ang malalaking pagkakaiba:', 'Na-save ang bilang – {n} item ang nagbago',
    'Offline ka. Magpatuloy sa pagbilang – naka-save lahat sa phone na ito.', 'Ipapadala ang {n} tapos na bilang pagbalik ng koneksyon.',
    'Walang koneksyon – naka-save ang bilang sa phone at kusang ipapadala.', 'Ulitin ang bilang?', 'Mabubura ang nabilang mo sa device na ito.',
    'Walang camera dito. Gumamit ng handheld scanner o i-type ang code.', 'Magandang umaga', 'Magandang hapon', 'Magandang gabi', 'Live na Presyo', 'Offline',
    'Kausapin ang tao', 'Mag-chat sa WhatsApp', 'Karaniwan kaming sumasagot sa loob ng ilang minuto',
    'Magbilang sa phone: malalaking button, o i-scan ang barcode sa label ng istante.', 'Kapag nawala ang Wi-Fi, magpatuloy – naka-save sa phone at ipapadala mamaya.',
    'Kapag tinanggap ang order, ibinabawas ang sangkap nito sa stock.', 'Naghihintay sa “Bago mula sa apps” ang mga order sa delivery app maliban kung naka-auto-accept.', 'I-tap ang bakanteng mesa para simulan ang order nito.'],
};
for (const [lang, values] of Object.entries(STAFF_TRANSLATIONS)) {
  STAFF_KEYS.forEach((k, i) => { if (values[i]) I18N[lang][k] = values[i]; });
}

// units
Object.assign(I18N.hi, { pcs: 'नग', kg: 'किलो', g: 'ग्राम', L: 'लीटर', ml: 'मि.ली.', dozen: 'दर्जन', case: 'पेटी', bottle: 'बोतल' });
Object.assign(I18N.ur, { pcs: 'عدد', kg: 'کلو', g: 'گرام', L: 'لیٹر', ml: 'ملی لیٹر', dozen: 'درجن', case: 'پیٹی', bottle: 'بوتل' });
Object.assign(I18N.tl, { pcs: 'piraso', kg: 'kg', g: 'g', L: 'litro', ml: 'ml', dozen: 'dosena', case: 'kahon', bottle: 'bote' });
// order history search
const HISTORY_KEYS = ['Search by customer, phone, order number or table', 'All channels', 'Any status', 'All locations', '{n} orders found', 'Customer', 'All orders from this customer', 'Last order'];
const HISTORY_T = {
  hi: ['ग्राहक, फ़ोन, ऑर्डर नंबर या टेबल से खोजें', 'सभी चैनल', 'कोई भी स्थिति', 'सभी शाखाएँ', '{n} ऑर्डर मिले', 'ग्राहक', 'इस ग्राहक के सभी ऑर्डर', 'पिछला ऑर्डर'],
  ur: ['گاہک، فون، آرڈر نمبر یا میز سے تلاش کریں', 'تمام چینل', 'کوئی بھی حالت', 'تمام برانچیں', '{n} آرڈر ملے', 'گاہک', 'اس گاہک کے تمام آرڈر', 'پچھلا آرڈر'],
  tl: ['Hanapin ayon sa customer, telepono, numero ng order o mesa', 'Lahat ng channel', 'Anumang status', 'Lahat ng branch', '{n} order ang nahanap', 'Customer', 'Lahat ng order ng customer na ito', 'Huling order'],
};
for (const [lang, vals] of Object.entries(HISTORY_T)) HISTORY_KEYS.forEach((k, i) => { I18N[lang][k] = vals[i]; });
