// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Reading the dates forum software prints, in the languages forums speak.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DateBook, isSameZone, readZone, zoneFromClock } from "../public/js/import-readers/pages/dates.js";

const utc = (...parts) => {
  const [y, m, d, ...time] = parts;
  return Date.UTC(y, m - 1, d, ...time) / 1000;
};
const UTC = { minutes: 0 };
// Tuesday 2010-06-15 12:00:00 UTC
const SAVED = utc(2010, 6, 15, 12);
const read = (text, zone = UTC, pageAt = SAVED) => new DateBook().read({ text }, pageAt, zone);
const NIGHT = utc(2009, 3, 7, 22, 41);

test("every software's own way to print a date", () => {
  for (const [text, at = NIGHT, unit = "minute"] of [
    ["Sat Mar 07, 2009 10:41 pm"], // phpBB
    ["Posted: Sat Mar 07, 2009 10:41 pm"],
    ["March 7th, 2009, 10:41 PM"], // vBulletin 3
    ["7th March 2009, 22:41"],
    ["« Reply #3 on: March 07, 2009, 10:41:22 PM »", NIGHT + 22, "second"], // SMF
    ["« Reply #3 - March 07, 2009, 10:41:22 PM »", NIGHT + 22, "second"],
    ["« Antwort #3 am: 07. März 2009, 22:41:22 »", NIGHT + 22, "second"],
    ["07 March 2009 - 10:41 PM"], // Invision
    ["Mar 7 2009, 10:41 PM"],
    ["7 Mar, 2009 10:41 p.m."],
    ["Mar 7, 2009", utc(2009, 3, 7), "day"], // XenForo
    ["Mar 7, 2009 at 10:41 PM"],
    ["2009-03-07 22:41:05", NIGHT + 5, "second"], // punBB, FluxBB
    ["2009/3/7 22:41"],
    ["March 07, 2009 10:41PM"], // Phorum
    ["Mar 7th, 2009 at 10:41pm"], // YaBB
    ["Sat, 07 Mar 2009 22:41:05 +0000", NIGHT + 5, "second"],
    ["Sat Mar  7 22:41:05 2009", NIGHT + 5, "second"],
    ["07-Mar-09 22:41"],
    ["Mar 07, 09 22:41"],
    ["7 Mar '09 22:41"],
    ["10:41 PM - 7 Mar, 2009"],
    ["10:41 PM, 03-27-2009", utc(2009, 3, 27, 22, 41)],
    ["Last edited by may2005 on Sat Mar 07, 2009 10:41 pm, edited 3 times in total."],
    ["Joined: Mar 2009", utc(2009, 3, 1), "month"],
    ["Mar 7, 2009 12:05 AM", utc(2009, 3, 7, 0, 5)],
    ["Mar 7, 2009 12:05 PM", utc(2009, 3, 7, 12, 5)],
    ["Mar 7, 2009 22:41 PM"],
  ])
    assert.deepEqual(read(text), { at, unit, exact: true }, text);
});

