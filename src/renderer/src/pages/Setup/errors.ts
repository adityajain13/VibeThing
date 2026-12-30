const KNOWN: Record<string, string> = {
  adb_download_failed: 'VibeThing couldn’t download ADB. Connect to the internet, then try again.',
  adb_extract_failed: 'VibeThing couldn’t unpack ADB. Try again, and check that antivirus isn’t blocking it.',
  adb_platform_not_found: 'ADB isn’t available for this computer. Check that you’re on Windows, then try again.',
  webapp_not_bundled: 'This copy of VibeThing is missing its CarThing client. Reinstall VibeThing, then try again.'
}

/** A plain sentence for the known setup errors; anything else is shown as it came */
export function describeError(message: string): string {
  return KNOWN[message] ?? message
}
