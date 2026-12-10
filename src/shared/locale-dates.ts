/*
 * Date names for languages whose CLDR data is missing or broken in Chromium's ICU (Electron):
 * Odia and Assamese fall back to English there, and Punjabi prints raw patterns ("M12 10, Thu").
 * Generated from Node.js full-ICU CLDR data. Patterns: {wd}/{WD} short/long weekday,
 * {mon}/{MON} short/long month, {d} day, {y} year, {h} hour, {mm} minutes, {p} day period.
 */

export interface DateNames {
  months: readonly string[]
  monthsShort: readonly string[]
  /** Sunday first. */
  weekdays: readonly string[]
  weekdaysShort: readonly string[]
  am: string
  pm: string
  short: string
  shortYear: string
  long: string
  dayMonth: string
  time12: string
}

export const DATE_NAMES: Partial<Record<string, DateNames>> = {
  or: {
    months: [
      'ଜାନୁଆରୀ',
      'ଫେବୃଆରୀ',
      'ମାର୍ଚ୍ଚ',
      'ଅପ୍ରେଲ',
      'ମଇ',
      'ଜୁନ',
      'ଜୁଲାଇ',
      'ଅଗଷ୍ଟ',
      'ସେପ୍ଟେମ୍ବର',
      'ଅକ୍ଟୋବର',
      'ନଭେମ୍ବର',
      'ଡିସେମ୍ବର'
    ],
    monthsShort: [
      'ଜାନୁଆରୀ',
      'ଫେବୃଆରୀ',
      'ମାର୍ଚ୍ଚ',
      'ଅପ୍ରେଲ',
      'ମଇ',
      'ଜୁନ',
      'ଜୁଲାଇ',
      'ଅଗଷ୍ଟ',
      'ସେପ୍ଟେମ୍ବର',
      'ଅକ୍ଟୋବର',
      'ନଭେମ୍ବର',
      'ଡିସେମ୍ବର'
    ],
    weekdays: ['ରବିବାର', 'ସୋମବାର', 'ମଙ୍ଗଳବାର', 'ବୁଧବାର', 'ଗୁରୁବାର', 'ଶୁକ୍ରବାର', 'ଶନିବାର'],
    weekdaysShort: ['ରବି', 'ସୋମ', 'ମଙ୍ଗଳ', 'ବୁଧ', 'ଗୁରୁ', 'ଶୁକ୍ର', 'ଶନି'],
    am: 'AM',
    pm: 'PM',
    short: '{wd}, {mon} {d}',
    shortYear: '{wd}, {mon} {d}, {y}',
    long: '{WD}, {MON} {d}, {y}',
    dayMonth: '{MON} {d}',
    time12: '{h}:{mm} {p}'
  },
  as: {
    months: [
      'জানুৱাৰী',
      'ফেব্ৰুৱাৰী',
      'মাৰ্চ',
      'এপ্ৰিল',
      'মে’',
      'জুন',
      'জুলাই',
      'আগষ্ট',
      'ছেপ্তেম্বৰ',
      'অক্টোবৰ',
      'নৱেম্বৰ',
      'ডিচেম্বৰ'
    ],
    monthsShort: ['জানু', 'ফেব্ৰু', 'মাৰ্চ', 'এপ্ৰিল', 'মে’', 'জুন', 'জুলাই', 'আগ', 'ছেপ্তে', 'অক্টো', 'নৱে', 'ডিচে'],
    weekdays: ['দেওবাৰ', 'সোমবাৰ', 'মঙ্গলবাৰ', 'বুধবাৰ', 'বৃহস্পতিবাৰ', 'শুক্ৰবাৰ', 'শনিবাৰ'],
    weekdaysShort: ['দেও', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্ৰ', 'শনি'],
    am: 'পূৰ্বাহ্ন',
    pm: 'অপৰাহ্ন',
    short: '{wd}, {d} {mon}',
    shortYear: '{wd}, {d} {mon} {y}',
    long: '{WD}, {d} {MON}, {y}',
    dayMonth: '{d} {MON}',
    time12: '{p} {h}.{mm}'
  },
  pa: {
    months: ['ਜਨਵਰੀ', 'ਫ਼ਰਵਰੀ', 'ਮਾਰਚ', 'ਅਪ੍ਰੈਲ', 'ਮਈ', 'ਜੂਨ', 'ਜੁਲਾਈ', 'ਅਗਸਤ', 'ਸਤੰਬਰ', 'ਅਕਤੂਬਰ', 'ਨਵੰਬਰ', 'ਦਸੰਬਰ'],
    monthsShort: ['ਜਨ', 'ਫ਼ਰ', 'ਮਾਰਚ', 'ਅਪ੍ਰੈ', 'ਮਈ', 'ਜੂਨ', 'ਜੁਲਾ', 'ਅਗ', 'ਸਤੰ', 'ਅਕਤੂ', 'ਨਵੰ', 'ਦਸੰ'],
    weekdays: ['ਐਤਵਾਰ', 'ਸੋਮਵਾਰ', 'ਮੰਗਲਵਾਰ', 'ਬੁੱਧਵਾਰ', 'ਵੀਰਵਾਰ', 'ਸ਼ੁੱਕਰਵਾਰ', 'ਸ਼ਨੀਵਾਰ'],
    weekdaysShort: ['ਐਤ', 'ਸੋਮ', 'ਮੰਗਲ', 'ਬੁੱਧ', 'ਵੀਰ', 'ਸ਼ੁੱਕਰ', 'ਸ਼ਨੀ'],
    am: 'AM',
    pm: 'PM',
    short: '{wd}, {d} {mon}',
    shortYear: '{wd}, {d} {mon} {y}',
    long: '{WD}, {d} {MON} {y}',
    dayMonth: '{MON} {d}',
    time12: '{h}:{mm} {p}'
  }
}
