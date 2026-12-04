// English words that Indian speakers commonly drop into Marathi/Hindi sentences. Passed to the transcription model as
// `custom_vocabulary` so that these stay in Latin script ("client meeting") instead of being transliterated, and so that
// auto-detect keeps Hindi in Devanagari (verified: without it the model sometimes wrote Hindi in Latin letters).
// Google documents up to 1,000 terms with the best results around 100, so the list stays well below that.
// Pure Hindi/Marathi words are deliberately NOT here (verified: a pure-Hindi "मीटिंग" stayed in Devanagari).
export const ENGLISH_VOCABULARY = [
  'client', 'customer', 'vendor', 'supplier', 'meeting', 'appointment', 'call', 'follow up', 'reminder', 'task', 'project', 'team',
  'manager', 'boss', 'sir', 'madam', 'office', 'morning', 'afternoon', 'evening', 'tonight', 'today', 'tomorrow', 'urgent', 'priority',
  'deadline', 'schedule', 'report', 'invoice', 'bill', 'payment', 'receipt', 'budget', 'salary', 'quotation', 'proposal', 'contract',
  'order', 'delivery', 'shipment', 'approval', 'review', 'update', 'status', 'document', 'file', 'presentation', 'email', 'message',
  'WhatsApp', 'Excel', 'PDF', 'OTP', 'GST', 'UPI', 'Zoom', 'Google Meet', 'send', 'share', 'submit', 'confirm', 'cancel', 'complete',
  'lunch', 'dinner', 'bank', 'cheque', 'cash', 'online', 'offline', 'password', 'login', 'ticket', 'stock', 'sample',
];
