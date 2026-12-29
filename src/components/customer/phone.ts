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
