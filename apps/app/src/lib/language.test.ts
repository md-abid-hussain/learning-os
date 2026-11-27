import { describe, expect, it } from "vitest";
import { baseLanguage, detectConfidently, detectLanguage, isRtl, langAttrs, languageName } from "./language";

describe("detectLanguage", () => {
  it.each([
    ["en", "Operating Systems. Week 1 to 2: processes and threads. The scheduler is the part that decides which process runs next."],
    ["es", "Sistemas operativos. Semana 1: los procesos y los hilos. El planificador es la parte que decide qué proceso se ejecuta."],
    ["fr", "Systèmes d'exploitation. Semaine 1 : les processus et les threads. Le planificateur est la partie qui décide quel processus."],
    ["de", "Betriebssysteme. Woche 1: Prozesse und Threads. Der Scheduler ist der Teil, der entscheidet, welcher Prozess als nächstes läuft."],
    ["pt", "Sistemas operacionais. Semana 1: os processos e as threads. O escalonador é a parte que decide qual processo não executa."],
    ["hi", "ऑपरेटिंग सिस्टम। सप्ताह 1 से 2: प्रक्रियाएँ और थ्रेड। शेड्यूलर वह हिस्सा है जो तय करता है कि कौन सी प्रक्रिया चलेगी।"],
    ["ar", "نظم التشغيل. الأسبوع الأول: العمليات والخيوط. المجدول هو الجزء الذي يقرر أي عملية تعمل بعد ذلك."],
    ["fa", "سیستم عامل. هفته اول: پردازه‌ها و رشته‌ها. زمان‌بند بخشی است که تصمیم می‌گیرد چه پردازه‌ای اجرا شود، چگونه گچ."],
    ["ur", "آپریٹنگ سسٹم۔ پہلا ہفتہ: عمل اور تھریڈ۔ شیڈیولر وہ حصہ ہے جو فیصلہ کرتا ہے کہ ٹھیک کون سا عمل چلے گا۔"],
    ["zh", "操作系统。第一周:进程和线程。调度器是决定下一个运行哪个进程的部分。"],
    ["ja", "オペレーティングシステム。第1週:プロセスとスレッド。スケジューラは次に実行するプロセスを決める部分です。"],
    ["ko", "운영체제. 1주차: 프로세스와 스레드. 스케줄러는 다음에 실행할 프로세스를 결정하는 부분입니다."],
    ["ru", "Операционные системы. Неделя 1: процессы и потоки. Планировщик решает, какой процесс будет выполняться следующим."],
    ["uk", "Операційні системи. Тиждень 1: процеси та потоки. Планувальник вирішує, який процес їде виконуватися наступним, їх."],
    ["el", "Λειτουργικά συστήματα. Εβδομάδα 1: διεργασίες και νήματα. Ο χρονοδρομολογητής αποφασίζει ποια διεργασία θα τρέξει."],
    ["he", "מערכות הפעלה. שבוע 1: תהליכים וחוטים. המתזמן הוא החלק שמחליט איזה תהליך ירוץ הבא."],
    ["th", "ระบบปฏิบัติการ สัปดาห์ที่ 1 โปรเซสและเธรด ตัวจัดตารางเวลาคือส่วนที่ตัดสินใจว่าโปรเซสใดจะทำงานต่อไป"],
    ["bn", "অপারেটিং সিস্টেম। সপ্তাহ ১: প্রক্রিয়া এবং থ্রেড। শিডিউলার হল সেই অংশ যা সিদ্ধান্ত নেয় কোন প্রক্রিয়া চলবে।"],
  ])("%s", (code, text) => expect(detectLanguage(text)).toBe(code));

  it("falls back to English for short, mixed or empty text, and for numbers and code", () => {
    for (const text of ["", "ok", "x = 5", "3x + 5 = 20", "Algebra", "int main() { return 0; }"]) expect(detectLanguage(text)).toBe("en");
  });
  it("is not fooled by a few foreign words inside English", () => {
    expect(detectLanguage("In this unit we meet the Pythagorean theorem and the word Satz in the German textbook, which is the main idea of the course.")).toBe("en");
  });
});

describe("language names", () => {
  it("reads a tag's base language, with English as the safe default", () => {
    expect(baseLanguage("pt-BR")).toBe("pt");
    expect(baseLanguage("EN_us")).toBe("en");
    expect(baseLanguage("")).toBe("en");
    expect(baseLanguage("???")).toBe("en");
    expect(languageName("hi")).toBe("Hindi");
    expect(languageName("zh-Hans")).toBe("Chinese");
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });
});

describe("langAttrs", () => {
  it("adds lang (and dir for right-to-left) for other languages and nothing for English", () => {
    expect(langAttrs("en")).toEqual({});
    expect(langAttrs(undefined)).toEqual({});
    expect(langAttrs("hi")).toEqual({ lang: "hi" });
    expect(langAttrs("ar")).toEqual({ lang: "ar", dir: "rtl" });
    expect(langAttrs("pt-BR")).toEqual({ lang: "pt" });
  });
});

describe("detectConfidently (short messages)", () => {
  it("trusts a plain message in its language, and any non-Latin script", () => {
    expect(detectConfidently("Ich habe gerechnet: U = 12 V, R = 4 Ohm, also I = U / R = 3 A und P = U I = 36 W.")).toBe("de");
    expect(detectConfidently("¿Por qué restamos 3 en ambos lados de la ecuación?")).toBe("es");
    expect(detectConfidently("ओम का नियम समझाइए।")).toBe("hi");
  });
  it("does not trust a formula with a few words in it, a few words, or English", () => {
    for (const text of ["x = 5 i y = 3 w tym", "3x + 5 = 20", "Why do we subtract?", "R_L = R_th", "ok danke", ""]) expect(detectConfidently(text)).toBeNull();
  });
  it("lets one-letter symbols vote for nothing (they made a German line Polish)", () => {
    expect(detectLanguage("Ich habe gerechnet: U = 12 V, also I = U / R = 3 A und P = U I = 36 W.")).toBe("de");
  });
});
