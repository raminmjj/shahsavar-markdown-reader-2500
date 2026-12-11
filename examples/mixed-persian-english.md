# نمونهٔ نمایش فارسی و English

این سند برای بررسی متن ترکیبی، جدول‌ها، لینک‌ها و رنگ‌بندی کد آماده شده است.

## جهت پاراگراف و علائم

برای اجرای برنامه، دستور `cargo tauri dev` را بزنید.

شمارهٔ نسخهٔ **Rust (1.90)** را کنار عدد ۱۴۰۵ بررسی کنید، سپس فایل `src-tauri/tauri.conf.json` را باز کنید.

This English paragraph contains «سلام دنیا» and the number ۱۴۰۵, followed by a period.

Tauri در ابتدای این جمله آمده است (نسخهٔ ۲) تا حالت دستی راست‌به‌چپ را امتحان کنید.

در نسخهٔ ۲، جملهٔ بالا در حالت خودکار هم راست‌به‌چپ است. در خط‌های کوتاه زیر شمار واژه‌ها برابر است و واژهٔ اول جهت را تعیین می‌کند.

Rust عالی

عالی Rust

لینک مستقیم (https://v2.tauri.app/) و [راهنمای جهت پاراگراف](#جهت-پاراگراف-و-علائم) را در یک خط بررسی کنید.

> در این نقل‌قول، عبارت *Right to Left* و مسیر `C:\Users\Reader\example.md` در میان متن فارسی قرار گرفته‌اند.

1. ابتدا فایل `notes.md` را انتخاب کنید.
2. Check the English item next to the Persian ones.
3. سپس مقدار (۱۲۳) را بخوانید.

## تراز و اندازهٔ متن

از «تنظیمات خواندن» تراز دوطرفه را انتخاب کنید و بعد عرض پنجره یا اندازهٔ فونت را تغییر دهید. با این پاراگراف بلند می‌توانید ببینید که خط‌های کامل تا دو لبهٔ ستون کشیده می‌شوند و خط پایانی در سمت راست می‌ماند. واژه‌های English و Markdown در همان پاراگراف جهت خودشان را حفظ می‌کنند و با کوچک شدن پنجره جهت پایهٔ پاراگراف عوض نمی‌شود.

This longer paragraph lets you compare Justify with the default alignment in English. Its final line starts at the left edge, even when the paragraph contains a Persian phrase such as «خواندن متن ترکیبی». Change the font size to see how the text reflows at the same window width.

## جدول با متن ترکیبی

| عنوان | Description | مسیر یا مقدار |
| --- | --- | --- |
| باز کردن فایل | Read a local document | `examples/mixed-persian-english.md` |
| رنگ‌بندی کد | Rust, TypeScript, and JSON | نسخهٔ ۲ |
| English title | توضیح فارسی در ستون دوم | ۱۲۳ و `42` |

## بلوک‌های کد

بلوک اول یک کامنت فارسی و یک خط بلند دارد. آن را در پنجرهٔ باریک هم امتحان کنید.

```rust
fn main() {
    // پیام خوش‌آمدگویی با متن فارسی و English
    let message = "سلام از Rust";
    println!("{message}");
    let path = "examples/mixed-persian-english.md/a-deliberately-long-path-to-check-horizontal-scrolling-in-a-narrow-reader-window/example.md";
    println!("{path}");
}
```

```typescript
const documentName: string = "یادداشت.md";
console.log(`Opening ${documentName}`);
```

```json
{
  "language": "fa",
  "direction": "auto",
  "title": "سلام، Markdown!"
}
```

```
Unknown languages and unlabelled code stay readable.
این بلوک بدون نام زبان است.
```
