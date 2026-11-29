# Read only active Android output descriptors in the Outputs section.
# An available USB device, a standby USB output, or a client's requested
# sample rate is NOT proof of an active USB output.
function finish(    route,card,chan) {
  if (!handle || !usb) return
  if (!got_active) { unresolved++; return }
  if (active<=0) return
  if (rate<=0 || fmt=="") { unresolved++; return }
  route="android"
  if (flags ~ /AUDIO_OUTPUT_FLAG_COMPRESS_OFFLOAD/) route="offload"
  else if (flags ~ /AUDIO_OUTPUT_FLAG_DIRECT/) route="direct"
  else if (flags ~ /AUDIO_OUTPUT_FLAG_DEEP_BUFFER|AUDIO_OUTPUT_FLAG_FAST|AUDIO_OUTPUT_FLAG_PRIMARY/) route="mixer"
  card=usbcard
  chan=""
  if (mask=="0x3") chan=2
  else if (mask=="0x1") chan=1
  records[++count]="POLICY|" handle "|" profile "|" route "|" rate "|" fmt "|" chan "|" card
}
function reset() { handle=""; profile="unknown"; flags=""; rate=0; fmt=""; mask=""; usb=0; usbcard=""; active=0; got_active=0; clients=0 }
/DUMP TIMEOUT|Permission Denial|Permission denied/ { bad=1 }
/^[[:space:]]*Outputs[[:space:]]*\([0-9]+\)/ {
  if (section) finish()
  section=1; seen=1; complete=0
  tmp=$0; sub(/^.*Outputs[[:space:]]*\(/,"",tmp); sub(/[^0-9].*$/,"",tmp)
  expected=tmp+0; reset(); next
}
/^[[:space:]]*Inputs[[:space:]]*\([0-9]+\)/ { if(section) finish(); section=0; complete=1; reset(); next }
!section { next }
# An output descriptor has both Port ID and I/O handle. AudioTrack clients
# also have Port IDs but no I/O handle, so must not start an output descriptor.
/^[[:space:]]*[0-9]+\.[[:space:]]*Port ID:.*I\/O handle:/ {
  finish(); reset()
  tmp=$0; sub(/^.*I\/O handle:[[:space:]]*/,"",tmp); sub(/[^0-9].*$/,"",tmp)
  if(tmp ~ /^[0-9]+$/) { handle=tmp; parsed++ }
  if ($0 ~ /IOProfile name:/) {
    tmp=$0; sub(/^.*IOProfile name:[[:space:]]*/,"",tmp); sub(/;.*/,"",tmp)
    if(tmp ~ /^[A-Za-z0-9_.-]+$/) profile=tmp
  }
  flags=$0
  next
}
!handle { next }
/^[[:space:]]*-[[:space:]]*AudioTrack clients/ { clients=1; next }
clients { next }
# Match the descriptor's output format/rate line precisely; never grab a
# capability list or a client's format. Preserve unknown formats as unknown.
/^[[:space:]]*AUDIO_FORMAT_[A-Z0-9_]+;[[:space:]]*[0-9]+;[[:space:]]*Channel mask:/ {
  if(rate>0) next
  line=$0; sub(/^[[:space:]]*/,"",line); split(line,a,";")
  fmt=a[1]; tmp=a[2]; gsub(/[[:space:]]/,"",tmp)
  if(tmp ~ /^[0-9]+$/ && tmp>0) rate=tmp
  tmp=a[3]; sub(/^.*Channel mask:[[:space:]]*/,"",tmp); sub(/[[:space:]].*$/,"",tmp); mask=tmp
  next
}
/^[[:space:]]*Devices:[[:space:]]*/ {
  if($0 ~ /AUDIO_DEVICE_OUT_USB_(HEADSET|DEVICE|ACCESSORY)([^A-Z_]|$)/) {
    usb=1
    if(match($0,/card=[0-9]+/)) usbcard=substr($0,RSTART+5,RLENGTH-5)
  }
  next
}
/^[[:space:]]*Global active count:[[:space:]]*[0-9]+/ {
  tmp=$0; sub(/^.*Global active count:[[:space:]]*/,"",tmp); sub(/[^0-9].*$/,"",tmp)
  active=tmp+0; got_active=1
  next
}
END {
  if(section) finish()
  if(!seen || !complete || bad || parsed<expected) print "POLICY_RESULT|unavailable"
  else if(count>0) { for(i=1;i<=count;i++) print records[i]; print "POLICY_RESULT|ok" }
  else if(unresolved>0) print "POLICY_RESULT|unavailable"
  else print "POLICY_RESULT|no_active"
}