test("22 languages, words written out by hand", () => {
  for (const text of [
    "Sa 7. Mär 2009, 22:41", "Samstag, 7. März 2009, 22:41 Uhr",
    "Sam 7 Mar 2009 22:41", "samedi 7 mars 2009 à 22h41", "Sam Mars 07, 2009 10:41 pm",
    "Sab Mar 07, 2009 10:41 pm", "7 de marzo de 2009, 22:41", "07 marzo 2009 - 22:41",
    "7 de Março de 2009 às 22h41", "zo 7 mrt 2009 22:41", "7 maart 2009, 22:41",
    "So mar 07, 2009 22:41", "7 marca 2009, o 22:41", "Сб мар 07, 2009 22:41", "07 марта 2009 - 22:41",
    "7 марта 2009 г., 22:41", "07 березня 2009 - 22:41", "Суб бер 07, 2009 22:41",
    "7. března 2009 22:41", "07 bře 2009, 22:41", "7. 3. 2009 22:41", "07 mars 2009, 22:41", "7. marts 2009 kl. 22.41",
    "lør 07. mar 2009, 22:41", "07 Maalis 2009, 22:41", "7. maaliskuuta 2009 klo 22.41", "07 Mart 2009, 22:41",
    "2009. március 7. 22:41", "2009 márc. 07. 22:41", "07 Martie 2009, 22:41", "Σάβ Μαρ 07, 2009 10:41 μμ",
    "7 Μαρτίου 2009, 10:41 μ.μ.", "2009年3月7日 22:41", "2009年3月07日(土) 22:41", "2009年3月7日星期六 下午10:41",
    "2009年3月7日 22時41分", "三月 7, 2009 22:41", "2009년 3월 7일 토요일 오후 10:41", "2009년 3월 7일 22시 41분",
  ]) {
    const book = new DateBook();
    book.note({ text: "27. 3. 2009" }, SAVED);
    assert.deepEqual(book.read({ text }, SAVED, UTC), { at: NIGHT, unit: "minute", exact: true }, text);
  }
  const months = {
    de: "Januar Februar März April Mai Juni Juli August September Oktober November Dezember",
    deShort: "Jan Feb Mär Apr Mai Jun Jul Aug Sep Okt Nov Dez",
    fr: "janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
    frShort: "Jan Fév Mar Avr Mai Juin Juil Aoû Sep Oct Nov Déc",
    es: "Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic",
    it: "Gen Feb Mar Apr Mag Giu Lug Ago Set Ott Nov Dic",
    pt: "Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez",
    nl: "jan feb mrt apr mei jun jul aug sep okt nov dec",
    pl: "sty lut mar kwi maj cze lip sie wrz paź lis gru",
    plLong: "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia",
    ru: "янв фев мар апр май июн июл авг сен окт ноя дек",
    ruLong: "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь",
    ruOf: "января февраля марта апреля мая июня июля августа сентября октября ноября декабря",
    uk: "січ лют бер кві тра чер лип сер вер жов лис гру",
    ukOf: "січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня",
    cs: "led úno bře dub kvě čer črc srp zář říj lis pro",
    csOf: "ledna února března dubna května června července srpna září října listopadu prosince",
    sv: "Jan Feb Mar Apr Maj Jun Jul Aug Sep Okt Nov Dec",
    no: "Jan Feb Mar Apr Mai Jun Jul Aug Sep Okt Nov Des",
    fi: "Tammi Helmi Maalis Huhti Touko Kesä Heinä Elo Syys Loka Marras Joulu",
    tr: "Oca Şub Mar Nis May Haz Tem Ağu Eyl Eki Kas Ara",
    trLong: "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık",
    hu: "jan. febr. márc. ápr. máj. jún. júl. aug. szept. okt. nov. dec.",
    ro: "Ian Feb Mar Apr Mai Iun Iul Aug Sep Oct Noi Dec",
    el: "Ιαν Φεβ Μαρ Απρ Μάιος Ιουν Ιουλ Αύγ Σεπ Οκτ Νοέμ Δεκ",
    elLong: "Ιανουάριος Φεβρουάριος Μάρτιος Απρίλιος Μάιος Ιούνιος Ιούλιος Αύγουστος Σεπτέμβριος Οκτώβριος Νοέμβριος Δεκέμβριος",
    elOf: "Ιανουαρίου Φεβρουαρίου Μαρτίου Απριλίου Μαΐου Ιουνίου Ιουλίου Αυγούστου Σεπτεμβρίου Οκτωβρίου Νοεμβρίου Δεκεμβρίου",
  };
  for (const [lang, names] of Object.entries(months))
    names.split(" ").forEach((name, i) => {
      for (const text of [`07 ${name} 2009, 22:41`, `${name.toUpperCase()} 07, 2009 22:41`])
        assert.equal(read(text)?.at, utc(2009, i + 1, 7, 22, 41), `${lang}: ${text}`);
    });
});

