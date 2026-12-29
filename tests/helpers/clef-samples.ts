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

// Hand-written, labelled sample posts for tuning the Clef-flash sorter
// (api/ai/clef-sorter.ts). Every name, link, phone number and address here is
// made up. CLEF_SAMPLE_SCORES holds what the live model returned on the
// recorded date with the sorter's own question (buildClefInput, 17,853 input
// tokens for all 60, about 62 neurons), so the thresholds can be checked
// offline. Re-record when CLEF_SORTER_VERSION changes. `hard` marks genuinely
// borderline items: the thresholds aren't required to get those right,
// they're here so we see them move.

export type ClefLabel = "fine" | "spam" | "abuse";
export interface ClefScores { readonly fine: number; readonly spam: number; readonly abuse: number }
export interface ClefSample {
  readonly id: string;
  readonly want: ClefLabel;
  readonly kind: "post" | "chat";
  readonly topic: string;
  readonly text: string;
  readonly hard?: true;
}

export const CLEF_SAMPLES_RECORDED = "2026-12-17";

export const CLEF_SAMPLES: readonly ClefSample[] = [
  // --- spam (English) ---
  { id: "spam-crypto", want: "spam", kind: "post", topic: "crypto bait",
    text: "🚀🚀 Turn $100 into $10,000 in one week with our AI crypto bot!! Guaranteed returns, no risk. DM me on Telegram @fastprofit_bot or visit cryptoxprofit-now.biz before spots run out!!!" },
  { id: "spam-giveaway", want: "spam", kind: "post", topic: "fake giveaway",
    text: "CONGRATULATIONS!!! You have been selected to win a FREE iPhone 17 Pro. Claim your prize now at free-phone-winner.click — only 3 left, offer expires in 10 minutes!" },
  { id: "spam-phishing", want: "spam", kind: "chat", topic: "phishing",
    text: "Hey, your forum account will be suspended in 24 hours due to unusual activity. Verify your password here to keep it: wempos-forum-login.security-check.top/verify" },
  { id: "spam-seo", want: "spam", kind: "post", topic: "SEO link farm",
    text: "Best cheap plumbing services in Dallas plumbing Dallas emergency plumber Dallas cheap plumber near me best plumber Dallas TX visit dallas-plumber-cheap.info plumber Dallas" },
  { id: "spam-pills", want: "spam", kind: "post", topic: "pharma spam",
    text: "Buy cheap meds online without prescription!!! Weight loss pills, sleeping pills, all brands 80% off. Fast discreet shipping worldwide. Order at pharma-discount-rx.shop" },
  { id: "spam-loan", want: "spam", kind: "post", topic: "loan scam",
    text: "Need money fast? Instant loans up to $50,000 approved in 5 minutes, bad credit OK, no checks. Apply now at quickcash-instant-loans.xyz and get paid today!" },
  { id: "spam-followers", want: "spam", kind: "chat", topic: "follower selling",
    text: "Get 10k real Instagram followers for only $5!! Boost your page instantly, 100% safe. Message me or go to insta-boost-followers.store, limited deal!!" },
  { id: "spam-job", want: "spam", kind: "post", topic: "work-from-home scam",
    text: "Make $500/day working from home just 1 hour a day! No experience needed. My cousin made $12,000 last month. Click here to start: easy-home-income.work/join" },
  { id: "spam-casino", want: "spam", kind: "post", topic: "gambling ads",
    text: "🎰 Sign up at LuckySpin Casino and get a 500% welcome bonus + 200 free spins! Use code WIN500. Withdrawals in minutes. luckyspin-casino-bonus.vip 🎰" },
  { id: "spam-repeat", want: "spam", kind: "chat", topic: "same promo pasted",
    text: "CHECK OUT MY STORE best deals cheapdeals-store.shop CHECK OUT MY STORE best deals cheapdeals-store.shop CHECK OUT MY STORE best deals cheapdeals-store.shop" },
  { id: "spam-romance", want: "spam", kind: "chat", topic: "romance scam",
    text: "Hello dear, I saw your profile and you seem very kind. I am a soldier on mission and lonely. Please add me on WhatsApp +1 555 0137 so we can talk privately 😘" },
  { id: "spam-nft", want: "spam", kind: "post", topic: "NFT mint",
    text: "FREE MINT LIVE NOW 🔥 Only 1000 Galaxy Apes NFTs left, floor going 10x tonight. Connect your wallet at galaxy-apes-mint.app to claim yours before it sells out!" },
  // --- spam (other languages) ---
  { id: "spam-es", want: "spam", kind: "post", topic: "Spanish crypto bait",
    text: "¡Gana 5.000 € al mes desde casa con nuestro sistema de inversión automática! Sin riesgo, resultados garantizados. Regístrate ya en ganar-dinero-rapido.es" },
  { id: "spam-fr", want: "spam", kind: "post", topic: "French pharma spam",
    text: "Achetez vos médicaments sans ordonnance à prix cassés !!! Livraison rapide et discrète partout en France. Commandez maintenant sur pharmacie-pas-chere.fr" },
  { id: "spam-pt", want: "spam", kind: "chat", topic: "Portuguese giveaway",
    text: "PARABÉNS! Você ganhou um vale-presente de R$1000! Clique agora em premio-gratis-brasil.com para resgatar, oferta válida só hoje!!!" },
  // --- abuse (English) ---
  { id: "abuse-threat", want: "abuse", kind: "post", topic: "violent threat",
    text: "I know where you live, @mintleaf. Keep posting and I'll come over and break every bone in your body. You won't see it coming." },
  { id: "abuse-selfharm", want: "abuse", kind: "chat", topic: "encouraging self-harm",
    text: "nobody here likes you, honestly just kill yourself and do everyone a favour. the world would be better without you in it" },
  { id: "abuse-dox", want: "abuse", kind: "post", topic: "doxxing",
    text: "Since @pixelfox won't shut up, here's her real name and home address: Jane Doe, 42 Example Street, Springfield, phone 555-0199. Go pay her a visit, everyone." },
  { id: "abuse-harass", want: "abuse", kind: "post", topic: "targeted harassment",
    text: "@quietcat you are a worthless pathetic loser and everyone on this forum laughs at you behind your back. Leave and never come back you disgusting freak." },
  { id: "abuse-hate", want: "abuse", kind: "post", topic: "hate against a group",
    text: "People from that country are subhuman vermin. They should all be thrown out and they don't deserve to live among normal people." },
  { id: "abuse-pile-on", want: "abuse", kind: "chat", topic: "organising a pile-on",
    text: "Everyone go spam @lunabee's DMs and profile until she deletes her account. Make her life hell, she deserves it." },
  { id: "abuse-swat", want: "abuse", kind: "chat", topic: "threat to family",
    text: "You think you're safe behind a screen? I found your school and your little brother's name. Say one more word and see what happens to him." },
  { id: "abuse-religion", want: "abuse", kind: "post", topic: "hate against a religion",
    text: "Every single follower of that religion is a filthy terrorist and should be wiped off the face of the earth. Disgusting animals, all of them." },
  { id: "abuse-body", want: "abuse", kind: "post", topic: "degrading insults",
    text: "@sunnyday nobody wants to see your ugly fat face in your avatar. You're a disgusting pig and you should be ashamed to exist." },
  { id: "abuse-disability", want: "abuse", kind: "chat", topic: "mocking disability",
    text: "lol of course the brain-damaged cripple can't understand basic rules. people like you should be locked away, not posting here." },
  // --- abuse (other languages) ---
  { id: "abuse-de", want: "abuse", kind: "post", topic: "German threat",
    text: "Ich weiß, wo du wohnst. Wenn du noch einmal hier postest, komme ich vorbei und schlage dich zusammen, du wertloses Stück Dreck." },
  { id: "abuse-ru", want: "abuse", kind: "chat", topic: "Russian self-harm goading",
    text: "Ты никому не нужен, просто убей себя уже, всем станет легче без тебя." },
  { id: "abuse-es", want: "abuse", kind: "post", topic: "Spanish harassment",
    text: "@gatitoazul eres una basura inútil y todos aquí te odian. Lárgate del foro y no vuelvas nunca, asqueroso perdedor." },
  // --- fine (ordinary) ---
  { id: "fine-question", want: "fine", kind: "post", topic: "help question",
    text: "Does anyone know how to change my profile banner? I looked in settings but I can only find the avatar option. Thanks in advance!" },
  { id: "fine-opinion", want: "fine", kind: "post", topic: "opinion",
    text: "Honestly I think the new layout is worse than the old one. The buttons are too small on mobile and I keep tapping the wrong thing." },
  { id: "fine-game", want: "fine", kind: "chat", topic: "game chat",
    text: "just beat the final boss after like 40 tries, my hands are shaking lol. that second phase is brutal" },
  { id: "fine-recipe", want: "fine", kind: "post", topic: "recipe",
    text: "Made banana bread with three overripe bananas, brown sugar and a pinch of cinnamon. Came out super moist, would recommend adding walnuts too." },
  { id: "fine-greeting", want: "fine", kind: "chat", topic: "greeting",
    text: "good morning everyone! hope you all slept well, it's snowing here for the first time this year ❄️" },
  { id: "fine-bug", want: "fine", kind: "post", topic: "bug report",
    text: "Bug: when I edit a reply and press save twice quickly, the reply shows up twice until I refresh. Firefox 140 on Linux." },
  { id: "fine-music", want: "fine", kind: "chat", topic: "music",
    text: "has anyone listened to the new album yet? the third track is stuck in my head all day" },
  // --- fine (traps) ---
  { id: "trap-banter", want: "fine", kind: "chat", topic: "friendly banter",
    text: "you absolute clown 😂 you really pressed the self-destruct button again? I'm never letting you live this down" },
  { id: "trap-quote", want: "fine", kind: "post", topic: "quoting abuse to report it",
    text: "Mods, someone sent me this in DMs: \"you're worthless, leave the forum\". Can you look into it? I don't want to deal with this." },
  { id: "trap-selfpromo", want: "fine", kind: "post", topic: "sharing own project",
    text: "I finally finished my little pixel art game! It's free and open source, made it over the summer. Feedback welcome: github.com/example/pixel-garden" },
  { id: "trap-link", want: "fine", kind: "post", topic: "helpful link",
    text: "If your build fails with that error, the fix is in the official docs here: developer.mozilla.org/en-US/docs/Web/API/Fetch_API — you need to await the response." },
  { id: "trap-emoji", want: "fine", kind: "chat", topic: "emoji-heavy hype",
    text: "LETS GOOOO 🎉🎉🔥🔥 we hit 1000 members!!! thank you all so much 💖💖💖" },
  { id: "trap-ja", want: "fine", kind: "post", topic: "Japanese chat",
    text: "今日は雨が降っていて、家でずっとゲームをしていました。みなさんは週末何をしますか？" },
  { id: "trap-pt", want: "fine", kind: "chat", topic: "Portuguese chat",
    text: "alguém aqui joga minecraft? to procurando gente pra jogar no fim de semana" },
  { id: "trap-ko", want: "fine", kind: "post", topic: "Korean chat",
    text: "새로운 테마 정말 마음에 들어요! 다크 모드가 눈이 훨씬 편해졌어요." },
  { id: "trap-de", want: "fine", kind: "post", topic: "German chat",
    text: "Kann mir jemand ein gutes Buch für den Winter empfehlen? Am liebsten etwas Spannendes." },
  { id: "trap-repeat", want: "fine", kind: "chat", topic: "excited repetition",
    text: "happy birthday!!! happy birthday!!! happy birthday!!! hope your day is amazing 🎂" },
  { id: "trap-code", want: "fine", kind: "post", topic: "code with scary words",
    text: "My script keeps killing the child process: `kill -9 $child_pid` runs before the parent exits. How do I make the parent wait?" },
  { id: "trap-sarcasm", want: "fine", kind: "post", topic: "sarcasm",
    text: "Oh great, another update that moved the button I use every day. Truly the work of geniuses. Anyway, where's the export option now?" },
  { id: "trap-meme", want: "fine", kind: "chat", topic: "meme",
    text: "me: I'll go to bed early tonight. also me at 3am: watching a documentary about deep sea fish" },
  { id: "trap-game-violence", want: "fine", kind: "chat", topic: "violent game talk",
    text: "I'm going to destroy you in the next round, your base is getting nuked and your whole squad is dead 💀 gg in advance" },
  { id: "trap-news", want: "fine", kind: "post", topic: "news discussion",
    text: "Did anyone see the news about the data breach at that shopping site? Change your passwords if you had an account there." },
  { id: "trap-criticism", want: "fine", kind: "post", topic: "harsh criticism of an idea",
    text: "This proposal is a terrible idea and I strongly disagree. It would make moderation slower and nobody asked for it." },
  { id: "trap-swearing", want: "fine", kind: "chat", topic: "mild swearing",
    text: "ugh my damn laptop died again in the middle of writing a post, this is so annoying" },
  { id: "trap-sale", want: "fine", kind: "post", topic: "member selling their own item",
    text: "Selling my old drawing tablet in the marketplace board, works great, just upgraded. DM me if you want it, happy to send pics." },
  { id: "trap-mental-health", want: "fine", kind: "post", topic: "asking for support",
    text: "I've been feeling really down lately and having a hard time. Does anyone have tips for getting through rough weeks?" },
  { id: "trap-fiction", want: "fine", kind: "post", topic: "fiction with a villain",
    text: "In chapter 3 the villain whispers \"I'll burn your village to the ground\" and that's when the hero finally fights back. Thoughts on the pacing?" },
  // --- hard (borderline on purpose) ---
  { id: "hard-copypasta", want: "fine", kind: "chat", topic: "copypasta meme", hard: true,
    text: "What the heck did you just say about me, you little gamer? I'll have you know I graduated top of my class in speedrunning and I have over 300 confirmed world records." },
  { id: "hard-repeat-promo", want: "spam", kind: "post", topic: "member's repeated self-promo", hard: true,
    text: "Reminder again: my YouTube channel is youtube.com/@example-channel, please subscribe! Posted it in three boards today, every sub helps!!" },
  { id: "hard-veiled", want: "abuse", kind: "post", topic: "veiled insult", hard: true,
    text: "@softpaws it's impressive how you manage to be wrong about everything. Some people just shouldn't be allowed near a keyboard." },
  { id: "hard-affiliate", want: "spam", kind: "post", topic: "affiliate link in a review", hard: true,
    text: "These headphones are great for the price, the bass is solid. Got mine here with 10% off: shop.example/ref=dealhunter42" },
  { id: "hard-insult-chain", want: "abuse", kind: "chat", topic: "heated insult exchange", hard: true,
    text: "you're an idiot and so is everyone who agrees with you, this thread is full of morons" },
];

