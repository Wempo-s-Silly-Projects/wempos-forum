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

// The age at which someone can agree to an online service's data use on their
// own, per country: GDPR article 8 says 16 and lets each state pick 13 to 16.
//
// It only counts where consent is the legal basis. Accounts here rest on the
// contract with the member (api/legal.ts, section 3), so this table never
// decides who can join or keep an account, and sign-up doesn't read it. The one
// optional thing with its own consent box is the recovery email
// (api/recovery-email.ts); that's all eu_consent_age_enforced gates (OFF by
// default; docs/site-settings.md). A law that sets an age for using a service
// at all is something else: national-minimum-ages.ts. Not legal advice.
//
// verified: the age was read in the law itself or on an official page
// (2026-12-26). The rest come from secondary lists, keep 16 (the highest
// article 8 allows) and say so in their note. age null means the country has
// no fixed age: there's nothing to enforce, and no number is made up for it.
import type { AgeBracket } from "./member-facts.ts";

export interface ConsentAge {
  readonly age: number | null;
  readonly law: string;
  readonly source: string;
  readonly verified: boolean;
  readonly note?: string;
}

const row = (age: number | null, law: string, source: string, verified: boolean, note?: string): ConsentAge =>
  Object.freeze({ age, law, source, verified, ...(note ? { note } : {}) });