test("words that lean on the day the page was saved", () => {
  const today = utc(2010, 6, 15, 10, 41);
  const day = 86400;
  for (const [text, at, unit = "minute"] of [
    ["Today, 10:41 AM", today], ["Yesterday, 10:41", today - day], ["Yesterday at 10:41 PM", today - day / 2],
    ["Heute, 10:41 Uhr", today], ["Gestern, 10:41", today - day], ["vorgestern 10:41", today - 2 * day],
    ["Aujourd’hui à 10:41", today], ["Hier à 10h41", today - day], ["avant-hier, 10:41", today - 2 * day],
    ["Hoy, 10:41", today], ["Ayer a las 10:41", today - day], ["Oggi, 10:41", today], ["Ieri alle 10:41", today - day],
    ["Hoje, 10:41", today], ["Ontem às 10:41", today - day], ["Vandaag, 10:41", today], ["Gisteren, 10:41", today - day],
    ["Dzisiaj, 10:41", today], ["Dziś 10:41", today], ["Wczoraj, 10:41", today - day], ["Сегодня, 10:41", today], ["Вчера в 10:41", today - day],
    ["Сьогодні, 10:41", today], ["Вчора, 10:41", today - day], ["Dnes, 10:41", today], ["Včera, 10:41", today - day],
    ["Idag, 10:41", today], ["i går, 10:41", today - day], ["Igår 10:41", today - day], ["I dag, 10:41", today],
    ["Tänään, 10:41", today], ["Eilen, 10:41", today - day], ["Bugün, 10:41", today], ["Dün, 10:41", today - day],
    ["Ma 10:41", today], ["Tegnap, 10:41", today - day], ["Astăzi, 10:41", today], ["Azi 10:41", today], ["Ieri, 10:41", today - day],
    ["Σήμερα, 10:41", today], ["Χθες, 10:41", today - day], ["今日 10:41", today], ["昨日 10:41", today - day],
    ["今天 10:41", today], ["昨天 上午10:41", today - day], ["前天 10:41", today - 2 * day], ["오늘 오전 10:41", today], ["어제, 10:41", today - day],
    ["Today", utc(2010, 6, 15), "day"],
    ["Monday at 10:41 AM", today - day], ["Samstag um 10:41", today - 3 * day], ["Tuesday at 10:41", today - 7 * day], ["mardi à 10:41", today - 7 * day],
    ["5 minutes ago", SAVED - 300], ["vor 5 Minuten", SAVED - 300], ["il y a 5 minutes", SAVED - 300],
    ["hace 5 minutos", SAVED - 300], ["5 minuti fa", SAVED - 300], ["há 5 minutos", SAVED - 300], ["5 minuten geleden", SAVED - 300],
    ["5 minut temu", SAVED - 300], ["5 минут назад", SAVED - 300], ["5 хвилин тому", SAVED - 300], ["před 5 minutami", SAVED - 300],
    ["5 minuter sedan", SAVED - 300], ["5 minutter siden", SAVED - 300], ["5 minuuttia sitten", SAVED - 300], ["5 dakika önce", SAVED - 300],
    ["5 perccel ezelőtt", SAVED - 300], ["acum 5 minute", SAVED - 300], ["πριν από 5 λεπτά", SAVED - 300],
    ["5分前", SAVED - 300], ["5分钟前", SAVED - 300], ["5 分鐘前", SAVED - 300], ["5분 전", SAVED - 300],
    ["1 hour, 5 minutes ago", SAVED - 3900], ["A moment ago", SAVED], ["Just now", SAVED], ["Less than a minute ago", SAVED - 60],
    ["an hour ago", SAVED - 3600, "day"], ["5 hours ago", SAVED - 5 * 3600, "day"], ["2 Weeks Ago", SAVED - 14 * day, "day"],
    ["3 Days Ago, 10:41 AM", today - 3 * day], ["3天前", SAVED - 3 * day, "day"],
    ["2 months ago", utc(2010, 4, 15, 12), "month"],
    ["March 7", utc(2010, 3, 7), "day"], ["7. November, 22:41", utc(2009, 11, 7, 22, 41)],
  ]) {
    assert.deepEqual(read(text), { at, unit, exact: true, ...(text === "March 7" && { unsure: true }) }, text);
    assert.equal(read(text, UTC, null), null, `${text} without a save time`);
  }
  assert.equal(read("2 years ago").unsure, true);
  // "Yesterday" is the page's yesterday: it's already the 16th in Tokyo.
  assert.equal(read("Yesterday, 10:41", { minutes: 540 }, utc(2010, 6, 15, 20)).at, utc(2010, 6, 15, 1, 41));
});

