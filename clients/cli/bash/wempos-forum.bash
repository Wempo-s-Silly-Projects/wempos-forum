# shellcheck shell=bash
# SPDX-FileCopyrightText: 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Tab completion for wempos-forum, and how many notifications are waiting for
# your prompt. Put this in your ~/.bashrc:
#
#   source <(wempos-forum completion)
#   PS1='$(wempos_forum_unread)'"$PS1"      # if you want the number too

_wempos_forum_commands='@COMMANDS@'

_wempos_forum() {
  local current=${COMP_WORDS[COMP_CWORD]} line word index
  local -a typed=() parts=() offers=()
  # Options in between don't change which command it is.
  for ((index = 1; index < COMP_CWORD; index++)); do
    [[ ${COMP_WORDS[index]} == -* ]] || typed+=("${COMP_WORDS[index]}")
  done
  # "@an" becomes a member's name.
  if [[ $current == @?* ]]; then
    mapfile -t COMPREPLY < <("${COMP_WORDS[0]}" mention "$current" 2>/dev/null)
    return
  fi
  while IFS= read -r line; do
    read -ra parts <<<"$line"
    local fits=1 place=0
    for word in "${typed[@]}"; do
      if [[ ${parts[place]-} == [a-z0-9]* ]]; then
        [[ ${parts[place]} == "$word" ]] || { fits=0; break; }
        place=$((place + 1))
      else
        break
      fi
    done
    ((fits)) || continue
    if [[ $current == -* ]]; then
      # Only the options of a command that's typed out.
      [[ ${parts[place]-} == [a-z0-9]* ]] && continue
      for word in "${parts[@]}"; do
        [[ $word =~ ^--[a-z-]+ ]] && offers+=("${BASH_REMATCH[0]}")
      done
    elif [[ ${parts[place]-} == [a-z0-9]* ]]; then
      offers+=("${parts[place]}")
    else
      # A choice, like <action:dismiss|hide_post>.
      word=${parts[${#typed[@]}]-}
      if [[ $word == [\<\[]*:*\|* ]]; then
        word=${word#*:} word=${word%%[=>\]]*}
        IFS='|' read -ra parts <<<"$word"
        offers+=("${parts[@]}")
      fi
    fi
  done <<<"$_wempos_forum_commands"
  [[ $current == -* ]] && offers+=(--json --yes --spoilers --site --help)
  mapfile -t COMPREPLY < <(compgen -W "${offers[*]}" -- "$current" | sort -u)
  # Nothing of ours fits: it may be a file.
  [[ ${#COMPREPLY[@]} -gt 0 ]] || compopt -o default 2>/dev/null
}
complete -F _wempos_forum wempos-forum wf

# Shows "3 " when three notifications wait. It never makes your prompt wait: it
# reads what it knew last time and asks the forum in the background, at most
# once every five minutes.
wempos_forum_unread() {
  local folder=${XDG_CACHE_HOME:-$HOME/.cache}/wempos-forum count=0 fresh
  local file=$folder/unread
  [[ -r $file ]] && read -r count <"$file"
  if [[ -z $(find "$file" -mmin -5 2>/dev/null) ]]; then
    mkdir -p "$folder" && touch "$file"
    (
      fresh=$(wempos-forum me --json 2>/dev/null | sed -n 's/.*"unreadNotifications": \([0-9]*\).*/\1/p')
      printf '%s\n' "${fresh:-0}" >"$file"
    ) >/dev/null 2>&1 &
    disown
  fi
  [[ $count =~ ^[1-9][0-9]*$ ]] && printf '%s ' "$count"
  return 0
}
