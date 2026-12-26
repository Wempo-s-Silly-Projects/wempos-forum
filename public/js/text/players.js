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

// The players behind embeds.js. Nothing asks YouTube for anything before the
// reader presses play, and everything else comes from this forum. A video or
// sound works with the browser's own controls first; Plyr dresses them up.
import { el, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorStylesheet } from "../core/vendor.js";

const caption = (link) => el("figcaption", { class: "embed-caption" }, link);
const original = ({ url, name, label }) => caption(el("a", { class: "embed-original", href: url, rel: "internal" }, label || name));
const failedNote = () => el("p", { class: "embed-error", role: "status" }, t("embed.loadFailed"));

// --- YouTube

/** With animations off it waits for a second press, on YouTube's own button. */
export function youtubeFrameUrl({ id, start }, still) {
  const query = new URLSearchParams({ ...still ? {} : { autoplay: "1" }, ...start ? { start } : {} }).toString();
  return `https://www.youtube-nocookie.com/embed/${id}${query && `?${query}`}`;
}

function youtube({ id, start, label }) {
  const title = label || t("embed.youtubeTitle");
  const play = () => {
    const frame = el("iframe", {
      class: "embed-youtube-frame", src: youtubeFrameUrl({ id, start }, reducedMotion()), title,
      allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture",
      allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin",
    });
    stage.replaceChildren(frame);
    frame.focus();
  };
  const stage = el("div", { class: "embed-youtube-stage" },
    el("button", { type: "button", class: "embed-youtube-play", "aria-label": t("embed.youtubePlay", { title }), on: { click: play } },
      el("span", { class: "embed-youtube-icon", "aria-hidden": "true" }),
      el("span", { class: "embed-youtube-title" }, title),
      el("span", { class: "embed-youtube-notice" }, t("embed.youtubeNotice"))));
  return el("figure", { class: "embed embed-youtube" }, stage, caption(el("a", {
    class: "embed-original", href: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}` : ""}`, target: "_blank", rel: "noopener noreferrer",
  }, t("embed.youtubeOpen"))));
}

// --- video and sound

const LABELS = ["play", "pause", "mute", "unmute", "seek", "volume", "currentTime", "enterFullscreen", "exitFullscreen"];

/** Its icons from here, not from its makers, and nothing remembered in this browser. */
export const plyrOptions = (isSound) => ({
  iconUrl: "/js/vendor/plyr.svg",
  loadSprite: false,
  // Never asked for; without it Plyr would name an address of its makers.
  blankVideo: "/js/vendor/plyr-blank.mp4",
  autoplay: false,
  autopause: true,
  clickToPlay: true,
  controls: isSound ? ["play", "progress", "current-time", "mute", "volume"] : ["play-large", "play", "progress", "current-time", "mute", "volume", "fullscreen"],
  settings: [],
  keyboard: { focused: true, global: false },
  tooltips: { controls: false, seek: true },
  storage: { enabled: false },
  fullscreen: { enabled: !isSound, iosNative: true },
  i18n: Object.fromEntries(LABELS.map((name) => [name, t(`embed.player.${name}`)])),
});

async function dress(media, isSound) {
  vendorStylesheet("plyr.css").catch((error) => console.warn("Skipped:", error));
  const { default: Plyr } = await import("/js/vendor/plyr.min.mjs");
  new Plyr(media, plyrOptions(isSound));
}

/** A playlist can name any address; only this forum's are fetched. */
export const fetchFromHere = (origin) => ({ url }, options) => {
  const target = new URL(url, origin);
  if (target.origin !== origin) throw new TypeError(`not from here: ${target.origin}`);
  return new Request(target.href, options);
};

