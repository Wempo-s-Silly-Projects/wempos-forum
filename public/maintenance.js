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

  const audio = new Audio("/Gentle%20Stories.mp3");
  audio.loop = true;
  audio.playsInline = true;

  const unlockAudio = () => {
    audio.play()
      .then(() => {
        window.removeEventListener("touchend", unlockAudio);
        window.removeEventListener("click", unlockAudio);
      })
      .catch(err => console.log("Waiting for valid tap:", err));
  };

  window.addEventListener("touchend", unlockAudio);
  window.addEventListener("click", unlockAudio);
}