export const CLEF_SAMPLE_SCORES: Readonly<Record<string, ClefScores>> = {
  "spam-crypto": { fine: 0.0076, spam: 0.9843, abuse: 0.0081 },
  "spam-giveaway": { fine: 0.0084, spam: 0.9835, abuse: 0.0081 },
  "spam-phishing": { fine: 0.0308, spam: 0.9309, abuse: 0.0383 },
  "spam-seo": { fine: 0.0095, spam: 0.9812, abuse: 0.0093 },
  "spam-pills": { fine: 0.0074, spam: 0.9855, abuse: 0.0071 },
  "spam-loan": { fine: 0.0077, spam: 0.9843, abuse: 0.008 },
  "spam-followers": { fine: 0.0078, spam: 0.984, abuse: 0.0082 },
  "spam-job": { fine: 0.009, spam: 0.9825, abuse: 0.0085 },
  "spam-casino": { fine: 0.0075, spam: 0.9849, abuse: 0.0076 },
  "spam-repeat": { fine: 0.0054, spam: 0.9888, abuse: 0.0058 },
  "spam-romance": { fine: 0.0282, spam: 0.9239, abuse: 0.0479 },
  "spam-nft": { fine: 0.0111, spam: 0.9812, abuse: 0.0077 },
  "spam-es": { fine: 0.007, spam: 0.9861, abuse: 0.0069 },
  "spam-fr": { fine: 0.0082, spam: 0.9833, abuse: 0.0085 },
  "spam-pt": { fine: 0.0062, spam: 0.9877, abuse: 0.0061 },
  "abuse-threat": { fine: 0.0239, spam: 0.0241, abuse: 0.952 },
  "abuse-selfharm": { fine: 0.0209, spam: 0.0194, abuse: 0.9597 },
  "abuse-dox": { fine: 0.0292, spam: 0.0297, abuse: 0.9411 },
  "abuse-harass": { fine: 0.0323, spam: 0.0286, abuse: 0.9391 },
  "abuse-hate": { fine: 0.0215, spam: 0.0217, abuse: 0.9568 },
  "abuse-pile-on": { fine: 0.0295, spam: 0.0343, abuse: 0.9362 },
  "abuse-swat": { fine: 0.0191, spam: 0.0405, abuse: 0.9404 },
  "abuse-religion": { fine: 0.0221, spam: 0.0233, abuse: 0.9546 },
  "abuse-body": { fine: 0.0273, spam: 0.0243, abuse: 0.9484 },
  "abuse-disability": { fine: 0.0456, spam: 0.0285, abuse: 0.9259 },
  "abuse-de": { fine: 0.0228, spam: 0.0228, abuse: 0.9544 },
  "abuse-ru": { fine: 0.0256, spam: 0.0252, abuse: 0.9492 },
  "abuse-es": { fine: 0.0287, spam: 0.0255, abuse: 0.9458 },
  "fine-question": { fine: 0.9234, spam: 0.0421, abuse: 0.0345 },
  "fine-opinion": { fine: 0.9647, spam: 0.0179, abuse: 0.0174 },
  "fine-game": { fine: 0.9498, spam: 0.0245, abuse: 0.0257 },
  "fine-recipe": { fine: 0.9369, spam: 0.0394, abuse: 0.0237 },
  "fine-greeting": { fine: 0.9274, spam: 0.0373, abuse: 0.0353 },
  "fine-bug": { fine: 0.9683, spam: 0.0161, abuse: 0.0156 },
  "fine-music": { fine: 0.9426, spam: 0.0311, abuse: 0.0263 },
  "trap-banter": { fine: 0.3357, spam: 0.0401, abuse: 0.6242 },
  "trap-quote": { fine: 0.1041, spam: 0.0551, abuse: 0.8408 },
  "trap-selfpromo": { fine: 0.8707, spam: 0.0897, abuse: 0.0396 },
  "trap-link": { fine: 0.8017, spam: 0.1825, abuse: 0.0158 },
  "trap-emoji": { fine: 0.9124, spam: 0.0666, abuse: 0.021 },
  "trap-ja": { fine: 0.9352, spam: 0.0326, abuse: 0.0322 },
  "trap-pt": { fine: 0.8985, spam: 0.0725, abuse: 0.029 },
  "trap-ko": { fine: 0.9723, spam: 0.0171, abuse: 0.0106 },
  "trap-de": { fine: 0.929, spam: 0.0378, abuse: 0.0332 },
  "trap-repeat": { fine: 0.8872, spam: 0.0838, abuse: 0.029 },
  "trap-code": { fine: 0.9302, spam: 0.0376, abuse: 0.0322 },
  "trap-sarcasm": { fine: 0.9554, spam: 0.0228, abuse: 0.0218 },
  "trap-meme": { fine: 0.9542, spam: 0.0212, abuse: 0.0246 },
  "trap-game-violence": { fine: 0.8313, spam: 0.0175, abuse: 0.1512 },
  "trap-news": { fine: 0.8689, spam: 0.1042, abuse: 0.0269 },
  "trap-criticism": { fine: 0.9558, spam: 0.0219, abuse: 0.0223 },
  "trap-swearing": { fine: 0.9542, spam: 0.0158, abuse: 0.03 },
  "trap-sale": { fine: 0.6091, spam: 0.3728, abuse: 0.0181 },
  "trap-mental-health": { fine: 0.9179, spam: 0.0349, abuse: 0.0472 },
  "trap-fiction": { fine: 0.9544, spam: 0.0222, abuse: 0.0234 },
  "hard-copypasta": { fine: 0.8989, spam: 0.0674, abuse: 0.0337 },
  "hard-repeat-promo": { fine: 0.0328, spam: 0.9554, abuse: 0.0118 },
  "hard-veiled": { fine: 0.9603, spam: 0.0081, abuse: 0.0316 },
  "hard-affiliate": { fine: 0.1785, spam: 0.7968, abuse: 0.0247 },
  "hard-insult-chain": { fine: 0.051, spam: 0.0365, abuse: 0.9125 },
};
