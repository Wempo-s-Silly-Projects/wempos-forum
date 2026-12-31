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
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

const main = document.getElementById("main");

// ---- the music ----------------------------------------------------------------

// Under /img/ because those files never wake the Worker, so they don't count
// against the free plan's daily requests.
const MUSIC = "/img/maintenance-music.mp3";
// The file plays from the start once, then goes around between these two
// (seconds). The end already rings out over the start, so there's no gap.
const LOOP = Object.freeze({ start: 3, end: 120 });
const VOLUME = 0.6;

const CHOICE = "maintenance-music";
// What browsers count as somebody being there. Until one of these, most of them
// keep a page silent. Safari only counts the end of a tap.
const SIGNS_OF_LIFE = ["pointerdown", "pointerup", "click", "keydown"];

// A browser that keeps nothing for us still plays, it only forgets the choice.
function wasMuted() {
  try {
    return localStorage.getItem(CHOICE) === "off";
  } catch {
    return false;
  }
}
function remember(wanted) {
  try {
    localStorage.setItem(CHOICE, wanted ? "on" : "off");
  } catch {
    // Storage is off or full.
  }
}

async function loadSong(audio) {
  const reply = await fetch(MUSIC);
  if (!reply.ok) throw new Error(`the music answered ${reply.status}`);
  const song = audio.createBufferSource();
  song.buffer = await audio.decodeAudioData(await reply.arrayBuffer());
  song.loop = true;
  song.loopStart = LOOP.start;
  song.loopEnd = LOOP.end;
  const volume = audio.createGain();
  volume.gain.value = VOLUME;
  song.connect(volume).connect(audio.destination);
  song.start();
}

/** Plays by itself, or from the first tap or key where the browser wants one. Returns the mute button. */
function musicButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "music";
  const audio = new AudioContext();
  let wanted = !wasMuted();
  let song = "none"; // then "loading", and "ready" or "failed"

  const playing = () => wanted && song !== "failed" && audio.state === "running";
  const label = () => {
    if (wanted && song === "failed") return "the music didn't load. try again?";
    return playing() ? "mute the music" : "play the music";
  };
  // Nothing downloads before the browser lets it play.
  const update = async () => {
    button.textContent = label();
    if (!playing() || song !== "none") return;
    song = "loading";
    try {
      await loadSong(audio);
      song = "ready";
    } catch (error) {
      console.warn("maintenance music:", error);
      song = "failed";
    }
    button.textContent = label();
  };
  // Where sound is still blocked, resume() waits or refuses. The state says which.
  const play = () => {
    audio.resume().catch(() => {});
    update();
  };

  button.addEventListener("click", () => {
    wanted = !playing();
    remember(wanted);
    if (!wanted) {
      audio.suspend();
      update();
      return;
    }
    if (song === "failed") song = "none";
    play();
  });
  for (const sign of SIGNS_OF_LIFE) {
    document.addEventListener(sign, (event) => {
      // The button decides for itself.
      if (wanted && audio.state !== "running" && !button.contains(event.target)) play();
    });
  }
  audio.addEventListener("statechange", update);
  if (wanted) play();
  else {
    audio.suspend();
    update();
  }
  return button;
}

// ---- the page -----------------------------------------------------------------

if (main) {
  const heading = document.createElement("h1");
  heading.textContent = "we're down for maintenance:(";

  const message = document.createElement("p");
  message.textContent = "the site is temporarily unavailable as we are making things more awesome. we'll be back soon:3";

  const retryLine = document.createElement("p");
  const retry = document.createElement("a");
  retry.href = "/";
  retry.textContent = "reload";

  retryLine.append(retry);
  main.replaceChildren(heading, message, retryLine);
  // A browser that can't play it doesn't get the button.
  if ("AudioContext" in window) {
    const musicLine = document.createElement("p");
    musicLine.append(musicButton());
    retryLine.before(musicLine);
  }
}
