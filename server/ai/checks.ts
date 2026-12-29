/**
 * Checks every AI answer must pass before anyone sees it. The model gets facts, not freedom:
 * a figure it writes has to be one of the lead's own, and it can't invent contact details.
 */
import type { LeadFacts } from './facts';

/**
 * Whether the words around a day count make it the time overdue: "17 days overdue", "17 days past
 * the limit" or "overdue by 17 days". For a 31-day-old quote with a 14-day limit those are right,
 * but "sent 17 days ago" is not.
 */
const saysOverdue = (before: string, after: string) =>
  /^\s+(overdue|past|over|beyond|late)\b/i.test(after) || /\b(overdue|late|past|over|exceed(s|ed|ing)?)\b[^.!?\n]*\bby\s+$/i.test(before);

/** Every dollar amount, day count and staff count in the text must match the lead's data. */
export function checkFigures(text: string, facts: LeadFacts): string[] {
  const problems: string[] = [];

  const money = [facts.premium, facts.annualRevenue].filter((v): v is number => v != null);
  for (const m of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|thousand)?\b/gi)) {
    const unit = (m[2] ?? '').toLowerCase();
    const value = Number(m[1].replace(/,/g, '')) * (unit === 'k' || unit === 'thousand' ? 1e3 : unit === 'm' || unit === 'million' ? 1e6 : 1);
    // Allow for rounding when an amount is shortened, e.g. $621,000 written as $621k or $0.6M.
    if (!money.some((v) => Math.abs(value - v) <= Math.max(10, v * 0.06))) problems.push(`amount ${m[0].trim()} is not in the lead's data`);
  }

  const days = [facts.daysInStage, facts.daysSinceCreated, facts.followUpLimitDays].filter((v): v is number => v != null);
  for (const m of text.matchAll(/\b(\d+)[\s-]*days?\b/gi)) {
    const n = Number(m[1]);
    if (days.some((d) => Math.abs(n - d) <= 1)) continue;
    if (n === facts.daysOverdue && saysOverdue(text.slice(0, m.index), text.slice(m.index + m[0].length))) continue;
    problems.push(`"${m[0]}" doesn't match the lead's dates`);
  }

  for (const m of text.matchAll(/\b(\d+)\s+(staff|employees?|people)\b/gi)) {
    if (Number(m[1]) !== facts.employees) problems.push(`"${m[0]}" doesn't match the staff count`);
  }
  return problems;
}

/** The model is never given contact details, so any it writes are made up. */
export function checkNoContactDetails(text: string): string[] {
  const problems: string[] = [];
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) problems.push('contains an email address');
  if (/https?:\/\/|www\./i.test(text)) problems.push('contains a link');
  if ([...text.matchAll(/(?<![$\d.,])\+?\(?\d[\d\s().-]{6,}\d/g)].some((m) => m[0].replace(/\D/g, '').length >= 8)) problems.push('contains a phone number');
  return problems;
}
