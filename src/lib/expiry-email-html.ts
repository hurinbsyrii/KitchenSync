import type { ExpiryLine } from "./expiry-email";

// Email apps ignore stylesheets and modern layout, so this uses tables and
// inline styles. Very long emails are cut off by Gmail, so cap the rows.
const maxRows = 60;
const sans = "font-family:Arial,Helvetica,sans-serif;";
const serif = "font-family:Georgia,'Times New Roman',serif;";

// Restaurant and ingredient names are typed by users.
function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) => "&#" + character.charCodeAt(0) + ";",
  );
}

function timeLeft(line: ExpiryLine, daily: boolean) {
  if (!daily) return "Under 2 hours";
  if (line.daysLeft === 0) return "Today";
  if (line.daysLeft === 1) return "Tomorrow";
  return line.daysLeft + " days left";
}

function row(line: ExpiryLine, daily: boolean, urgent: boolean) {
  const badge = urgent
    ? "background:#f7e3d3;color:#7a3d12;"
    : "background:#e3eddf;color:#243b27;";
  return `<tr>
<td style="${sans}padding:14px 12px 14px 0;border-top:1px solid #e3e4df;vertical-align:top;">
<div style="font-size:16px;line-height:22px;font-weight:bold;color:#2a2a2a;">${escapeHtml(line.name)}</div>
<div style="font-size:14px;line-height:20px;color:#5c6059;">${escapeHtml(line.amount)} &middot; ${escapeHtml(line.due)}</div>
<div style="font-size:12px;line-height:18px;color:#6b6f68;">Batch ${escapeHtml(line.batch)}</div>
</td>
<td align="right" style="${sans}padding:15px 0 14px;border-top:1px solid #e3e4df;vertical-align:top;white-space:nowrap;">
<span style="display:inline-block;padding:4px 10px;border-radius:12px;font-size:13px;line-height:18px;font-weight:bold;${badge}">${timeLeft(line, daily)}</span>
</td>
</tr>`;
}

export function expiryEmailHtml({
  restaurant,
  heading,
  intro,
  lines,
  daily,
  origin,
}: {
  restaurant: string;
  heading: string;
  intro: string;
  lines: ExpiryLine[];
  daily: boolean;
  origin: string;
}) {
  const shown = lines.slice(0, maxRows);
  const groups = daily
    ? [
        { title: "Use first", from: 0, to: 1 },
        { title: "Next 3 days", from: 2, to: 3 },
        { title: "Later this week", from: 4, to: 7 },
      ]
    : [{ title: "Use first", from: 0, to: 7 }];
  const sections = groups
    .map((group) => ({
      ...group,
      lines: shown.filter(
        (line) => line.daysLeft >= group.from && line.daysLeft <= group.to,
      ),
    }))
    .filter((group) => group.lines.length)
    .map(
      (group) => `<tr><td style="padding:0 32px 20px;" class="ks-pad">
<h2 style="${serif}margin:0 0 8px;font-size:19px;line-height:26px;font-weight:normal;color:#243b27;">${group.title}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${group.lines.map((line) => row(line, daily, group.from === 0)).join("\n")}
</table>
</td></tr>`,
    )
    .join("\n");
  const more = lines.length - shown.length;
  const inventory = escapeHtml(new URL("/inventory", origin).href);
  const logo = escapeHtml(new URL("/images/email-logo.png", origin).href);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(heading)}</title>
<style>@media (max-width:480px){.ks-outer{padding:0!important}.ks-pad{padding-left:20px!important;padding-right:20px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#e8e6da;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e8e6da">
<tr><td align="center" class="ks-outer" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;background:#ffffff;">
<tr><td bgcolor="#243b27" class="ks-pad" style="padding:18px 32px;background:#243b27;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:10px;"><img src="${logo}" width="32" height="29" alt="" style="display:block;border:0;"></td>
<td style="${sans}font-size:18px;line-height:24px;font-weight:bold;color:#f7f6f0;">KitchenSync</td>
</tr></table>
</td></tr>
<tr><td class="ks-pad" style="padding:32px 32px 24px;">
<p style="${sans}margin:0 0 6px;font-size:14px;line-height:20px;color:#426b47;font-weight:bold;">${escapeHtml(restaurant)}</p>
<h1 style="${serif}margin:0 0 10px;font-size:28px;line-height:34px;font-weight:normal;color:#243b27;">${escapeHtml(heading)}</h1>
<p style="${sans}margin:0;font-size:16px;line-height:24px;color:#2a2a2a;">${escapeHtml(intro)}</p>
</td></tr>
${sections}
${more > 0 ? `<tr><td class="ks-pad" style="${sans}padding:0 32px 20px;font-size:14px;line-height:20px;color:#5c6059;">And ${more} more in your inventory.</td></tr>` : ""}
<tr><td class="ks-pad" style="padding:4px 32px 36px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#243b27" style="border-radius:8px;background:#243b27;">
<a href="${inventory}" style="${sans}display:inline-block;padding:13px 24px;font-size:16px;line-height:22px;font-weight:bold;color:#ffffff;text-decoration:none;">Review inventory</a>
</td></tr></table>
</td></tr>
<tr><td bgcolor="#f7f6f0" class="ks-pad" style="${sans}padding:20px 32px;background:#f7f6f0;font-size:13px;line-height:20px;color:#5c6059;">
Times are in Malaysia time. The restaurant owner can change these emails in Restaurant settings.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
