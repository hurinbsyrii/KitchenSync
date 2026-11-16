export const customerPhoneKey = "ks-customer-phone-v1";

export function localMalaysianMobile(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  const local = compact.startsWith("+60")
    ? `0${compact.slice(3)}`
    : compact.startsWith("60")
      ? `0${compact.slice(2)}`
      : compact;
  return /^(?:011\d{8}|01[02346789]\d{7})$/.test(local) ? local : null;
}

export function displayMalaysianMobile(value: string) {
  const local = localMalaysianMobile(value);
  if (!local) return value;
  return local.startsWith("011")
    ? `${local.slice(0, 3)}-${local.slice(3, 7)} ${local.slice(7)}`
    : `${local.slice(0, 3)}-${local.slice(3, 6)} ${local.slice(6)}`;
}

export function limitMalaysianMobileInput(value: string) {
  const hasPlus = value.trimStart().startsWith("+");
  const digits = value.replace(/\D/g, "");
  const international = digits.startsWith("60");
  const localPrefix = international ? `0${digits.slice(2)}` : digits;
  const localLimit = localPrefix.startsWith("011") ? 11 : 10;
  const limited = digits.slice(0, international ? localLimit + 1 : localLimit);
  return hasPlus ? `+${limited}` : limited;
}
