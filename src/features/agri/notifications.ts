export type NotificationKind="cancelled"|"deleted"|"edited"|"warning"|"saved"|"info";
export function notificationKind(message:string):NotificationKind{
  const m=message.trim();
  if(/\b(?:cannot|can't|unable|failed|invalid|missing|blocked|unavailable|not saved|not allowed|not applicable|needs attention|insufficient|duplicate|choose|enter|select|tick|resolve|reconcile|try again)\b|low stock|error|expiry date in the past|expired stock|above (?:its )?mrp|cross the credit limit|no longer available|already cancelled|already been returned|no (?:additional |unexpired |eligible )?(?:batch )?stock|exceeds available|only [\d,.]+ (?:available|in batch)|reduce quantity|quantity must|add at least/i.test(m))return "warning";
  if(/\bcancelled(?: successfully)?(?:\b|$)/i.test(m)&&!/not cancel/i.test(m))return "cancelled";
  if(/\b(?:deleted|removed)\b/i.test(m))return "deleted";
  if(/\b(?:updated|edited|changed)\b/i.test(m))return "edited";
  if(/\b(?:saved|added|restored|downloaded|copied|switched|recorded)\b/i.test(m))return "saved";
  return "info";
}
export const notificationDuration=(message:string):number=>notificationKind(message)==="warning"?8000:5500;