test("03/04/05 is settled by the whole forum", () => {
  const raw = { text: "03/04/2005 10:41" };
  const [dayFirst, monthFirst] = [utc(2005, 4, 3, 10, 41), utc(2005, 3, 4, 10, 41)];
  assert.equal(new DateBook().read(raw, SAVED, UTC).unsure, true);

  const book = new DateBook();
  book.note({ text: "31/01/2005 09:00" }, SAVED);
  assert.deepEqual(book.read(raw, SAVED, UTC), { at: dayFirst, unit: "minute", exact: true });

  const us = new DateBook();
  us.note({ text: "01/31/2005 09:00" }, SAVED);
  assert.deepEqual(us.read(raw, SAVED, UTC), { at: monthFirst, unit: "minute", exact: true });
  // Settled in one format, true for the forum's other ones.
  assert.deepEqual(us.read({ text: "03-04-05, 10:41 AM" }, utc(2006, 1, 1), UTC), { at: monthFirst, unit: "minute", exact: true });

  // Day and month the same: nothing to settle.
  assert.equal(new DateBook().read({ text: "03/03/2005" }, SAVED, UTC).unsure, undefined);
  // Never after the page was saved.
  assert.deepEqual(new DateBook().read({ text: "03/12/2005 10:41" }, utc(2005, 6, 1), UTC), { at: utc(2005, 3, 12, 10, 41), unit: "minute", exact: true });
});

test("a topic never runs back, whatever order its pages come in", () => {
  const book = new DateBook();
  // 10 January, 2 February, 3 March: read month first it would run back.
  ["03/03/2005", "10/01/2005", "02/02/2005"].forEach((text, i) => book.note({ text }, SAVED, "9", [3, 1, 2][i]));
  assert.deepEqual(book.read({ text: "04/05/2005" }, SAVED, UTC), { at: utc(2005, 5, 4), unit: "day", exact: true });
  const us = new DateBook();
  ["01/10/2005", "02/02/2005", "03/03/2005"].forEach((text, i) => us.note({ text }, SAVED, "9", i + 1));
  assert.deepEqual(us.read({ text: "04/05/2005" }, SAVED, UTC), { at: utc(2005, 4, 5), unit: "day", exact: true });
  // Dates of different topics say nothing about each other.
  const apart = new DateBook();
  ["01/10/2005", "02/02/2005", "03/03/2005"].forEach((text, i) => apart.note({ text }, SAVED, String(i), 1));
  assert.equal(apart.read({ text: "04/05/2005" }, SAVED, UTC).unsure, true);
});

test("two-digit years, the year first included", () => {
  const book = new DateBook();
  for (const text of ["98-12-31 10:00", "05-03-04 10:00"]) book.note({ text }, SAVED);
  assert.equal(book.read({ text: "05-03-04 10:00" }, SAVED, UTC).at, utc(2005, 3, 4, 10));
  assert.equal(book.read({ text: "98-12-31 10:00" }, SAVED, UTC).at, utc(1998, 12, 31, 10));
  assert.equal(read("31.12.99").at, utc(1999, 12, 31));
});

test("one odd date doesn't tip a big forum; a real mix is unsure", () => {
  const book = new DateBook();
  for (let i = 0; i < 400; i++) book.note({ text: `${13 + (i % 15)}/02/2005` }, SAVED);
  book.note({ text: "02/27/2005" }, SAVED);
  assert.deepEqual(book.read({ text: "03/04/2005" }, SAVED, UTC), { at: utc(2005, 4, 3), unit: "day", exact: true });
  const mix = new DateBook();
  for (const text of ["27/02/2005", "02/27/2005"]) mix.note({ text }, SAVED);
  assert.equal(mix.read({ text: "03/04/2005" }, SAVED, UTC).unsure, true);
});

test("the page's own clock settles the order too", () => {
  const book = new DateBook();
  book.noteClock("Current time: 03-07-2009, 10:41 PM", utc(2009, 3, 7, 21, 41));
  assert.deepEqual(book.read({ text: "04-05-2008, 01:00 AM" }, SAVED, UTC), { at: utc(2008, 4, 5, 1), unit: "minute", exact: true });
});

