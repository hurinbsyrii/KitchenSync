export type CurrencyOption = {
  code: string;
  name: string;
  symbol?: string;
  aliases?: string[];
  priority: number;
};

const CURATED_CURRENCIES: Array<Omit<CurrencyOption, "priority">> = [
  {
    code: "MYR",
    name: "Malaysian Ringgit",
    symbol: "RM",
    aliases: ["RM", "RINGGIT", "MALAYSIA"],
  },
  {
    code: "SGD",
    name: "Singapore Dollar",
    symbol: "S$",
    aliases: ["S$", "SINGAPORE"],
  },
  {
    code: "USD",
    name: "US Dollar",
    symbol: "$",
    aliases: ["US$", "DOLLAR", "USA", "AMERICA"],
  },
  {
    code: "IDR",
    name: "Indonesian Rupiah",
    symbol: "Rp",
    aliases: ["RP", "RUPIAH", "INDONESIA"],
  },
  {
    code: "THB",
    name: "Thai Baht",
    symbol: "฿",
    aliases: ["BAHT", "THAILAND"],
  },
  {
    code: "PHP",
    name: "Philippine Peso",
    symbol: "₱",
    aliases: ["PESO", "PHILIPPINES"],
  },
  {
    code: "VND",
    name: "Vietnamese Dong",
    symbol: "₫",
    aliases: ["DONG", "VIETNAM"],
  },
  {
    code: "BND",
    name: "Brunei Dollar",
    symbol: "B$",
    aliases: ["B$", "BRUNEI"],
  },
  {
    code: "CNY",
    name: "Chinese Yuan",
    symbol: "¥",
    aliases: ["RMB", "YUAN", "RENMINBI", "CHINA"],
  },
  {
    code: "JPY",
    name: "Japanese Yen",
    symbol: "¥",
    aliases: ["YEN", "JAPAN"],
  },
  {
    code: "KRW",
    name: "South Korean Won",
    symbol: "₩",
    aliases: ["WON", "KOREA"],
  },
  {
    code: "HKD",
    name: "Hong Kong Dollar",
    symbol: "HK$",
    aliases: ["HK$", "HONG KONG"],
  },
  {
    code: "TWD",
    name: "New Taiwan Dollar",
    symbol: "NT$",
    aliases: ["NT$", "NTD", "TAIWAN"],
  },
  {
    code: "AUD",
    name: "Australian Dollar",
    symbol: "A$",
    aliases: ["A$", "AUSTRALIA"],
  },
  {
    code: "NZD",
    name: "New Zealand Dollar",
    symbol: "NZ$",
    aliases: ["NZ$", "NEW ZEALAND"],
  },
  {
    code: "INR",
    name: "Indian Rupee",
    symbol: "₹",
    aliases: ["RS", "RUPEE", "INDIA"],
  },
  {
    code: "EUR",
    name: "Euro",
    symbol: "€",
    aliases: ["EURO", "EUROPE"],
  },
  {
    code: "GBP",
    name: "British Pound",
    symbol: "£",
    aliases: ["POUND", "STERLING", "UK"],
  },
  {
    code: "CAD",
    name: "Canadian Dollar",
    symbol: "CA$",
    aliases: ["CA$", "CANADA"],
  },
  {
    code: "CHF",
    name: "Swiss Franc",
    symbol: "CHF",
    aliases: ["FRANC", "SWISS", "SWITZERLAND"],
  },
  {
    code: "AED",
    name: "UAE Dirham",
    symbol: "AED",
    aliases: ["DH", "DIRHAM", "UAE", "DUBAI"],
  },
  {
    code: "SAR",
    name: "Saudi Riyal",
    symbol: "SAR",
    aliases: ["SR", "RIYAL", "SAUDI"],
  },
  {
    code: "QAR",
    name: "Qatari Riyal",
    symbol: "QAR",
    aliases: ["QATAR"],
  },
  {
    code: "KWD",
    name: "Kuwaiti Dinar",
    symbol: "KWD",
    aliases: ["DINAR", "KUWAIT"],
  },
  {
    code: "BHD",
    name: "Bahraini Dinar",
    symbol: "BHD",
    aliases: ["BAHRAIN"],
  },
  {
    code: "OMR",
    name: "Omani Rial",
    symbol: "OMR",
    aliases: ["OMAN"],
  },
  {
    code: "PKR",
    name: "Pakistani Rupee",
    symbol: "₨",
    aliases: ["PAKISTAN"],
  },
  {
    code: "BDT",
    name: "Bangladeshi Taka",
    symbol: "৳",
    aliases: ["TAKA", "BANGLADESH"],
  },
  {
    code: "LKR",
    name: "Sri Lankan Rupee",
    symbol: "Rs",
    aliases: ["SRI LANKA"],
  },
  {
    code: "NPR",
    name: "Nepalese Rupee",
    symbol: "Rs",
    aliases: ["NEPAL"],
  },
  {
    code: "MMK",
    name: "Myanmar Kyat",
    symbol: "K",
    aliases: ["KYAT", "MYANMAR"],
  },
  {
    code: "KHR",
    name: "Cambodian Riel",
    symbol: "៛",
    aliases: ["RIEL", "CAMBODIA"],
  },
  {
    code: "LAK",
    name: "Lao Kip",
    symbol: "₭",
    aliases: ["KIP", "LAOS"],
  },
  {
    code: "MOP",
    name: "Macanese Pataca",
    symbol: "MOP$",
    aliases: ["MACAU", "PATACA"],
  },
  {
    code: "ZAR",
    name: "South African Rand",
    symbol: "R",
    aliases: ["RAND", "SOUTH AFRICA"],
  },
  {
    code: "BRL",
    name: "Brazilian Real",
    symbol: "R$",
    aliases: ["REAL", "BRAZIL"],
  },
  {
    code: "MXN",
    name: "Mexican Peso",
    symbol: "MX$",
    aliases: ["MEXICO"],
  },
  {
    code: "TRY",
    name: "Turkish Lira",
    symbol: "₺",
    aliases: ["LIRA", "TURKEY"],
  },
  {
    code: "SEK",
    name: "Swedish Krona",
    symbol: "kr",
    aliases: ["KRONA", "SWEDEN"],
  },
  {
    code: "NOK",
    name: "Norwegian Krone",
    symbol: "kr",
    aliases: ["KRONE", "NORWAY"],
  },
  {
    code: "DKK",
    name: "Danish Krone",
    symbol: "kr",
    aliases: ["DENMARK"],
  },
  {
    code: "PLN",
    name: "Polish Zloty",
    symbol: "zł",
    aliases: ["ZLOTY", "POLAND"],
  },
  {
    code: "CZK",
    name: "Czech Koruna",
    symbol: "Kč",
    aliases: ["KORUNA", "CZECH"],
  },
  {
    code: "HUF",
    name: "Hungarian Forint",
    symbol: "Ft",
    aliases: ["FORINT", "HUNGARY"],
  },
  {
    code: "ILS",
    name: "Israeli New Shekel",
    symbol: "₪",
    aliases: ["SHEKEL", "ISRAEL"],
  },
  {
    code: "EGP",
    name: "Egyptian Pound",
    symbol: "E£",
    aliases: ["EGYPT"],
  },
  {
    code: "NGN",
    name: "Nigerian Naira",
    symbol: "₦",
    aliases: ["NAIRA", "NIGERIA"],
  },
  {
    code: "KES",
    name: "Kenyan Shilling",
    symbol: "KSh",
    aliases: ["SHILLING", "KENYA"],
  },
];

