(function (global) {
  'use strict';
  var TRACKS = ['children', 'women', 'teachers'];
  var LEVELS = ['beginner', 'some', 'intermediate', 'advanced', 'hafizah'];
  var TIMES = ['morning', 'afternoon', 'evening', 'flexible'];

  function normalizePhone(raw) {
    if (!raw) return '';
    var p = String(raw).trim().replace(/[\s\-()]/g, '');
    if (p.indexOf('00') === 0) p = '+' + p.slice(2);
    return p;
  }
  function isValidPhone(raw) {
    return /^\+[1-9]\d{7,14}$/.test(normalizePhone(raw));
  }
  function validateRegistration(d) {
    var errors = {};
    d = d || {};
    var name = String(d.studentName || '').trim();
    if (name.length < 3) errors.studentName = 'اكتبي اسم الطالبة كاملاً (3 أحرف على الأقل).';
    if (d.track === 'children' && String(d.guardianName || '').trim().length < 3) {
      errors.guardianName = 'اسم ولي الأمر مطلوب لتسجيل الأطفال.';
    }
    if (!isValidPhone(d.whatsapp)) {
      errors.whatsapp = 'اكتبي رقم واتساب بصيغة دولية، مثال: ‎+9677xxxxxxxx‎';
    }
    var age = Number(d.age);
    if (!Number.isInteger(age) || age < 4 || age > 90) {
      errors.age = 'العمر يجب أن يكون رقماً صحيحاً بين 4 و90.';
    } else if (d.track === 'children' && age > 17) {
      errors.age = 'مسار الأطفال حتى عمر 17 سنة؛ اختاري مساراً آخر.';
    } else if ((d.track === 'women' || d.track === 'teachers') && age < 13) {
      errors.age = 'هذا المسار من عمر 13 سنة فأكثر؛ اختاري مسار الأطفال.';
    }
    if (TRACKS.indexOf(d.track) === -1) errors.track = 'اختاري المسار.';
    if (LEVELS.indexOf(d.level) === -1) errors.level = 'اختاري مستوى الحفظ الحالي.';
    if (TIMES.indexOf(d.preferredTime) === -1) errors.preferredTime = 'اختاري الوقت المفضل.';
    if (String(d.notes || '').length > 1000) errors.notes = 'الملاحظات طويلة جداً (1000 حرف كحد أقصى).';
    if (!d.consent) errors.consent = 'يلزم الموافقة على التواصل عبر واتساب بخصوص الطلب.';
    return errors;
  }
  function validateTrack(code, last4) {
    var errors = {};
    if (!/^RW-[A-Z0-9]{6}$/i.test(String(code || '').trim())) {
      errors.code = 'رمز التسجيل بصيغة RW-XXXXXX.';
    }
    if (!/^\d{4}$/.test(String(last4 || '').trim())) {
      errors.last4 = 'اكتبي آخر 4 أرقام من رقم الواتساب المسجل.';
    }
    return errors;
  }
  var api = {
    TRACKS: TRACKS, LEVELS: LEVELS, TIMES: TIMES,
    normalizePhone: normalizePhone, isValidPhone: isValidPhone,
    validateRegistration: validateRegistration, validateTrack: validateTrack
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RawaaValidation = api;
})(typeof window !== 'undefined' ? window : globalThis);