test("the zone a page names", () => {
  for (const [text, zone] of [
    ["All times are UTC + 1 hour [ DST ]", { minutes: 120 }],
    ["Alle Zeiten sind UTC + 1 Stunde [ Sommerzeit ]", { minutes: 120 }],
    ["Heures au format UTC + 1 heure [ Heure d’été ]", { minutes: 120 }],
    ["Часовой пояс: UTC + 3 часа [ Летнее время ]", { minutes: 240 }],
    ["All times are UTC [ DST ]", { minutes: 60 }],
    ["All times are UTC + 1 hour", { minutes: 60 }],
    ["All times are UTC-05:00", { minutes: -300 }],
    ["All times are UTC−05:00", { minutes: -300 }],
    ["All times are GMT -4. The time now is 03:12 PM.", { minutes: -240 }],
    ["Alle Zeiten sind GMT +1", { minutes: 60 }],
    ["Alle Zeiten sind GMT +1. Es ist jetzt 22:41 Uhr.", { minutes: 60 }],
    ["All times are GMT + 5.5 Hours", { minutes: 330 }],
    ["All times are UTC + 5:30 hours", { minutes: 330 }],
    ["UTC+0545", { minutes: 345 }],
    ["All times are GMT", { minutes: 0 }],
    ["Alle Zeiten sind Europe/Berlin", { name: "Europe/Berlin" }],
    ["UTC-05:00 America/New York", { name: "America/New_York" }],
    ["America/Argentina/Buenos Aires", { name: "America/Argentina/Buenos_Aires" }],
    ["All times are EST.", { minutes: -300 }],
    ["L'HEURE EST ACTUELLEMENT 10:41", null],
    ["Powered by some/thing", null],
    ["GMT +99", null],
    ["", null],
  ])
    assert.deepEqual(readZone(text), zone, text);
  assert.equal(readZone(undefined), null);
});

test("the zone from the page's clock", () => {
  const at = utc(2009, 3, 7, 21, 43);
  assert.deepEqual(zoneFromClock("The time now is 10:41 PM.", at), { minutes: 60 });
  assert.deepEqual(zoneFromClock("It is currently Sat Mar 07, 2009 4:43 pm", at), { minutes: -300 });
  assert.deepEqual(zoneFromClock("Es ist jetzt 03:13 Uhr.", at), { minutes: 330 });
  assert.deepEqual(zoneFromClock("Current time: 03-08-2009, 10:42 AM", at), { minutes: 780 });
  assert.deepEqual(zoneFromClock("Current time: 08-03-2009, 10:42 AM", at), { minutes: 780 });
  assert.equal(zoneFromClock("The time now is 10:55 PM.", at), null);
  assert.equal(zoneFromClock("It is currently Sun Mar 01, 2009 4:43 pm", at), null);
  assert.equal(zoneFromClock("The time now is 10:41 PM.", null), null);
  assert.equal(zoneFromClock("no clock here", at), null);
});

test("the zone moves the date, summer time included", () => {
  const berlin = { name: "Europe/Berlin" };
  assert.equal(read("07 Jan 2009 22:41", berlin).at, utc(2009, 1, 7, 21, 41));
  assert.equal(read("07 Jul 2009 22:41", berlin).at, utc(2009, 7, 7, 20, 41));
  assert.equal(read("29 Mar 2009 01:59", berlin).at, utc(2009, 3, 29, 0, 59));
  assert.equal(read("29 Mar 2009 03:00", berlin).at, utc(2009, 3, 29, 1));
  assert.equal(read("25 Oct 2009 01:59", berlin).at, utc(2009, 10, 24, 23, 59));
  assert.equal(read("25 Oct 2009 03:00", berlin).at, utc(2009, 10, 25, 2));
  assert.deepEqual(read("07 Mar 2009 22:41", null), { at: NIGHT, unit: "minute", exact: false });
  assert.deepEqual(read("07 Mar 2009 22:41", { name: "No/Where" }), { at: NIGHT, unit: "minute", exact: false });
  assert.deepEqual(read("2009-03-07 22:41 +0100", null), { at: NIGHT - 3600, unit: "minute", exact: true });
  assert.deepEqual(read("Sat Mar 07, 2009 10:41 pm GMT-5", null), { at: NIGHT + 5 * 3600, unit: "minute", exact: true });
});

