import 'web_url_utils_stub.dart'
    if (dart.library.html) 'web_url_utils_web.dart' as impl;

class WebUrlUtils {
  static void resetUrlParams() {
    impl.resetWebUrlParams();
  }
}
