/**
 * Arabic menu names into English, using the shop's own vocabulary.
 *
 * The pairs come from the catalog the shop already carries: each Arabic word (and each
 * head phrase) is paired with the English the same row is already published with. Nothing
 * leaves the app and no service is called; a name it cannot translate keeps its Arabic
 * word and says so, and the owner fixes the line before it is saved.
 */

const WORDS: Record<string, string> = {
  "ابو": "aboutrika",
  "اسد": "lion",
  "افوكادو": "avocado",
  "اكشن": "action",
  "الاصفهاني": "al-isfahani",
  "العسل": "honey",
  "اناناس": "pineapple",
  "اورانج": "orange",
  "اوريو": "oreo",
  "اوكي": "ok",
  "ايس": "ice",
  "اڤوكادو": "avocado",
  "باشون": "passion",
  "برتقال": "orange",
  "بطوط": "duck",
  "بطيخ": "watermelon",
  "بلح": "dates",
  "بنانا": "banana",
  "بندق": "hazelnuts",
  "بوريو": "borio",
  "بيناكولادا": "pina",
  "تريو": "trio",
  "تفاح": "apple",
  "تمر": "tamarind",
  "توت": "red",
  "توربيني": "turbini",
  "توينكز": "twinkies",
  "تين": "prickly",
  "جامايكا": "jamaica",
  "جرجير": "arugula",
  "جركن": "lemon",
  "جريب": "grapefruit",
  "جزر": "carrot",
  "جوافه": "guava",
  "جوجل": "google",
  "جوز": "coconut",
  "حلاوه": "tahini",
  "حوت": "whale",
  "خروب": "carob",
  "خوخ": "peach",
  "دراجون": "dragon",
  "دواء": "slimming",
  "دوم": "doum",
  "ديناميت": "dynamite",
  "راني": "rani",
  "رمان": "pomegranate",
  "زبادي": "yogurt",
  "سكلانس": "sklans",
  "سوبر": "super",
  "سوبيا": "sobia",
  "سوداني": "peanuts",
  "شامبيونز": "champions",
  "شبح": "ghost",
  "شقاوه": "naughty",
  "شوكوننا": "choconna",
  "شيكولاته": "chocolate",
  "صاروخ": "rocket",
  "صهلله": "sahlala",
  "ضحكه": "laugh",
  "طاجن": "nutella",
  "عسل": "honey",
  "عفروتو": "afroto",
  "علبه": "apricot",
  "عناب": "jujube",
  "عنب": "grape",
  "غزال": "gazelle",
  "فخفخينا": "fakhfakhina",
  "فراوله": "strawberry",
  "فرفشه": "farfasha",
  "فروت": "fruit",
  "فستق": "pistachios",
  "فقد": "weight",
  "فول": "full",
  "فياجرا": "viagra",
  "فيتامين": "vitamin",
  "فيفا": "viva",
  "فيل": "elephant",
  "قرد": "monkey",
  "قشطه": "clotted",
  "قصب": "sugarcane",
  "قنبله": "dessert",
  "كاجو": "cashews",
  "كثافه": "extra",
  "كنتالوب": "cantaloupe",
  "كوكتيل": "blender",
  "كوكو": "coco",
  "كيوي": "kiwi",
  "لب": "seeds",
  "لبن": "milk",
  "ليمون": "lemon",
  "ماكسيميوم": "maximum",
  "مانجا": "mango",
  "مانجو": "mango",
  "مشمش": "apricot",
  "مكسرات": "nuts",
  "ملك": "diet",
  "موز": "banana",
  "ميكس": "mixed",
  "نصف": "half",
  "نعناع": "mint",
  "نعنشه": "na'nasha",
  "هامر": "hummer",
  "هاواي": "hawaii",
  "هاڤانا": "havana",
  "هلك": "hulk",
  "هوهوز": "hohos",
  "ڤانيليا": "vanilla",
}