test("machine dates win over words", () => {
  const book = new DateBook();
  const all = { unix: 1236465660, iso: "2001-01-01T00:00:00Z", text: "Yesterday" };
  assert.deepEqual(book.read(all, null, null), { at: 1236465660, unit: "second", exact: true });
  assert.deepEqual(book.read({ unix: "1236465660000" }, null, null).at, 1236465660);
  assert.deepEqual(book.read({ iso: "2009-03-07T22:41:00+01:00", text: "x" }, null, null), { at: NIGHT - 3600, unit: "second", exact: true });
  assert.deepEqual(book.read({ iso: "2009-03-07T22:41:00+0100" }, null, null).at, NIGHT - 3600);
  assert.deepEqual(book.read({ iso: "2009-03-07T22:41:00" }, null, { minutes: 60 }), { at: NIGHT - 3600, unit: "second", exact: true });
  assert.deepEqual(book.read({ iso: "2009-03-07T22:41" }, null, null), { at: NIGHT, unit: "minute", exact: false });
  assert.deepEqual(book.read({ iso: "broken", unix: 0, text: "7 Mar 2009" }, null, UTC), { at: utc(2009, 3, 7), unit: "day", exact: true });
});

test("nothing rather than a guess", () => {
  const book = new DateBook();
  for (const raw of [null, undefined, {}, { text: "" }, { text: 5 }, { text: "10:41" }, { text: "hello" }, { text: "30 Feb 2009" }, { text: "45/45/2009" },
    { text: "Jan 01, 1970 1:00 am" }, { text: "192.168.10.11" }, { text: "5 minutes" }, { text: "25:99" }, { text: "Never" }, { text: "ma 3 22, 2004 5:21 pm" }])
    assert.equal(book.read(raw, SAVED, UTC), null, JSON.stringify(raw));
  // Later than the save itself: kept, and said.
  assert.equal(read("7 Mar 2012 10:41").unsure, true);
});

test("hostile text costs nothing", () => {
  const book = new DateBook();
  // Processor time, so a busy machine doesn't fail it.
  const start = process.cpuUsage();
  for (const bit of ["1/", "1:", "mar ", "5 minutes ", "'", "[", "UTC+", "a/", "年", "١", "e\u0301", "i ", "1.1.09 "])
    for (const size of [1000, 300_000]) {
      const text = bit.repeat(size);
      book.note({ text, iso: text, unix: text }, SAVED, "1", 1);
      book.read({ text, iso: text, unix: text }, SAVED, UTC);
      readZone(text);
      zoneFromClock(text, SAVED);
    }
  assert.ok(process.cpuUsage(start).user < 3_000_000);
});

// A seeded walk: the same dates in every run.
let seed = 7;
const random = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed % n;
};
const two = (n) => String(n).padStart(2, "0");
const formats = new Map();
const formatter = (lang, options) => {
  const key = lang + JSON.stringify(options);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(lang, options));
  return formats.get(key);
};
const offsetAt = (zone, at) => {
  if (!zone.name) return zone.minutes;
  const text = formatter("en", { timeZone: zone.name, timeZoneName: "longOffset" }).formatToParts(at * 1000).find((p) => p.type === "timeZoneName").value;
  const [, sign, h, m] = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(text);
  return sign ? (sign === "-" ? -1 : 1) * (Number(h) * 60 + Number(m)) : 0;
};