function buildCurrencyList(): CurrencyOption[] {
  const map = new Map<string, CurrencyOption>();
  CURATED_CURRENCIES.forEach((item, index) => {
    map.set(item.code, { ...item, priority: index });
  });

  if (typeof Intl !== "undefined" && "supportedValuesOf" in Intl) {
    try {
      const displayNames =
        "DisplayNames" in Intl
          ? new Intl.DisplayNames(["en"], { type: "currency" })
          : null;
      const codes = Intl.supportedValuesOf("currency");
      for (const raw of codes) {
        const code = raw.toUpperCase();
        if (!/^[A-Z]{3}$/.test(code) || map.has(code)) continue;
        const label = displayNames?.of(code) ?? code;
        map.set(code, {
          code,
          name: label === code ? `${code} Currency` : label,
          priority: map.size + 100,
        });
      }
    } catch {
      // Fallback to curated list if Intl.supportedValuesOf is unavailable.
    }
  }

  return [...map.values()].sort((a, b) => a.priority - b.priority);
}

export const CURRENCIES: CurrencyOption[] = buildCurrencyList();
const CURRENCY_CODE_SET = new Set(CURRENCIES.map((c) => c.code));

export function isKnownCurrencyCode(code: string): boolean {
  return CURRENCY_CODE_SET.has(code.trim().toUpperCase());
}

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[a.length][b.length];
}

