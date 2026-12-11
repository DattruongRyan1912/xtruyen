const bangkokNumber = new Intl.NumberFormat("th-TH");
const bangkokDate = new Intl.DateTimeFormat("th-TH", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Bangkok",
});
const bangkokDateTime = new Intl.DateTimeFormat("th-TH", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bangkok",
});

export function formatThaiNumber(value: number): string {
  return bangkokNumber.format(Number.isFinite(value) ? value : 0);
}

export function formatThaiDate(dateInput?: string | Date): string {
  if (!dateInput) return "";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";
  return bangkokDate.format(date);
}

export function formatThaiDateTime(dateInput?: string | Date): string {
  if (!dateInput) return "";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";
  return bangkokDateTime.format(date);
}

export function formatTaxonomySlugLabel(slug: string): string {
  const known: Record<string, string> = {
    "tien-hiep": "กำลังภายใน · เซียน",
    "huyen-huyen": "แฟนตาซี · ต่างโลก",
    "khoa-huyen": "ไซไฟ · อนาคต",
    "lich-su": "ย้อนยุค · ประวัติศาสตร์",
    "ngon-tinh": "โรแมนติก",
    "phieu-luu": "ผจญภัย",
    "trinh-tham": "สืบสวนสอบสวน",
    "do-thi": "ร่วมสมัย · เมืองใหญ่",
    "fantasy": "แฟนตาซี · ต่างโลก",
    "xianxia": "กำลังภายใน · เซียน",
    audio: "นิยายเสียง",
  };
  if (known[slug]) return known[slug];
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const NON_THAI_LATIN_DIACRITIC_RE = /[\u00C0-\u024F\u1EA0-\u1EF9]/;

export function localizeTaxonomy<T extends { slug: string; name: string }>(item: T): T {
  const known = formatTaxonomySlugLabel(item.slug);
  if (known !== item.slug.split("-").filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ")) {
    return { ...item, name: known };
  }
  if (item.name && !NON_THAI_LATIN_DIACRITIC_RE.test(item.name)) {
    return item;
  }
  return { ...item, name: known };
}

export const TH_COPY = {
  brand: {
    name: "NovellaThai",
    tagline: "คลังนิยายออนไลน์และนิยายเสียงภาษาไทย",
    description:
      "สำรวจนิยายแปล นิยายแต่ง ติดตามตอนใหม่ล่าสุด และรับฟังนิยายเสียงบน NovellaThai",
    summaryFallback: "เรื่องย่อกำลังอัปเดตบน NovellaThai",
    authorFallback: "ไม่ระบุผู้แต่ง",
  },
  nav: {
    home: "หน้าแรก",
    catalog: "คลังนิยาย",
    audio: "นิยายเสียง",
    history: "ประวัติการอ่าน",
    account: "บัญชีผู้ใช้",
    feedback: "แจ้งปัญหา / ข้อเสนอแนะ",
  },
  errors: {
    notFoundCode: "404",
    notFoundTitle: "ไม่พบหน้าที่ต้องการ",
    notFoundBody: "นิยาย ตอน หรือหน้าที่คุณกำลังค้นหาอาจถูกลบ ย้าย หรือไม่มีอยู่ในระบบ",
    storyNotFound: "ไม่พบนิยายเรื่องนี้",
    chapterNotFound: "ไม่พบตอนนี้",
    genericTitle: "เกิดข้อผิดพลาดชั่วคราว",
    genericBody: "ระบบไม่สามารถโหลดหน้านี้ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง",
    retry: "ลองใหม่อีกครั้ง",
    backHome: "กลับสู่หน้าแรก",
    backCatalog: "สำรวจคลังนิยาย",
    loading: "กำลังโหลดเนื้อหา…",
    navLoading: "กำลังโหลด...",
  },
  catalog: {
    eyebrow: "สำรวจคลัง",
    title: "คลังนิยายทั้งหมด",
    subtitle: "เลือกเรียงลำดับหรือกรองสถานะ เพื่อค้นหานิยายที่ตรงใจคุณ",
    sortLabel: "เรียงตาม",
    sortOptions: {
      latest: "อัปเดตล่าสุด",
      hot: "มาแรง",
      views: "ยอดอ่านสูงสุด",
      chapters: "จำนวนตอน",
    },
    statusLabel: "สถานะ",
    statusOptions: {
      all: "ทั้งหมด",
      ongoing: "ยังไม่จบ",
      completed: "จบแล้ว",
      paused: "หยุดชั่วคราว",
    },
    filterSubmit: "กรองรายการ",
  },
  story: {
    eyebrow: "รายละเอียดนิยาย",
    authorLabel: "ผู้แต่ง:",
    audioBadge: "นิยายเสียง",
    chaptersUnit: "ตอน",
    viewsUnit: "ครั้ง",
    updatedPrefix: "อัปเดต",
    readFirst: "อ่านตั้งแต่ตอนแรก",
    readLatest: "อ่านตอนล่าสุด",
    tocEyebrow: "สารบัญ",
    tocTitle: "รายชื่อตอน",
    emptyChapters: "ยังไม่มีตอนที่เผยแพร่ในขณะนี้",
    genresTitle: "หมวดหมู่",
    tagsTitle: "แท็ก",
  },
  chapter: {
    chapterPrefix: "ตอนที่",
    wordUnit: "คำ",
    searchAria: "ค้นหาในรายชื่อตอน",
    searchPlaceholder: "ค้นหาตอน…",
    sortLabel: "เรียงลำดับ",
    sortOldest: "ตอนแรกไปล่าสุด",
    sortNewest: "ตอนล่าสุดก่อน",
    emptySearch: "ไม่พบตอนที่ตรงกับคำค้นหา",
    prev: "ตอนก่อนหน้า",
    next: "ตอนถัดไป",
    fallbackContent: "กำลังอัปเดตเนื้อหาตอนนี้…",
  },
  audio: {
    eyebrow: "โหมดเสียงบรรยาย",
    title: "นิยายเสียง",
    subtitle: "เลือกฟังนิยายเสียงอ่านตามจังหวะของคุณ พร้อมตัวอย่างเสียงบรรยายคุณภาพสูง",
    moreLink: "ดูนิยายเสียงเพิ่มเติมในคลัง →",
    playerEyebrow: "ฟังนิยาย",
    playerTitle: "เครื่องเล่นเสียงอ่านประจำตอน",
    playerDesc: "เสียงบรรยาย Neural สร้างครั้งเดียวและจัดเก็บไว้ ฟังซ้ำได้ทันที",
    selectChapter: "เลือกตอน",
    selectVoice: "เสียงบรรยาย",
    unsupported: "เบราว์เซอร์ไม่รองรับการเล่นเสียง",
  },
  taxonomy: {
    genreEyebrow: "หมวดหมู่",
    genreSubtitle: "รวมนิยายคัดสรรในหมวดหมู่นี้บน NovellaThai",
    tagEyebrow: "แท็ก / คอลเลกชัน",
    tagSubtitle: "รวมนิยายที่จัดกลุ่มตามหัวข้อนี้บน NovellaThai",
    backToCatalog: "← กลับสู่คลังนิยาย",
  },
  pagination: {
    ariaLabel: "เปลี่ยนหน้า",
    prev: "← ก่อนหน้า",
    next: "ถัดไป →",
    pageOf: (page: number, total: number) => `หน้า ${formatThaiNumber(page)} / ${formatThaiNumber(total)}`,
  },
  account: {
    metaTitle: "บัญชีผู้ใช้",
    metaDescription: "เข้าสู่ระบบ จัดการบุ๊กมาร์ก การแจ้งเตือน และการตั้งค่าการอ่านบน NovellaThai",
    eyebrow: "บัญชีผู้ใช้",
    loginTitle: "เข้าสู่ระบบ",
    registerTitle: "สร้างบัญชีใหม่",
    guestSubtitle:
      "ความคืบหน้าการอ่านยังคงบันทึกไว้บนอุปกรณ์นี้ เข้าสู่ระบบเพื่อซิงก์บุ๊กมาร์ก การตั้งค่า และประวัติของคุณ",
    emailLabel: "อีเมล",
    passwordLabel: "รหัสผ่าน",
    submitLogin: "เข้าสู่ระบบ",
    submitRegister: "สมัครสมาชิก",
    submitting: "กำลังดำเนินการ…",
    switchToRegister: "ยังไม่มีบัญชี? สมัครสมาชิก",
    switchToLogin: "มีบัญชีอยู่แล้ว? เข้าสู่ระบบ",
    welcomeTitle: "สวัสดี",
    rolePrefix: "บทบาท",
    logout: "ออกจากระบบ",
    preferencesTitle: "ตั้งค่าบัญชี",
    themeLabel: "ธีมหน้าจอ",
    themeSystem: "ตามระบบ",
    themeLight: "สว่าง",
    themeDark: "มืด",
    languageLabel: "ภาษาการแสดงผล",
    languagePrimary: "ภาษาหลักของระบบ (ค่าเริ่มต้น)",
    languageEnglish: "English",
    notificationsLabel: "รับการแจ้งเตือนตอนใหม่",
    savePreferences: "บันทึกการตั้งค่า",
    savingPreferences: "กำลังบันทึก…",
    bookmarksTitle: "นิยายที่บันทึกไว้",
    bookmarksEmpty: "ยังไม่มีนิยายที่บันทึกไว้",
    notificationsTitle: "การแจ้งเตือน",
    notificationsEmpty: "ยังไม่มีการแจ้งเตือน",
    openHistory: "เปิดประวัติการอ่าน",
    exploreStories: "สำรวจคลังนิยาย",
  },
  feedback: {
    metaTitle: "แจ้งปัญหาและข้อเสนอแนะ",
    metaDescription: "ส่งข้อเสนอแนะ แจ้งข้อผิดพลาด หรือแนะนำนิยายใหม่ให้ทีมงาน NovellaThai",
    eyebrow: "ติดต่อเรา",
    title: "แจ้งปัญหาและข้อเสนอแนะ",
    subtitle: "บอกให้เรารู้ว่าส่วนใดใช้งานได้ดี สิ่งที่ควรปรับปรุง หรือเรื่องที่อยากอ่านเพิ่มเติม",
    emailLabel: "อีเมล (ไม่บังคับ)",
    categoryLabel: "ประเภท",
    categories: {
      suggestion: "ข้อเสนอแนะ",
      bug: "แจ้งข้อผิดพลาด",
      content: "เนื้อหานิยาย",
      other: "อื่นๆ",
    },
    bodyLabel: "รายละเอียด",
    submit: "ส่งข้อเสนอแนะ",
    submitting: "กำลังส่ง…",
    success: "ได้รับข้อมูลของคุณเรียบร้อยแล้ว ขอบคุณสำหรับคำแนะนำ!",
    error: "ไม่สามารถส่งข้อเสนอแนะได้ในขณะนี้",
  },
  history: {
    metaTitle: "ประวัติการอ่าน",
    metaDescription: "ติดตามความคืบหน้าและนิยายที่อ่านล่าสุดบนอุปกรณ์ของคุณบน NovellaThai",
  },
} as const;
