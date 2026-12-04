// Календарь событий, которые двигают крипту. Даты официальные:
// ФРС — federalreserve.gov (пересмотренный график на 2027 от 12.11.2026), инфляция CPI — bls.gov.
// Время в источниках — по Нью-Йорку; бот сам пересчитывает его для Киева, Москвы и Астаны с учётом летнего времени.
// Когда список закончится, бот предупредит владельца — нужно будет дописать даты на следующий год.
import { TZ, AUDIENCE_ZONES } from './config.js';

// Решение по ставке объявляют во второй день заседания в 14:00 по Нью-Йорку
const FOMC_DECISIONS = [
  '2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17',
];
// Октябрьское заседание 2027 года — без решения по ставке, только обсуждение стратегии
const FOMC_NO_DECISION = ['2027-10-27'];
// Данные по инфляции в США выходят в 8:30 по Нью-Йорку
const CPI_RELEASES = [
  '2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10',
  '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10',
];

export const HALVING_BLOCK = 1_050_000;
export const CALENDAR_LAST_DATE = [...FOMC_DECISIONS, ...CPI_RELEASES].sort().at(-1);

// Перевод «дата + время в часовом поясе» в момент времени
export function zonedToUtc(date, time, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  let guess = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date(guess))
        .map((p) => [p.type, p.value]),
    );
    const shown = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    guess += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return new Date(guess);
}

const kyivTime = (d) => new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
const kyivDay = (d) => new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
const kyivDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const zoneDate = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
const zoneTime = (d, tz) => new Intl.DateTimeFormat('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(d);
const zoneWeekday = (d, tz) => new Intl.DateTimeFormat('ru-RU', { timeZone: tz, weekday: 'long' }).format(d);
const ACC = { среда: 'среду', пятница: 'пятницу', суббота: 'субботу' };

// Время события для всего СНГ. Если в каком-то городе уже другой день — так и пишем.
export function audienceTimes(at) {
  const base = zoneDate(at, AUDIENCE_ZONES[0].tz);
  return AUDIENCE_ZONES.map((z) => {
    const other = zoneDate(at, z.tz) !== base;
    const wd = zoneWeekday(at, z.tz);
    return { name: z.name, time: zoneTime(at, z.tz), nextDay: other ? wd : null, nightOf: other ? `в ночь на ${ACC[wd] || wd}` : null };
  });
}

export function timesText(at) {
  return audienceTimes(at)
    .map((x) => `${x.time} по ${x.name === 'Киев' ? 'Киеву' : x.name === 'Москва' ? 'Москве' : x.name === 'Астана' ? 'Астане' : x.name}${x.nightOf ? ` (${x.nightOf})` : ''}`)
    .join(', ');
}

export function allEvents() {
  const ev = [];
  for (const d of FOMC_DECISIONS) {
    ev.push({ kind: 'fomc', date: d, at: zonedToUtc(d, '14:00', 'America/New_York'), title: 'Решение ФРС по ставке', card: 'Решение ФРС по ставке' });
  }
  for (const d of FOMC_NO_DECISION) {
    ev.push({ kind: 'fomc-strategy', date: d, at: zonedToUtc(d, '14:00', 'America/New_York'), title: 'Заседание ФРС без решения по ставке', card: 'ФРС: заседание о стратегии' });
  }
  for (const d of CPI_RELEASES) {
    ev.push({ kind: 'cpi', date: d, at: zonedToUtc(d, '08:30', 'America/New_York'), title: 'Данные по инфляции в США за прошлый месяц', card: 'Инфляция в США (CPI)' });
  }
  return ev.sort((a, b) => a.at - b.at);
}

// События от сейчас до конца окна (по умолчанию 7 дней). whenText — по Киеву (для владельца), allText — для постов на всё СНГ
export function upcomingEvents(now = new Date(), days = 7) {
  const end = now.getTime() + days * 864e5;
  const today = kyivDate(now);
  return allEvents()
    .filter((e) => e.at.getTime() >= now.getTime() - 3 * 3600e3 && e.at.getTime() <= end)
    .map((e) => {
      const isToday = kyivDate(e.at) === today;
      const tomorrow = kyivDate(new Date(now.getTime() + 864e5)) === kyivDate(e.at);
      return {
        ...e,
        times: audienceTimes(e.at),
        allText: `${isToday ? 'сегодня' : tomorrow ? 'завтра' : kyivDay(e.at)}: ${timesText(e.at)}`,
        timeKyiv: kyivTime(e.at),
        dayKyiv: kyivDay(e.at),
        isToday,
        whenText: isToday ? `сегодня в ${kyivTime(e.at)}` : tomorrow ? `завтра в ${kyivTime(e.at)}` : `${kyivDay(e.at)} в ${kyivTime(e.at)}`,
      };
    });
}

// До халвинга: блоков осталось и примерная дата (блок ≈ 10 минут)
export function halvingInfo(height, now = new Date()) {
  if (!Number.isFinite(height) || height <= 0) return null;
  const left = HALVING_BLOCK - height;
  if (left <= 0) return null;
  const days = Math.round((left * 10) / 1440);
  const eta = new Date(now.getTime() + days * 864e5);
  return { blocksLeft: left, days, eta };
}

export function calendarRunsOut(now = new Date(), withinDays = 45) {
  return Date.parse(`${CALENDAR_LAST_DATE}T00:00:00Z`) - now.getTime() < withinDays * 864e5;
}