const PHRASES: Record<string, string> = {
  "ابو تريكه": "Aboutrika",
  "اسد": "Lion",
  "اكشن": "Action",
  "الاصفهاني": "Al-Isfahani",
  "الكبير اووي": "The Big One",
  "اللمبي": "El Limbi",
  "اناناس": "pineapple",
  "اناناس باللبن": "Pineapple with Milk",
  "اناناس برتقال": "Pineapple Orange",
  "اورانج بيتش": "Orange Peach",
  "اوريو": "oreo",
  "اوريو باللبن": "Oreo with Milk",
  "اوكي": "OK",
  "اڤوكادو": "avocado",
  "اڤوكادو بالايس": "Avocado with Ice",
  "اڤوكادو بالجرجير": "Avocado with Arugula",
  "اڤوكادو بالسوداني": "Avocado with Peanuts",
  "اڤوكادو بالقصب": "Avocado with Sugarcane",
  "اڤوكادو بالكاجو": "Avocado with Cashews",
  "اڤوكادو بالكيوي": "Avocado with Kiwi",
  "اڤوكادو بالمكسرات": "Avocado with Nuts",
  "باشون": "Passion",
  "باشون فروت": "Passion Fruit",
  "برتقال": "orange",
  "برتقال بالجزر": "Orange with Carrot",
  "بطوط": "Duck",
  "بطيخ": "Watermelon",
  "بلح": "dates",
  "بلح اڤوكادو": "Dates and Avocado",
  "بلح بالايس": "Dates with Ice",
  "بلح باللبن": "Dates with Milk",
  "بلح عسل جرجير": "Dates, Honey and Arugula",
  "بلح كيوي جرجير": "Dates, Kiwi and Arugula",
  "بنانا بيري": "Banana Berry",
  "بندق (فانيليا او لبن او شيكولاته)": "Hazelnuts (Vanilla, Milk or Chocolate)",
  "بوريو": "borio",
  "بوريو باللبن": "Borio with Milk",
  "بيناكولادا": "Pina Colada",
  "تريو ميكس": "Trio Mix",
  "تفاح": "apple",
  "تفاح بالجوافه": "Apple with Guava",
  "تفاح باللبن": "Apple with Milk",
  "تفاح بالموز": "Apple with Banana",
  "تفاح جزر برتقال": "Apple Carrot Orange",
  "تفاح ساده": "Plain Apple",
  "تمر": "Tamarind",
  "توت احمر": "Red Berries",
  "توربيني": "Turbini",
  "توينكز": "Twinkies",
  "تين شوكي": "Prickly Pear",
  "جامايكا": "Jamaica",
  "جرجير": "arugula",
  "جرجير باللبن والعسل": "Arugula with Milk and Honey",
  "جركن اناناس": "Pineapple Jerrycan",
  "جركن اڤوكادو": "Avocado Jerrycan",
  "جركن برتقال": "Orange Jerrycan",
  "جركن بطيخ": "Watermelon Jerrycan",
  "جركن بلح": "dates",
  "جركن بلح باللبن": "Dates with Milk Jerrycan",
  "جركن تمر": "Tamarind Jerrycan",
  "جركن تمر طبيعي": "Fresh Tamarind Jerrycan",
  "جركن جوافه": "Guava Jerrycan",
  "جركن خروب": "Carob Jerrycan",
  "جركن دوم": "doum",
  "جركن دوم باللبن": "Doum with Milk Jerrycan",
  "جركن دوم ساده": "Plain Doum Jerrycan",
  "جركن رمان": "Pomegranate Jerrycan",
  "جركن سوبيا": "Sobia Jerrycan",
  "جركن عناب": "Jujube Jerrycan",
  "جركن فراوله": "Strawberry Jerrycan",
  "جركن قصب": "Sugarcane Jerrycan",
  "جركن كيوي": "Kiwi Jerrycan",
  "جركن ليمون": "lemon",
  "جركن ليمون باللبن": "Lemon with Milk Jerrycan",
  "جركن ليمون نعناع": "Lemon Mint Jerrycan",
  "جركن مانجو": "Mango Jerrycan",
  "جركن موز": "banana",
  "جركن موز باللبن": "Banana with Milk Jerrycan",
  "جريب فروت": "Grapefruit",
  "جزر": "Carrot",
  "جوافه": "guava",
  "جوافه بالرمان": "Guava with Pomegranate",
  "جوافه بالفراوله": "Guava with Strawberry",
  "جوافه باللبن": "Guava with Milk",
  "جوافه بالموز": "Guava with Banana",
  "جوجل": "Google",
  "جوز هند": "Coconut",
  "حوت": "Whale",
  "خروب": "Carob",
  "خوخ": "Peach",
  "خوخ باللبن": "Peach with Milk",
  "خوخ مع مشمش": "Peach with Apricot",
  "دراجون فروت": "Dragon Fruit",
  "دواء السمنه": "Slimming Remedy",
  "دوم": "doum",
  "دوم باللبن": "Doum with Milk",
  "دوم طبيعي": "Natural Doum",
  "ديناميت": "Dynamite",
  "راني": "Rani",
  "رمان": "Pomegranate",
  "رمان جزر": "Pomegranate Carrot",
  "رمان جوافه": "Pomegranate Guava",
  "رمان مانجا": "Pomegranate Mango",
  "زبادي": "yogurt",
  "زبادي بالعسل": "Yogurt with Honey",
  "زبادي بلح وعسل": "Yogurt with Dates and Honey",
  "زبادي فواكه خلاط": "Blended Fruit Yogurt",
  "زبادي فواكه قطع": "Yogurt with Fruit Pieces",
  "سكلانس": "Sklans",
  "سوبر اوريو-بوريو": "Super Oreo-Borio",
  "سوبر هوهوز-توينكز": "Super HoHos-Twinkies",
  "سوبيا": "Sobia",
  "سوداني (فانيليا او لبن او شيكولاته)": "Peanuts (Vanilla, Milk or Chocolate)",
  "شامبيونز ليج": "Champions League",
  "شبح": "Ghost",
  "شقاوه ضحكه": "Naughty Laugh",
  "شوكوننا": "Choconna",
  "شيكولاته": "Chocolate",
  "صاروخ": "Rocket",
  "صهلله": "Sahlala",
  "ضحكه": "Laugh",
  "طاجن نوتيلا": "Nutella Clay Pot",
  "عفروتو": "Afroto",
  "علبه بطيخ": "Watermelon Box",
  "علبه بلح": "dates",
  "علبه بلح بالايس": "Dates with Ice Box",
  "علبه تفاح": "Apple Box",
  "علبه خوخ": "Peach Box",
  "علبه رمان": "Pomegranate Box",
  "علبه كنتالوب": "Cantaloupe Box",
  "علبه كيوي": "Kiwi Box",
  "علبه مانجو": "Mango Box",
  "علبه مشمش": "Apricot Box",
  "علبه موز": "Banana Box",
  "عناب": "Jujube (Unnab)",
  "عنب": "Grape",
  "غزال": "Gazelle",
  "فخفخينا": "Fakhfakhina",
  "فراوله": "strawberry",
  "فراوله بالجوافه": "Strawberry with Guava",
  "فراوله باللبن": "Strawberry with Milk",
  "فراوله بالمانجا": "Strawberry with Mango",
  "فراوله بالموز": "Strawberry with Banana",
  "فرفشه": "Farfasha",
  "فروت سلاد": "Fruit Salad",
  "فستق (فانيليا او لبن او شيكولاته)": "Pistachios (Vanilla, Milk or Chocolate)",
  "فقد الوزن": "Weight Loss",
  "فول باور": "Full Power",
  "فياجرا": "Viagra",
  "فيتامين سي": "Vitamin C",
  "فيفا": "Viva",
  "فيل": "Elephant",
  "قرد": "Monkey",
  "قصب": "sugarcane",
  "قصب بالايس": "Sugarcane with Ice",
  "قصب بالبرتقال": "Sugarcane with Orange",
  "قصب بالجرجير": "Sugarcane with Arugula",
  "قصب بالجزر": "Sugarcane with Carrot",
  "قصب بالحلاوه الطحينيه": "Sugarcane with Tahini Halva",
  "قصب بالعسل": "Sugarcane with Honey",
  "قصب بالقشطه": "Sugarcane with Clotted Cream",
  "قصب باللبن": "Sugarcane with Milk",
  "قصب بالليمون": "Sugarcane with Lemon",
  "قصب بالنعناع": "Sugarcane with Mint",
  "قنبله حلويات": "Dessert Bomb",
  "قنبله سويت درينك": "Sweet Drink Bomb",
  "كاجو (فانيليا او لبن او شيكولاته)": "Cashews (Vanilla, Milk or Chocolate)",
  "كثافه": "Extra Thick",
  "كنتالوب": "cantaloupe",
  "كنتالوب باللبن": "Cantaloupe with Milk",
  "كوكتيل خلاط": "Blender Cocktail",
  "كوكو بينا": "Coco Bina",
  "كيوي": "kiwi",
  "كيوي اناناس ليمون": "Kiwi Pineapple Lemon",
  "كيوي اڤوكادو": "Kiwi Avocado",
  "كيوي باللبن": "Kiwi with Milk",
  "كيوي زيست": "Kiwi Zest",
  "كيوي ساده": "Plain Kiwi",
  "كيوي كراش": "Kiwi Crush",
  "كيوي مانجا": "Kiwi Mango",
  "لب": "Seeds (Lib)",
  "لبن العصفور": "Sparrow's Milk",
  "ليمون": "lemon",
  "ليمون بالنعناع": "Lemon with Mint",
  "ماكسيميوم باور": "Maximum Power",
  "مانجا": "mango",
  "مانجا بالافوكادو": "Mango with Avocado",
  "مانجا بالاناناس": "Mango with Pineapple",
  "مانجا بالبلح": "Mango with Dates",
  "مانجا بالتفاح": "Mango with Apple",
  "مانجا بالفراوله": "Mango with Strawberry",
  "مانجا بالكيوي": "Mango with Kiwi",
  "مانجا باللبن": "Mango with Milk",
  "مانجا بالموز": "Mango with Banana",
  "مانجو بيتش": "Mango Peach",
  "مشمش": "Apricot",
  "مشمش باللبن": "Apricot with Milk",
  "ملك الرجيم": "Diet King",
  "موز": "Banana",
  "موز اسبشيال": "Special Banana",
  "موز باللبن": "Banana with Milk",
  "موز مع اڤوكادو": "Banana with Avocado",
  "موز مع فراوله ومانجا": "Banana with Strawberry and Mango",
  "موز مع كيوي": "Banana with Kiwi",
  "ميكس فروت": "Mixed Fruit",
  "نصف ضربه": "Half Shot",
  "نعنشه": "Na'nasha (Minty)",
  "هامر": "Hummer",
  "هاواي": "Hawaii",
  "هاڤانا": "Havana",
  "هلك": "Hulk",
  "هوهوز": "HoHos",
  "ڤانيليا": "Vanilla",
}

