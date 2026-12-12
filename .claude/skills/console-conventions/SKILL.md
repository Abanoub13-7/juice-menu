---
name: console-conventions
description: The rules every console and platform screen in juice-menu follows - Arabic only, the voice, light/dark theming, and shop scoping. Read before writing any console copy or styling.
---

# Console conventions

## Arabic, always
Every console, platform, login and account screen is Arabic and RTL. There is no English UI and no
language toggle to add. `localStorage['juice-menu-language']` exists for the customer menu only; do not
key console copy off it. Numbers, phone numbers, IBANs and prices stay `dir="ltr"` inside their field.

## Voice
- Everyday Egyptian Arabic, the way the owner speaks: "اتغيّرت", "جرّب تاني", "مش ظاهر".
- **Exception: owner-facing subscription wording.** Countdown, renewal warning, grace and the daily
  reminder are formal فصحى, because they are about money and a deadline: "اشتراكك ينتهي بعد ٥ أيام".
  The file to look at is `src/lib/renewal.ts` and the strings it feeds.
- Errors say what happened and what to do next, not "حدث خطأ". If the server refused something, name
  the refusal; a generic line where a specific one exists is a bug.

## Light and dark
- The console theme lives on `<html data-console-theme="light|dark">`, set by
  `src/lib/consoleTheme.ts` + `ConsoleThemeSync`. Choice is `auto` (follows the device), `light` or
  `dark`, remembered under `localStorage['juice-menu-console-theme']`.
- Only console, platform, driver, login, shops and account paths are themed (`isConsolePath`). The
  customer menu keeps its own look and must never inherit the console theme.
- Colour classes for the console go in `src/console-theme.css`. It maps a fixed set of opacity steps
  per colour; a step that is not mapped (for example `/80`) silently does nothing in the light theme.
  Add the mapping when you add the class.
- **Check every console change in both themes** on a phone-sized viewport.

## Scoping
- A shop's console shows that shop and nothing else: `useShopPath()` builds every console link, and
  queries go through the shop-scoped RPCs, never a bare table read that could cross shops.
- The platform console is the only place that lists every shop, and it is reachable only by a platform
  admin with two-step done (see `security-rules`).
- An empty state is a sentence with the next action in it, not a blank panel.

## Numbers and money
Prices are `ج.م` by default (`currency_label` per shop), formatted with the shop's own label. A count
of days is a real date difference against **Cairo today**, not a naive `now()` difference: use the backend serving state for access and count warning windows in calendar days, not hours.