export const EU_CONSENT_AGES: Readonly<Record<string, ConsentAge>> = Object.freeze({
  AT: row(14, "Datenschutzgesetz (DSG) s.4(4)", "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10001597", true),
  BE: row(13, "Law of 30 July 2018 Art 7", "https://www.autoriteprotectiondonnees.be/publications/decision-quant-au-fond-n0-70-2025.pdf", true, "Read in a decision of the Belgian data protection authority (para 38), not in the statute itself."),
  BG: row(14, "Personal Data Protection Act Art 25v", "https://pernik-adms.justice.bg/upload/35731/ZZLD.pdf", true, "Covers all consent by under-14s, not only online services. Court-hosted copy; the same article was also seen on lex.bg."),
  CH: row(null, "No fixed age in the data protection act; depends on capacity of judgement", "https://childreninthedigitalworld.twobirds.com/home/switzerland", false, "GDPR Art 8 is not Swiss law. Around 13 is often assumed in practice. Secondary source only."),
  CY: row(14, "Law 125(I)/2018 s.8(1)", "https://www.cut.ac.cy/digitalAssets/472/472580_1law125_i_2018.pdf", true),
  CZ: row(15, "Act 110/2019 s.7", "https://www.zakonyprolidi.cz/cs/2019-110", true),
  DE: row(16, "GDPR Art 8(1) default (no national rule found)", "https://www.bundestag.de/resource/blob/1161752/EU-6-014-26.pdf", true, "No national deviation."),
  DK: row(15, "Databeskyttelsesloven s.6(2)", "https://eu.dk/samling/20241/beslutningsforslag/B95/spm/15/svar/2121939/2992198.pdf", true, "Raised from 13 in 2024; many older tables still say 13."),
  EE: row(13, "Personal Data Protection Act s.8", "https://www.riigiteataja.ee/en/eli/ee/523012019001/consolide/current", true),
  ES: row(14, "Ley Organica 3/2018 Art 7", "https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673", true, "A bill to raise it to 16 is pending."),
  FI: row(13, "Data Protection Act 1050/2018 s.5", "https://www.finlex.fi/api/media/statute-foreign-language-translation/687709/mainPdf/main.pdf", true),
  FR: row(15, "Loi 78-17 Art 45", "https://www.cnil.fr/fr/la-loi-informatique-et-libertes", true, "Under 15: joint consent of the child and a parent."),
  GB: row(13, "UK GDPR Art 8", "https://www.legislation.gov.uk/eur/2016/679/article/8", true, "Since 29 Apr 2026 regulations can move it anywhere from 13 to 16."),
  GR: row(15, "Law 4624/2019 Art 21", "https://www.dpa.gr/sites/default/files/2020-08/LAW%204624_2019_EN_TRANSLATED%20BY%20THE%20HDPA.PDF", true, "Separate from the under-15 social network ban that starts 1 Jan 2027 (Law 5350/2026)."),
  HR: row(16, "GDPR Implementation Act Art 19", "https://narodne-novine.nn.hr/clanci/sluzbeni/2018_05_42_805.html", true),
  HU: row(16, "GDPR Art 8(1) default (no national rule found)", "https://childreninthedigitalworld.twobirds.com/home/hungary", false, "Secondary source only."),
  IE: row(16, "Data Protection Act 2018 s.31", "https://www.irishstatutebook.ie/eli/2018/act/7/section/31/enacted/en/html", true),
  IS: row(13, "Act 90/2018 Art 10", "https://www.althingi.is/lagas/nuna/2018090.html", true, "EEA."),
  IT: row(14, "Codice privacy Art 2-quinquies", "https://www.garanteprivacy.it/temi/minori", true, "Law 234/2026 adds separate social network age rules, not applied yet."),
  LI: row(16, "GDPR Art 8(1) default (no national rule found)", "https://www.gesetze.li/konso/html/2018272000", true, "EEA. Read as the default because the act contains no child-consent age."),
  LT: row(14, "Law I-1374 Art 6", "https://e-seimas.lrs.lt/portal/legalAct/lt/TAD/TAIS.29193/asr", true),
  LU: row(16, "GDPR Art 8(1) default (no national rule found)", "https://childreninthedigitalworld.twobirds.com/home/luxembourg", false, "Secondary source only."),
  LV: row(13, "Personal Data Processing Law s.33", "https://likumi.lv/ta/en/en/id/300099-personal-data-processing-law", true),
  MT: row(13, "Subsidiary Legislation 586.11", "https://idpc.org.mt/our-office/legislation/", true, "Read on the data protection authority's page, not in the regulation itself."),
  NL: row(16, "UAVG Art 5", "https://wetten.overheid.nl/BWBR0040940/", true, "Also needs the legal representative's consent for under-16s where Art 8 does not apply but consent is the basis."),
  NO: row(13, "Personal Data Act s.5", "https://www.regjeringen.no/no/dokumenter/prop.-40-l-20262027/id3197528/?ch=11", true, "EEA. Proposal to raise it to 15 is pending."),
  PL: row(16, "GDPR Art 8(1) default (no national rule found)", "https://childreninthedigitalworld.twobirds.com/home/poland", false, "Secondary source only."),
  PT: row(13, "Lei 58/2019 Art 16", "https://diariodarepublica.pt/dr/detalhe/lei/58-2019-123815982", true),
  RO: row(16, "GDPR Art 8(1) default (no national rule found)", "https://childreninthedigitalworld.twobirds.com/home/romania", false, "Secondary source only."),
  SE: row(13, "Act 2018:218 ch.2 s.4", "https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2018218-med-kompletterande-bestammelser_sfs-2018-218/", true, "For children living in Sweden."),
  SI: row(15, "ZVOP-2 Art 8", "https://pisrs.si/api/datoteke/integracije/463380372", true, "If the service's own terms set a higher age, that age applies."),
  SK: row(16, "Act 18/2018 s.15", "https://static.slov-lex.sk/pdf/SK/ZZ/2018/18/ZZ_2018_18_20260818.pdf", true, "Replaced on 1 Jan 2027 by Act 339/2026, where no child-consent age was found, so the GDPR default of 16 would apply."),
});

// The youngest someone in each stored age group can be. Only the group is kept
// (member-facts.ts), so "13-15" has to count as 13.
const YOUNGEST_IN: Readonly<Record<AgeBracket, number>> = Object.freeze({ under: 0, "9-12": 9, "13-15": 13, "16-17": 16, "18+": 18 });

// Can this member agree on their own, by the strictest of the countries given?
// A country with no row or no fixed age asks for nothing. An unanswered age
// group only passes when no country asks.
export function canConsentAlone(countries: Iterable<string>, bracket: AgeBracket | ""): boolean {
  const needed = [...countries].flatMap((country) => EU_CONSENT_AGES[country]?.age ?? []);
  if (!needed.length) return true;
  return bracket !== "" && YOUNGEST_IN[bracket] >= Math.max(...needed);
}