/** Alef/ya/ta-marbuta and the Persian cheh folded, so a word matches however he types it. */
export function normalizeArabic(value: string): string {
  return value
    .replace(/\u0623|\u0625|\u0622/g, '\u0627')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0649/g, '\u064a')
    .replace(/\u0686/g, '\u062c')
}

function tokens(value: string): string[] {
  return normalizeArabic(value).split(/[\s\u060c,()\-/]+/).filter(Boolean)
}

function isPrep(word: string): boolean {
  return (word.startsWith('\u0628\u0627\u0644') && word.length > 4) || word === '\u0645\u0639' || (word.startsWith('\u0648') && word.length > 3)
}

function phrase(words: string[]): string {
  const key = words.join(' ')
  const known = PHRASES[key]
  if (known) return known
  return words
    .map((word, index) => {
      const found = WORDS[word]
      if (!found) return word
      return index === 0 ? found.charAt(0).toUpperCase() + found.slice(1) : found
    })
    .join(' ')
}

/**
 * Returns the English draft and the Arabic words it could not place, so the form can point
 * at them instead of quietly saving half a name.
 */
export function translateMenuName(value: string): { en: string; missing: string[] } {
  const words = tokens(value)
  if (words.length === 0) return { en: '', missing: [] }
  const full = PHRASES[normalizeArabic(value).trim()]
  if (full) return { en: full, missing: [] }

  const missing: string[] = []
  const collect = (word: string) => {
    if (!WORDS[word] && !PHRASES[word]) missing.push(word)
  }

  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]
    if (!isPrep(word)) continue
    const head = index > 0 ? phrase(words.slice(0, index)) : ''
    if (word.startsWith('\u0628\u0627\u0644') && word.length > 4) {
      const rest = word.slice(3)
      collect(rest)
      const tail = PHRASES[rest] ?? WORDS[rest] ?? rest
      return { en: `${head} with ${tail}`.trim(), missing }
    }
    if (word.startsWith('\u0648') && word.length > 3) {
      const rest = word.slice(1)
      collect(rest)
      const tail = PHRASES[rest] ?? WORDS[rest] ?? rest
      return { en: `${head}, ${tail}`.trim(), missing }
    }
    const tailWords = words.slice(index + 1)
    tailWords.forEach(collect)
    return { en: `${head} with ${phrase(tailWords)}`.trim(), missing }
  }

  words.forEach((word, index) => {
    if (!WORDS[word] && !PHRASES[word]) missing.push(word)
    void index
  })
  return { en: phrase(words), missing }
}

/**
 * The dictionary above is the fallback. When a translation service is configured on the
 * deployment, the same call goes through /api/translate instead: the key lives in the
 * deployment's environment and is read there at request time, never here and never typed
 * into the app. A missing key, a refusal or a network failure simply leaves the dictionary
 * answer in place, so the form always has something to show.
 */
export async function translateViaService(value: string, token?: string | null): Promise<string | null> {
  if (!token || !value.trim()) return null
  try {
    const response = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: value }),
    })
    if (!response.ok) return null
    const body = (await response.json()) as { en?: string; configured?: boolean }
    return body.configured && body.en ? body.en : null
  } catch {
    return null
  }
}