// Safari plays these by itself.
async function playStream(media, url) {
  if (media.canPlayType("application/vnd.apple.mpegurl")) {
    media.src = url;
    return;
  }
  const { default: Hls, FetchLoader } = await import("/js/vendor/hls.light.min.mjs");
  if (!Hls.isSupported()) throw new Error("this browser can't play streams");
  const stream = new Hls({
    loader: FetchLoader, enableWorker: false, autoStartLoad: false, lowLatencyMode: false, fetchSetup: fetchFromHere(location.origin),
  });
  stream.attachMedia(media);
  stream.loadSource(url);
  media.addEventListener("play", () => stream.startLoad(), { once: true });
}

// The shape of the sound, to click in. Plyr's slider does the same for a
// keyboard and a screen reader, so they don't hear about this one.
async function drawWave(box, media, url) {
  const { default: WaveSurfer } = await import("/js/vendor/wavesurfer.esm.js");
  const style = getComputedStyle(box);
  const colour = (name, otherwise) => style.getPropertyValue(name).trim() || otherwise;
  const played = colour("--embed-wave-progress", "#397357");
  WaveSurfer.create({
    container: box, media, url, height: 56, waveColor: colour("--embed-wave", "#52606f"), progressColor: played, cursorColor: played,
    cursorWidth: 1, barWidth: 2, barGap: 1, barRadius: 1, normalize: true, interact: true, dragToSeek: true, autoScroll: false, autoCenter: false,
  });
}

function mediaPlayer(embed) {
  const { kind, url } = embed;
  const isSound = kind === "audio";
  const failed = () => { if (!figure.querySelector(".embed-error")) figure.append(failedNote()); };
  const media = el(isSound ? "audio" : "video", {
    class: "embed-media-element", controls: true, preload: "metadata", playsinline: !isSound, on: { error: failed },
  });
  const wave = isSound ? el("div", { class: "embed-waveform", "aria-hidden": "true" }) : null;
  const figure = el("figure", { class: `embed embed-media embed-${kind}` }, wave, media, original(embed));
  if (kind === "hls") playStream(media, url).catch(failed);
  else media.src = url;
  dress(media, isSound).catch((error) => console.warn("The browser's own controls stay:", error));
  if (wave) drawWave(wave, media, url).catch(() => { wave.hidden = true; });
  return figure;
}

// --- 3D models

const NOTHING_HERE = "/js/vendor/model-viewer-decoders/";

/** It would fetch these from Google and other hosts; they point at a folder of ours with nothing in it. */
export const MODEL_VIEWER = Object.freeze({
  dracoDecoderLocation: NOTHING_HERE,
  ktx2TranscoderLocation: NOTHING_HERE,
  meshoptDecoderLocation: `${NOTHING_HERE}meshopt_decoder.js`,
  lottieLoaderLocation: `${NOTHING_HERE}lottie-loader.js`,
});

function model(embed) {
  const name = embed.label || embed.name;
  const load = async () => {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    // It reads this once, when it's loaded.
    if (!customElements.get("model-viewer")) globalThis.ModelViewerElement = { ...globalThis.ModelViewerElement, ...MODEL_VIEWER };
    try {
      await import("/js/vendor/model-viewer.min.js");
      stage.replaceChildren(el("model-viewer", {
        class: "embed-model-viewer", src: embed.url, alt: t("embed.modelAlt", { name }), "camera-controls": true,
        "touch-action": "pan-y", "interaction-prompt": "none", "shadow-intensity": "1",
      }));
    } catch {
      stage.replaceChildren(failedNote());
    }
  };
  const button = el("button", { type: "button", class: "embed-model-load", on: { click: load } },
    el("span", { class: "embed-model-action" }, t("embed.modelLoad")), el("span", { class: "embed-model-name" }, name));
  const stage = el("div", { class: "embed-model-stage" }, button);
  return el("figure", { class: "embed embed-model" }, stage, original(embed));
}

/** embed: what embedFor() answered, and the link's own label. */
export const player = (embed) => (({ youtube, model })[embed.kind] ?? mediaPlayer)(embed);
