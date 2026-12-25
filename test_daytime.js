// Run: node test_daytime.js
const assert = require('assert');
const { parseDayTime, parseReminder, nextOccurrence } = require('./assistant');
const tue = new Date(2026, 11, 15, 10, 0);
const at = (s, now = tue) => { const d = parseDayTime(s, now); return d && [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join(' '); };
assert.equal(at('Friday 14:00'), '12 18 14 0');
assert.equal(at('next friday at 2pm'), '12 18 14 0');
assert.equal(at('Tuesday 09:00'), '12 22 9 0');   // already passed today -> next week
assert.equal(at('Tuesday 11:30'), '12 15 11 30');
assert.equal(at('tomorrow 12am'), '12 16 0 0');
assert.equal(at('2026-12-18 14:00'), null);
assert.equal(at('Friday 25:00'), null);
assert.equal(at('someday 9:00'), null);
const r = parseReminder;
assert.deepEqual(r('Remind me in 20 minutes to stretch'), { text: 'stretch', in_minutes: 20 });
assert.deepEqual(r('remind me to stretch in an hour.'), { text: 'stretch', in_minutes: 60 });
assert.deepEqual(r('Remind me every Friday at 2 to submit payroll'), { text: 'submit payroll', when: 'friday 2:00pm', repeat: 'weekly' });
assert.deepEqual(r('Remind me tomorrow at 9am to call the dentist'), { text: 'call the dentist', when: 'tomorrow 9:00am' });
assert.deepEqual(r('please remind me to call mom on Wednesday at 14:30'), { text: 'call mom', when: 'on wednesday 14:30' });
assert.deepEqual(r('Remind me every weekday at 8:15am to take vitamins'), { text: 'take vitamins', when: 'today 8:15am', repeat: 'weekdays' });
assert.deepEqual(r('Remind me every other day at 7pm to ask me if I have a good idea'), { text: 'ask me if I have a good idea', when: 'today 7:00pm', repeat: 'every_other_day' });
assert.deepEqual(require('./assistant').parseSchedule('every other day 7pm ask me if I have a good idea'), { text: 'ask me if I have a good idea', when: 'today 7:00pm', repeat: 'every_other_day' });
assert.equal(r('Remind me to buy milk'), null);
assert.equal(r('Remind me tomorrow at 9 to email Bob and on Friday at 2 to call Sue'), null);
assert.equal(r('Remind me every month at 9am to pay rent'), null);
assert.equal(r('what did you remind me about'), null);
assert.equal(at('on wednesday 14:30'), '12 16 14 30');
assert.equal(new Date(nextOccurrence(+new Date(2026, 11, 19, 8), 'weekdays', +tue)).getDay(), 1);   // Saturday -> Monday
const otherDayDue = new Date(2026, 11, 21, 19);
assert.equal(nextOccurrence(+otherDayDue, 'every_other_day', +new Date(2026, 11, 21, 20)), +new Date(2026, 11, 23, 19));
assert.equal(nextOccurrence(+otherDayDue, 'every_other_day', +new Date(2026, 11, 24, 20)), +new Date(2026, 11, 25, 19));
console.log('ok');
