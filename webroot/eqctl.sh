#!/system/bin/sh
# Root-private controller. No audio policy/driver writes.
umask 077
MODDIR=$(cd "${0%/*}/.." && pwd) || exit 1
STATE=/data/adb/hifi_src_bypass/eq
DEFAULT='0|10|0|1|0,0,0,0,0,0,0,0,0,0'
error(){ printf 'EQ_ERROR|%s\n' "$1"; exit "${2:-2}"; }
validate_raw() {
  [ "${#1}" -le 1000 ] || return 1
  printf '%s\n' "$1" | awk -F'|' '
  function num(s,lo,hi) { return s ~ /^-?[0-9]+(\.[0-9][0-9]?)?$/ && s+0>=lo && s+0<=hi }
  function vec(s,n,lo,hi,a,i,k) {k=split(s,a,",");if(k!=n)return 0;for(i=1;i<=k;i++)if(!num(a[i],lo,hi))return 0;return 1}
  (NF!=5 && NF!=10 && NF!=15) || $1 !~ /^[01]$/ || $2 !~ /^(10|20|31)$/ || !num($3,-18,0) || $4 !~ /^[01]$/ || !vec($5,$2,-8,8) {bad=1;next}
  NF>=10 && (!num($6,-12,12) || !num($7,-18,-0.5) || !num($8,1,100) || !num($9,20,1000) || !num($10,1,20)) {bad=1;next}
  NF==15 && ($11 !~ /^[01]$/ || !vec($12,3,-36,-3) || !vec($13,3,1,8) || !vec($14,$2,-6,6) || !vec($15,$2,-6,6)) {bad=1;next}
  {line=$0}
  END {if(NR!=1 || bad || line=="")exit 1;print line}'
}
validate() {
  [ "$#" -eq 5 ] || [ "$#" -eq 10 ] || [ "$#" -eq 15 ] || return 1
  raw=$(IFS='|'; printf '%s' "$*")
  validate_raw "$raw"
}
read_config(){
  cfg=$DEFAULT
  if [ -r "$STATE/config" ] && [ ! -L "$STATE/config" ]; then
    IFS= read -r raw <"$STATE/config"
    cfg=$(validate_raw "$raw") || cfg=$DEFAULT
  fi
}
read_studio(){
  studio='0|0'
  if [ -r "$STATE/studio" ] && [ ! -L "$STATE/studio" ]; then
    IFS= read -r raw <"$STATE/studio"
    case "$raw" in 0\|0|0\|1|1\|0|1\|1) studio=$raw;; esac
  fi
}
read_generation(){
  generation=0
  if [ -f "$STATE/generation" ] && [ ! -L "$STATE/generation" ];then
    IFS= read -r raw <"$STATE/generation"
    case "$raw" in ''|*[!0-9]*) ;; *) [ "${#raw}" -le 10 ] && generation=$raw;; esac
  fi
}
bump(){
  read_generation
  next=$((generation+1))
  atomic generation "$next" || error 'Cannot update revision' 3
}
running(){
  [ -r "$STATE/pid" ] || return 1
  IFS= read -r pid <"$STATE/pid"
  case "$pid" in ''|*[!0-9]*) return 1;; esac
  [ "$pid" -gt 1 ] 2>/dev/null && kill -0 "$pid" 2>/dev/null || return 1
  comm=$(cat "/proc/$pid/comm" 2>/dev/null)
  [ "$comm" = hifi_eq ] && return 0
  cmd=$(tr '\000' ' ' <"/proc/$pid/cmdline" 2>/dev/null)
  case "$cmd" in hifi_eq\ *|*/app_process*\ hifi.eq.Main\ *) return 0;; esac
  return 1
}
atomic(){
  name=$1; value=$2
  atomic_tmp=$(mktemp "$STATE/$name.XXXXXX") || return 1
  if ! printf '%s\n' "$value" >"$atomic_tmp" || ! mv -f "$atomic_tmp" "$STATE/$name"; then rm -f "$atomic_tmp"; return 1; fi
}
begin(){
  [ "$(id -u)" = 0 ] || error 'Root required' 3
  [ ! -L "$STATE" ] && mkdir -p "$STATE" && chmod 700 "$STATE" || error 'Cannot open private state' 3
  lock="$STATE/ctl.lock"
  mkdir "$lock" 2>/dev/null || error 'Controller busy. Retry shortly.' 4
  trap 'rmdir "$lock" 2>/dev/null' EXIT
  trap 'exit 1' HUP INT TERM
}
start(){
  read_config;read_studio
  case "$cfg:$studio" in 1\|*|*:1\|*) ;; *) return 0;; esac
  running && return 0
  [ -x /system/bin/app_process ] && [ -r "$MODDIR/webroot/eq-engine.jar" ] || error 'Android runtime or engine unavailable' 5
  tmpjar=$(mktemp "$STATE/engine.XXXXXX") || error 'Cannot stage engine' 5
  if ! cp "$MODDIR/webroot/eq-engine.jar" "$tmpjar" || ! chmod 0444 "$tmpjar" || ! mv -f "$tmpjar" "$STATE/engine.jar"; then rm -f "$tmpjar";error 'Cannot stage engine' 5;fi
  # Remove last process's heartbeat and sample before launching.
  rm -f "$STATE/status" "$STATE/routes" "$STATE/analysis"
  (trap '' HUP;export CLASSPATH="$STATE/engine.jar";exec /system/bin/app_process /system/bin --nice-name=hifi_eq hifi.eq.Main "$STATE" "$MODDIR") </dev/null >"$STATE/engine.log" 2>&1 &
  printf '%s\n' "$!" >"$STATE/pid"
}
valid_key(){
  case "$1" in
    app) case "$2" in ''|*[!0-9]*)return 1;;esac;printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{4,8}$';;
    dac) case "$2" in ''|*[!0-9a-f:]*)return 1;;esac;printf '%s\n' "$2" | grep -Eq '^[0-9a-f]{4}:[0-9a-f]{4}$';;
    *) return 1;;
  esac
}
fresh(){
  case "$1" in ''|*[!0-9]*)return 1;;esac
  age=$(($(date +%s)-$1))
  [ "$age" -ge 0 ] && [ "$age" -le "$2" ]
}
report_eq(){
  printf 'EQ_CONFIG|%s\n' "$cfg"
  if ! running; then
    case "$cfg" in 0\|*) printf 'EQ_STATE|off|0|0|0|Disabled\n';return;;esac
    detail=$(tail -n 2 "$STATE/engine.log" 2>/dev/null | tr '\n|' '  ' | cut -c1-120)
    printf 'EQ_STATE|stopped|0|0|0|Helper not running. Press Apply to retry. %s\n' "$detail";return
  fi
  if [ -r "$STATE/status" ] && [ ! -L "$STATE/status" ];then
    IFS='|' read -r ts code active targets gain message gen revision <"$STATE/status"
    if [ "$revision" = "$cfg" ] && [ "$gen" = "$generation" ] && fresh "$ts" 12;then
      case "$code" in attached|partial|waiting|unsupported|error|off)
        printf 'EQ_STATE|%s|%s|%s|%s|%s\n' "$code" "$active" "$targets" "$gain" "$message";return;;esac
    fi
    if [ "$revision" = "$cfg" ] && [ "$gen" = "$generation" ] && ! fresh "$ts" 15;then printf 'EQ_STATE|stalled|0|0|0|Helper heartbeat expired\n';return;fi
  fi
  case "$cfg" in 0\|*) printf 'EQ_STATE|stopping|0|0|0|Releasing effect handles\n';; *) printf 'EQ_STATE|starting|0|0|0|Waiting for engine verification\n';;esac
}
report_studio(){
  printf 'STUDIO_CONFIG|%s\n' "$studio"
  for f in /proc/asound/card[0-9]*/usbid; do
    [ -r "$f" ] || continue
    IFS= read -r id <"$f"
    id=$(printf '%s' "$id" | tr 'A-F' 'a-f')
    valid_key dac "$id" && printf 'STUDIO_DAC|%s\n' "$id"
  done
  if [ -f "$STATE/rules" ] && [ ! -L "$STATE/rules" ];then
    awk 'NR<=32 && length($0)<=1020 && NF {print "STUDIO_RULE|"$0}' "$STATE/rules"
  fi
  if running && [ -r "$STATE/routes" ] && [ ! -L "$STATE/routes" ];then
    IFS='|' read -r ts dac gen <"$STATE/routes"
    if [ "$gen" = "$generation" ] && fresh "$ts" 10;then
      printf 'STUDIO_ROUTES|%s|%s\n' "$ts" "$dac"
      awk 'NR>1 && NR<=9 && length($0)<=200 {print "STUDIO_ROUTE|"$0}' "$STATE/routes"
    fi
  fi
  report_analysis
}
report_analysis(){
  case "$studio" in 0\|*)printf 'STUDIO_ANALYSIS|off|Analyzer disabled\n';return;;esac
  if ! running;then printf 'STUDIO_ANALYSIS|stopped|Press enable to resume helper\n';return;fi
  if [ -r "$STATE/analysis" ] && [ ! -L "$STATE/analysis" ];then
    IFS='|' read -r ts gen rest <"$STATE/analysis"
    if [ "$gen" = "$generation" ] && fresh "$ts" 6;then printf 'STUDIO_ANALYSIS|%s\n' "$rest";return;fi
  fi
  printf 'STUDIO_ANALYSIS|waiting|No fresh capture\n'
}
report(){ read_config;read_studio;read_generation;report_eq;report_studio; }
rule_update(){
  kind=$1;key=$2;action=$3
  valid_key "$kind" "$key" || error 'Invalid rule key'
  tmp=$(mktemp "$STATE/rules.XXXXXX") || error 'Cannot stage rules' 3
  if [ -f "$STATE/rules" ] && [ ! -L "$STATE/rules" ];then
    awk -F'|' -v k="$kind" -v v="$key" 'NF && !($1==k && $2==v)' "$STATE/rules" >"$tmp" || { rm -f "$tmp";error 'Cannot stage rule' 3; }
  fi
  if [ "$action" = save ];then
    [ "$(wc -l <"$tmp")" -lt 32 ] || { rm -f "$tmp";error 'Maximum 32 rules'; }
    read_config
    enabled="1|${cfg#*|}"
    printf '%s|%s|%s\n' "$kind" "$key" "$enabled" >>"$tmp" || { rm -f "$tmp";error 'Cannot write rule' 3; }
  fi
  mv -f "$tmp" "$STATE/rules" || { rm -f "$tmp";error 'Cannot save rule' 3; }
}
case "${1:-status}" in
  validate)shift;validate "$@";exit $?;;
  status)report;exit 0;;
  capture)
    read_studio;read_generation
    printf 'STUDIO_CONFIG|%s\n' "$studio"
    report_analysis;;
  conflicts)
    if [ ! -d /data/adb/modules ] || [ ! -r /data/adb/modules ];then printf 'STUDIO_CONFLICT_RESULT|unavailable\n';report;exit 0;fi
    # Only actual overlapping paths in other enabled modules; not proof of conflict.
    for d in /data/adb/modules/*;do
      [ -d "$d/system" ] && [ ! -e "$d/disable" ] && [ ! -e "$d/remove" ] || continue
      id=${d##*/};[ "$id" != hifi_src_bypass ] || continue
      case "$id" in ''|*[!A-Za-z0-9._-]*)continue;;esac
      find "$d/system" -maxdepth 8 -type f 2>/dev/null | awk -v id="$id" '
        /\/(audio_effects[^/]*\.(xml|conf)|audio_policy[^/]*\.xml)$/ || /\/soundfx\/[^/]+\.so$/ {
          f=$0;sub(/^.*\//,"",f);if(f ~ /^[A-Za-z0-9._-]+$/ && !seen[f]++)print "STUDIO_CONFLICT|"id"|"f
        }' | head -n 10
    done | head -n 30
    printf 'STUDIO_CONFLICT_RESULT|checked\n'
    report;;
  set)
    shift;cfg=$(validate "$@") || error 'Invalid band settings'
    begin;atomic config "$cfg" || error 'Cannot save config' 3
    bump;start;report;;
  studio)
    shift;[ "$#" -eq 2 ] || error 'Invalid studio settings'
    case "$1|$2" in 0\|0|0\|1|1\|0|1\|1);; *)error 'Invalid studio flags';;esac
    begin;read_config
    [ -f "$STATE/config" ] || atomic config "$cfg" || error 'Cannot create config' 3
    atomic studio "$1|$2" || error 'Cannot save studio settings' 3
    bump;start;report;;
  rule-save|rule-delete)
    cmd=$1;shift;[ "$#" -eq 2 ] || error 'Invalid rule request'
    begin
    case "$cmd" in rule-save)rule_update "$1" "$2" save;;*)rule_update "$1" "$2" delete;;esac
    bump;report;;
  lookup)
    shift;[ "$#" -eq 1 ] && valid_key app "$1" || error 'Invalid app uid'
    if command -v cmd >/dev/null 2>&1;then
      cmd package list packages --uid "$1" 2>/dev/null | awk -v u="$1" '/^package:[A-Za-z0-9_.]+$/ {sub(/^package:/,"");print "STUDIO_APP|"u"|"$0}' | head -n 8
    fi
    report;;
  restore)
    shift;[ "$#" -ge 1 ] && [ "$#" -le 97 ] || error 'Invalid backup'
    cfg=$(validate_raw "$1") || error 'Invalid backup base';shift
    [ "$(($# % 3))" -eq 0 ] || error 'Invalid backup rules'
    begin
    tmp=$(mktemp "$STATE/rules.XXXXXX") || error 'Cannot stage backup' 3
    while [ "$#" -gt 0 ];do
      valid_key "$1" "$2" || { rm -f "$tmp";error 'Invalid backup key'; }
      rule=$(validate_raw "$3") || { rm -f "$tmp";error 'Invalid backup profile'; }
      case "$rule" in 1\|*);; *)rm -f "$tmp";error 'Invalid disabled backup rule';;esac
      if awk -F'|' -v k="$1" -v v="$2" '$1==k&&$2==v{f=1} END{exit !f}' "$tmp";then rm -f "$tmp";error 'Duplicate backup rule';fi
      printf '%s|%s|%s\n' "$1" "$2" "$rule" >>"$tmp" || { rm -f "$tmp";error 'Cannot write backup' 3; }
      shift 3
    done
    # Restore always disabled; user must opt in again.
    atomic config "0|${cfg#*|}" && atomic studio '0|0' && mv -f "$tmp" "$STATE/rules" || { rm -f "$tmp";error 'Restore failed; check configuration' 3; }
    bump;report;;
  emergency)
    begin;read_config
    atomic config "0|${cfg#*|}" && atomic studio '0|0' || error 'Cannot disable DSP' 3
    bump
    # Stop only the process verified as our singleton helper.
    if running;then kill -TERM "$pid" 2>/dev/null || :;fi
    rm -f "$STATE/analysis" "$STATE/routes"
    report;;
  *)error 'Unknown command';;
esac
