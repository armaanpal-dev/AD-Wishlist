export const RECOVERY_HOURS = [1, 24, 72, 168];
export function recoverySchedule(shop, itemId, now = new Date()) {
  return RECOVERY_HOURS.map(hours => ({ shop, itemId, hours, dueAt: new Date(now.getTime() + hours * 3600000) }));
}
