// ignore: avoid_web_libraries_in_flutter, deprecated_member_use
import 'dart:html' as html;

void resetWebUrlParams() {
  try {
    final cleanPath = html.window.location.pathname ?? '/';
    html.window.history.replaceState(null, '', cleanPath);
  } catch (_) {}
}
