import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumbers, checkNumbers, allowedNumbers, checkHook, checkBody, parseLlmJson, review } from '../src/quality.js';
import { fmtPrice, fmtPct, fmtBig } from '../src/format.js';
import { dueSlot, kyivNow } from '../src/config.js';

test('форматирование чисел по-русски', () => {
  assert.equal(fmtPrice(97450.3), '97 450 $');
  assert.equal(fmtPrice(2.314), '2,31 $');
  assert.equal(fmtPrice(0.0000271), '0,0000271 $');
  assert.equal(fmtPct(2.34), '+2,3%');
  assert.equal(fmtPct(-6.81), '−6,8%');
  assert.equal(fmtPct(0.01), '0,0%');
  assert.equal(fmtBig(3.214e12), '3,21 трлн $');
});

test('числа из текста распознаются', () => {
  const n = parseNumbers('Биткоин 97 450 $, за сутки −1,7%, рынок 3,21 трлн $');
  assert.equal(n.length, 3);
  assert.equal(n[0].value, 97450);
  assert.equal(n[1].value, 1.7);
  assert.equal(n[1].unit, '%');
  assert.ok(Math.abs(n[2].value - 3.21e12) < 1e6);
});

test('проверка цифр: свои цифры проходят, выдуманные — нет', () => {
  const facts = { цена: '97 450 $', 'за 24 часа': '−1,7%', рынок: '3,21 трлн $', индекс: '72 из 100' };
  const allowed = allowedNumbers(facts);
  assert.deepEqual(checkNumbers('Биткоин держится у 97 450 $, минус 1,7% за 24 часа, рынок 3,21 трлн $', allowed), []);
  assert.deepEqual(checkNumbers('Индекс 72 из 100, топ-100 монет, 7 дней', allowed), []);
  assert.equal(checkNumbers('Биткоин упал на 12%', allowed).length, 1);
  assert.equal(checkNumbers('Цена 105 000 $', allowed).length, 1);
});

test('вечные рубрики: без процентов и курсов', () => {
  assert.deepEqual(checkNumbers('Секретная фраза из 12 слов', [], 'evergreen'), []);
  assert.equal(checkNumbers('Мошенники забрали 30%', [], 'evergreen').length, 1);
});

test('заголовок: штампы и длина', () => {
  const opts = { allowed: allowedNumbers({ a: '−6,8%' }), mode: 'strict' };
  assert.deepEqual(checkHook('Минус 6,8% за час: Solana проверяет нервы', opts), []);
  assert.ok(checkHook('Сегодня на рынке интересная ситуация', opts).length > 0);
  assert.ok(checkHook('Давайте разберёмся, что с рынком', opts).length > 0);
  assert.ok(checkHook('Солана 🚀 летит вверх на всех парах', opts).length > 0);
});

test('текст: штампы, призывы и концовки', () => {
  const opts = { allowed: [], mode: 'evergreen', length: 'normal', ending: 'share' };
  const good = 'Биржа хранит твои монеты у себя, как банк хранит деньги. Удобно, но ключи не у тебя.\n\nСвой кошелёк похож на сейф дома: никто не заморозит, но и потерять ключ можно только самому.\n\nСохрани и перешли тому, кто держит всё на бирже.';
  assert.deepEqual(checkBody(good, opts), []);
  assert.ok(checkBody(good.replace('Удобно', 'Важно отметить, удобно'), opts).some((p) => p.includes('отметить')));
  assert.ok(checkBody(good + ' Покупай, пока не поздно.', opts).some((p) => p.includes('покупать')));
  assert.ok(checkBody(good.replace('Сохрани и перешли тому, кто держит всё на бирже.', 'А ты что думаешь?'), opts).some((p) => p.includes('вопрос')));
  assert.ok(checkBody(good, { ...opts, ending: 'vote' }).some((p) => p.includes('два варианта')));
  assert.ok(checkBody(good + '\n\nТаким образом, время покажет.', opts).some((p) => p.includes('таким образом')));
  assert.ok(checkBody('Эксперты считают, что рынок вырастет, и это не баг, а фича. ' + good, opts).length >= 2);
});

test('разбор ответа нейросети', () => {
  const raw = '```json\n{"hooks": ["**Минус 6,8% за час**", "Solana просела", "Кто продаёт Solana?"], "body": "Текст поста."}\n```';
  const p = parseLlmJson(raw);
  assert.equal(p.hooks[0], 'Минус 6,8% за час');
  assert.equal(p.body, 'Текст поста.');
});

test('review оставляет только годные заголовки', () => {
  const allowed = allowedNumbers({ a: '−6,8%', b: '231,60 $' });
  const r = review(
    { hooks: ['Сегодня Solana упала', 'Минус 6,8% за час: Solana просела', 'Solana минус 15% за час'], body: 'Цена сейчас 231,60 $. Причину пока никто не знает, в первые минуты её не видно — следим.' },
    { allowed, mode: 'strict', length: 'short', ending: 'punch' },
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.hooks, ['Минус 6,8% за час: Solana просела']);
});

test('расписание по киевскому времени', () => {
  // 4 декабря 2026, пятница, 06:05 UTC = 08:05 Киев
  const now = new Date('2026-12-04T06:05:00Z');
  assert.equal(kyivNow(now).weekday, 5);
  assert.deepEqual(dueSlot({ slots: {} }, now), { rubric: 'market', slotKey: '2026-12-04:market', source: 'schedule', flex: undefined, group: undefined });
  assert.equal(dueSlot({ slots: { '2026-12-04:market': 'done' } }, now), null);
  // 16:10 UTC = 18:10 Киев — свободный слот «рынок и истории», его заполняет мозг
  const flex = dueSlot({ slots: { '2026-12-04:market': 'done', '2026-12-04:flex1': 'done', '2026-12-04:news2': 'done', '2026-12-04:news': 'done' } }, new Date('2026-12-04T16:10:00Z'));
  assert.equal(flex.rubric, 'flex');
  assert.equal(flex.flex, 'flex2');
  assert.equal(flex.group, 'market');
  // 08:35 UTC = 10:35 Киев — разбор новости
  assert.equal(dueSlot({ slots: { '2026-12-04:market': 'done' } }, new Date('2026-12-04T08:35:00Z')).rubric, 'news');
});

test('признаки нейросети: мораль в конце, пожелания, штампы, двойные противопоставления', () => {
  const opts = { allowed: new Set(), mode: 'free', length: 'long', ending: 'plain' };
  const base = 'Биткоин за ночь потерял 14 процентов и опустился к сорока четырём тысячам долларов, это минимум с весны.';
  const bad = (tail) => checkBody(`${base}\n\n${tail}`, opts);
  assert.ok(bad('Капитал любого масштаба горит при проливах абсолютно одинаково.').some((p) => p.includes('мораль')));
  assert.ok(bad('Заваривай утренний кофе и пусть эти субботние часы пройдут спокойно.').some((p) => p.includes('пожелание')));
  assert.ok(bad('Масла в огонь подлил отчёт про квантовые компьютеры.').some((p) => p.includes('метафора')));
  assert.ok(bad('Это была передышка, а не разворот. Покупали фонды, а не толпа.').some((p) => p.includes('а не Y')));
  assert.ok(bad('Это не паника, а перезагрузка рынка после роста.').some((p) => p.includes('это не X')));
  assert.ok(bad('Индекс страха буквально на дне.').some((p) => p.includes('пустышка')));
  assert.deepEqual(bad('Ликвидации за сутки превысили три миллиарда долларов.').filter((p) => !p.includes('число') && !p.includes('цифр')), [], 'обычный факт в конце — нормально');
});
