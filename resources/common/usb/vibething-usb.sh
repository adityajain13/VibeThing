#!/bin/sh
# Runs on every android_usb change. Re-binds the USB gadget to the UDC after the PC
# sleeps or restarts, so the CarThing comes back without a reboot.

# Stay out of start-up.
up=$(cut -d. -f1 /proc/uptime)
[ "$up" -lt 60 ] && exit 0

G=/sys/kernel/config/usb_gadget/g1
[ -d "$G" ] || exit 0

log() { echo "vibething-usb: $1" > /dev/kmsg 2>/dev/null; }
state() { cat /sys/class/android_usb/android0/state 2>/dev/null; }
udc() { ls /sys/class/udc 2>/dev/null | head -n 1; }

case "$(state)" in
  CONFIGURED)
    exit 0
    ;;
  CONNECTED)
    echo "$(udc)" > "$G/UDC" 2>/dev/null && log "bound to UDC"
    ;;
  *)
    sleep 5
    [ "$(state)" = "CONFIGURED" ] && exit 0
    echo "" > "$G/UDC" 2>/dev/null
    echo "$(udc)" > "$G/UDC" 2>/dev/null && log "re-bound to UDC"
    ;;
esac
exit 0
