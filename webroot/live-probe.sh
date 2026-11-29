#!/system/bin/sh
# Read-only USB playback telemetry. No configuration, mixer, or service writes.
# Optional path argument permits fixture testing; the WebUI never passes one.
ROOT="${1:-/proc/asound}"
# Second argument is only a host-side fixture file. On Android, use a
# bounded read of audio policy only when hardware playback is not visible.
policy_scan() {
  parser="${0%/*}/live-policy.awk"
  if [ -n "${2:-}" ]; then
    awk -f "$parser" "$2" 2>/dev/null || printf 'POLICY_RESULT|unavailable\n'
  elif [ "$#" -eq 0 ]; then
    if command -v dumpsys >/dev/null 2>&1 && dump=$(dumpsys -t 2 media.audio_policy 2>/dev/null) && [ -n "$dump" ]; then
      printf '%s\n' "$dump" | awk -f "$parser" 2>/dev/null || printf 'POLICY_RESULT|unavailable\n'
    else
      printf 'POLICY_RESULT|unavailable\n'
    fi
  else
    printf 'POLICY_RESULT|unavailable\n'
  fi
}
eq_status() {
  [ "$#" -ne 0 ] || sh "${0%/*}/eqctl.sh" status 2>/dev/null || :
}
# The EQ heartbeat is independent of the USB rate probe.
hardware_seen=0
printf 'HIFI_LIVE_V1\n'
if [ ! -d "$ROOT" ] || [ ! -r "$ROOT" ] || [ ! -x "$ROOT" ]; then
  printf 'RESULT|unavailable\n'
  policy_scan "$@"
  eq_status "$@"
  exit 0
fi
found=0
for card in "$ROOT"/card[0-9]*; do
  [ -d "$card" ] || continue
  n=${card##*card}
  case "$n" in ''|*[!0-9]*) continue ;; esac
  usb=0
  [ -f "$card/usbid" ] && usb=1
  if [ "$usb" -eq 0 ]; then
    for stream in "$card"/stream[0-9]*; do
      [ -f "$stream" ] || continue
      if head -n1 "$stream" 2>/dev/null | grep -qi ' at usb-'; then usb=1; break; fi
    done
  fi
  if [ "$usb" -eq 0 ] && [ -r "$ROOT/cards" ]; then
    awk -v n="$n" '$1==n && /USB-Audio/ { hit=1 } END { exit !hit }' "$ROOT/cards" && usb=1
  fi
  [ "$usb" -eq 1 ] || continue
  found=1
  printf 'CARD|%s\n' "$n"
  active=0
  known_idle=0
  uncertain=0
  for sub in "$card"/pcm*p/sub[0-9]*; do
    [ -d "$sub" ] || continue
    pcm=${sub%/*}; pcm=${pcm##*/}; sid=${sub##*/}
    case "$pcm/$sid" in *[!a-zA-Z0-9/]*) continue ;; esac
    hp=$(cat "$sub/hw_params" 2>/dev/null) || { uncertain=1; continue; }
    status=$(cat "$sub/status" 2>/dev/null) || { uncertain=1; continue; }
    # A closed PCM is not an active playback stream. A configured but paused
    # PCM must never be shown as currently playing.
    if [ "$hp" = closed ] && [ "$status" = closed ]; then
      known_idle=1; continue
    fi
    state=$(printf '%s\n' "$status" | awk '$1=="state:" {print $2; exit}')
    case "$state" in
      RUNNING|DRAINING)
        fields=$(printf '%s\n' "$hp" | awk '
          $1=="rate:" && $2 ~ /^[0-9]+$/ {r=$2}
          $1=="format:" && $2 ~ /^[A-Za-z0-9_]+$/ {f=$2}
          $1=="channels:" && $2 ~ /^[0-9]+$/ {c=$2}
          END { if(r>0) printf "%d|%s|%s", r, f, c }')
        if [ -n "$fields" ]; then
          # Recheck state after reading rate, to avoid a stale closed/paused
          # stream masquerading as active during a routing change.
          again=$(cat "$sub/status" 2>/dev/null | awk '$1=="state:" {print $2; exit}')
          case "$again" in RUNNING|DRAINING)
            printf 'PCM|%s|%s/%s|%s|%s\n' "$n" "$pcm" "$sid" "$again" "$fields"
            active=1; hardware_seen=1 ;;
          *) uncertain=1 ;;
          esac
        else
          uncertain=1
        fi ;;
      XRUN) known_idle=1; printf 'XRUN|%s|%s/%s\n' "$n" "$pcm" "$sid" ;;
      PREPARED|SETUP|OPEN|PAUSED|SUSPENDED|DISCONNECTED) known_idle=1 ;;
      *) uncertain=1 ;;
    esac
  done
  # The USB driver may expose its current estimated endpoint clock even when
  # PCM parameters are missing. Read only the Playback section and only its
  # Running block; skip advertised altset rates and all capture information.
  for stream in "$card"/stream[0-9]*; do
    [ -f "$stream" ] || continue
    if ! sr=$(cat "$stream" 2>/dev/null); then uncertain=1; continue; fi
    result=$(printf '%s\n' "$sr" | awk '
      /^[[:space:]]*Playback:[[:space:]]*$/ {pb=1; next}
      /^[[:space:]]*Capture:/ {pb=0; next}
      pb && /^[[:space:]]*Status:/ {status=$2}
      pb && status=="Running" && /Momentary freq[[:space:]]*=/ {
        for(i=1;i<NF;i++) if($i=="=" && $(i+1) ~ /^[0-9]+$/ && $(i+1)>0) rate=$(i+1)
      }
      END {
        if(status=="Running") printf "RUNNING|%s", rate;
        else if(status=="Stop" || status=="Stopped") printf "STOP";
        else printf "UNKNOWN"
      }')
    case "$result" in
      RUNNING\|*)
        freq=${result#*|}
        if [ "$active" -eq 0 ]; then
          if [ -n "$freq" ]; then
            printf 'CLOCK|%s|%s|%s\n' "$n" "${stream##*/}" "$freq"
            hardware_seen=1
          else
            printf 'CLOCK_UNKNOWN|%s|%s\n' "$n" "${stream##*/}"
          fi
        fi
        uncertain=1 ;;
      STOP) known_idle=1 ;;
      *) uncertain=1 ;;
    esac
  done
  if [ "$active" -eq 0 ]; then
    if [ "$uncertain" -eq 1 ]; then
      printf 'STATE|%s|unknown\n' "$n"
    elif [ "$known_idle" -eq 1 ]; then
      printf 'STATE|%s|idle\n' "$n"
    else
      printf 'STATE|%s|unknown\n' "$n"
    fi
  fi
done
if [ "$found" -eq 1 ]; then printf 'RESULT|ok\n'; else printf 'RESULT|no_usb\n'; fi

# Policy fallback remains evidence of Android output, never hardware clock.
[ "$hardware_seen" -eq 1 ] || policy_scan "$@"

eq_status "$@"