function sharedCharacterCount(a: string, b: string): number {
  const remaining = b.split("");
  let count = 0;
  for (const ch of a) {
    const idx = remaining.indexOf(ch);
    if (idx !== -1) {
      count += 1;
      remaining.splice(idx, 1);
    }
  }
  return count;
}

function samePositionCount(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let count = 0;
  for (let i = 0; i < len; i += 1) {
    if (a[i] === b[i]) count += 1;
  }
  return count;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i += 1;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}

export function scoreCurrencyMatch(
  option: CurrencyOption,
  rawQuery: string,
): number {
  const query = rawQuery.trim().toUpperCase();
  if (!query) return 100 - option.priority * 0.01;

  const letters = query.replace(/[^A-Z]/g, "").slice(0, 3);
  const { code, name, aliases = [] } = option;
  const upperName = name.toUpperCase();
  const priorityBonus = Math.max(0, 50 - option.priority) * 0.15;

  if (code === query || (letters.length === 3 && code === letters)) {
    return 1000 + priorityBonus;
  }

  if (
    aliases.some(
      (alias) =>
        alias.toUpperCase() === query ||
        (letters.length >= 2 && alias.toUpperCase() === letters),
    )
  ) {
    return 950 + priorityBonus;
  }

  if (letters.length > 0 && code.startsWith(letters)) {
    return 900 + letters.length * 10 + priorityBonus;
  }

  if (letters.length === 3) {
    const sortedCode = code.split("").sort().join("");
    const sortedLetters = letters.split("").sort().join("");
    if (sortedCode === sortedLetters) {
      return 860 + samePositionCount(code, letters) * 10 + priorityBonus;
    }

    const samePos = samePositionCount(code, letters);
    if (samePos === 2) {
      return 820 + (code[0] === letters[0] ? 15 : 0) + priorityBonus;
    }

    const dist = levenshtein(code, letters);
    if (dist === 1) {
      return 780 + (code[0] === letters[0] ? 15 : 0) + priorityBonus;
    }

    const shared = sharedCharacterCount(code, letters);
    if (shared >= 2) {
      return (
        680 + samePos * 25 + (code[0] === letters[0] ? 20 : 0) + priorityBonus
      );
    }
  }

  if (letters.length === 2) {
    if (isSubsequence(letters, code)) {
      return 740 + (code[0] === letters[0] ? 20 : 0) + priorityBonus;
    }
    const shared = sharedCharacterCount(code, letters);
    if (shared === 2) {
      return 700 + priorityBonus;
    }
  }

  if (letters.length > 0 && code.includes(letters)) {
    return 620 + priorityBonus;
  }

  if (
    aliases.some((alias) => alias.toUpperCase().startsWith(query)) ||
    upperName.split(/\s+/).some((word) => word.startsWith(query))
  ) {
    return 560 + priorityBonus;
  }

  if (upperName.includes(query)) {
    return 500 + priorityBonus;
  }

  if (letters.length > 0) {
    const samePos = samePositionCount(code, letters);
    const shared = sharedCharacterCount(code, letters);
    if (samePos > 0 || shared >= 2) {
      return (
        300 +
        samePos * 60 +
        shared * 40 +
        (code[0] === letters[0] ? 25 : 0) +
        priorityBonus
      );
    }
  }

  return 0;
}

export function rankCurrencies(
  query: string,
  limit = 12,
): Array<CurrencyOption & { score: number }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return CURRENCIES.slice(0, limit).map((option) => ({
      ...option,
      score: 100 - option.priority * 0.01,
    }));
  }

  const scored = CURRENCIES.map((option) => ({
    ...option,
    score: scoreCurrencyMatch(option, trimmed),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.priority - b.priority);

  if (scored.length > 0) {
    return scored.slice(0, limit);
  }

  return CURRENCIES.slice(0, limit).map((option) => ({
    ...option,
    score: 0,
  }));
}

export function guessCurrencyCode(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const ranked = rankCurrencies(trimmed, 1);
  return ranked[0]?.code ?? null;
}
