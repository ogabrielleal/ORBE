/** Calendar day on the user's computer. toISOString() is in UTC and, in Brazil, already shows tomorrow after 21:00. */
export const today = (now = new Date()) => now.toLocaleDateString('sv-SE');
export const thisMonth = (now = new Date()) => today(now).slice(0, 7);
/** 2027-03-01 → 01/03/2027. Accepts a date followed by the time. */
export const brDate = (day: string) => day.slice(0, 10).split('-').reverse().join('/');