test("random instants, printed 50 and more ways, read back", () => {
  const zones = [UTC, { minutes: 60 }, { minutes: -300 }, { minutes: 330 }, { minutes: 765 }, { name: "Europe/Berlin" }, { name: "America/New_York" }, { name: "Australia/Sydney" }];
  const langs = ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ru", "uk", "cs", "sv", "da", "nb", "fi", "tr", "hu", "ro", "el"];
  const layouts = [
    (l) => `${l.D} ${l.short} ${l.dd}, ${l.y} ${l.h12}:${l.mi} ${l.ap}`,
    (l) => `${l.d}. ${l.of} ${l.y}, ${l.hh}:${l.mi}:${l.ss}`,
    (l) => `${l.dd} ${l.long} ${l.y} - ${l.hh}:${l.mi}`,
    (l) => `${l.short} ${l.d} ${l.y}, ${l.hh}:${l.mi}`,
    (l) => `${l.long} ${l.dd}, ${l.y}, ${l.h12}:${l.mi}:${l.ss} ${l.ap}`,
  ];
  const mixes = langs.flatMap((lang) => layouts.map((format) => ({ lang, format })));
  mixes.push(
    ...[
      (l) => `${l.dd}-${l.mm}-${l.y}, ${l.h12}:${l.mi} ${l.ap}`,
      (l) => `${l.mm}-${l.dd}-${l.y}, ${l.h12}:${l.mi} ${l.ap}`,
      (l) => `${l.dd}.${l.mm}.${l.yy}, ${l.hh}:${l.mi}`,
      (l) => `${l.mm}/${l.dd}/${l.yy} ${l.hh}:${l.mi}`,
      (l) => `${l.y}-${l.mm}-${l.dd} ${l.hh}:${l.mi}:${l.ss}`,
      (l) => `${l.d}.${l.m}.${l.y} klo ${l.hh}.${l.mi}`,
      (l) => `${l.y}年${l.m}月${l.d}日 ${l.hh}:${l.mi}`,
      (l) => `${l.y}년 ${l.m}월 ${l.d}일 ${l.ap === "pm" ? "오후" : "오전"} ${l.h12}:${l.mi}`,
    ].map((format) => ({ lang: "en", format })),
  );
  let checked = 0;
  for (const { lang, format } of mixes)
    for (const zone of zones) {
      const book = new DateBook();
      const all = [];
      for (let i = 0; i < 30; i++) {
        const at = utc(1999, 1, 1) + random(360_000_000);
        const at0 = new Date((at + offsetAt(zone, at) * 60) * 1000);
        // The hour that comes twice in autumn can't be told apart.
        if (offsetAt(zone, at - 7200) !== offsetAt(zone, at + 7200)) continue;
        const name = (options) => formatter(lang, { ...options, timeZone: "UTC" }).format(at0);
        const part = (options) => formatter(lang, { ...options, timeZone: "UTC" }).formatToParts(at0).find((p) => p.type === "month").value;
        const h = at0.getUTCHours();
        const l = {
          y: at0.getUTCFullYear(), m: at0.getUTCMonth() + 1, d: at0.getUTCDate(), hh: two(h), h12: h % 12 || 12, ap: h < 12 ? "am" : "pm",
          mi: two(at0.getUTCMinutes()), ss: two(at0.getUTCSeconds()), D: name({ weekday: "short" }),
          // These write "7. 3." when a day is with it.
          short: lang === "cs" || lang === "fi" ? name({ month: "short" }) : part({ month: "short", day: "numeric" }), of: part({ month: "long", day: "numeric" }), long: name({ month: "long" }),
        };
        Object.assign(l, { yy: two(l.y % 100), mm: two(l.m), dd: two(l.d) });
        const text = format(l);
        all.push({ text, at });
        book.note({ text }, SAVED);
      }
      for (const { text, at } of all) {
        const got = book.read({ text }, SAVED, zone);
        const want = got?.unit === "second" ? at : at - (at % 60);
        assert.deepEqual(got, { at: want, unit: got?.unit, exact: true }, `${lang} ${JSON.stringify(zone)}: ${text}`);
        checked++;
      }
    }
  assert.ok(checked > 20_000, String(checked));
});

test("vBulletin's German zone, WEZ +1, is GMT +1", () => {
  assert.deepEqual(readZone("Alle Zeitangaben in WEZ +1. Es ist jetzt 10:11 ."), { minutes: 60 });
  assert.deepEqual(readZone("Alle Zeitangaben in WEZ."), { minutes: 0 });
});

test("a bare UTC-5 is New York in winter, and not in summer", () => {
  const newYork = { name: "America/New_York" };
  assert.equal(isSameZone(newYork, { minutes: -300 }, Date.UTC(2010, 0, 5) / 1000), true);
  assert.equal(isSameZone(newYork, { minutes: -300 }, Date.UTC(2010, 6, 5) / 1000), false);
  assert.equal(isSameZone(null, { minutes: -300 }, 1), false);
});
